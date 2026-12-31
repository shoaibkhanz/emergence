// What a waiting agent asks, read off its screen (`hc read`): the question above its last list of choices. Each harness
// draws that its own way: Claude Code "❯ 1. Yes", pi "> 1. Yes", Codex "› 1. Yes", omp "❯ ○ Yes" in a box.
// Null when it isn't sure: the card then only says "Needs you", which is better than a wrong question.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI (the Inbox and Jump use it).
// shortcut: choices with neither a number nor a round mark (Claude Code's folder trust) aren't read; add them if agents ask more that way.
// A round mark counts only when it's set in: a harness's own status line can start with one ("● ready").
const CHOICE = /^(?:(\s*(?:[❯›>→]\s*)?)\d+\.|(\s*[❯›>→]\s*|\s{2,})[○●◉◯☐☑])\s+\S/;
const RULE = /^\s*[─╌━═╭╰]{4,}|^\s*[╭╰]/;
const BELOW = 9; // lines with text under the last choice: a hint, a border and the harness's own footer
const ABOVE = 14; // lines looked at over the first choice
const CHOICE_MARK = /^\s*(?:[❯›>→]\s*)?(?:\d+\.|[○●◉◯](?=\s))\s*/;
const POINTER = /^\s*[❯›>→]\s*(?=\d+\.|[○●◉◯☐☑])/;
const OWN_WORDS = /^(type something|other\b|type your own)/i, TICKS = /^(\[[ xX✓✔]?\]|[☐☑])/; // an answer you type, and choices you tick several of
const VAGUE = /^(do you want to proceed|would you like to run the following command|allow|proceed|continue)\b[^?]{0,3}\?$/i;

const indent = (line) => line.length - line.trimStart().length;

/** { text, choices: [{ n, label }], at, allow } or null. allow: it asks to run something, and text says all of it. choices: the ones that can be picked for you, in the agent's order (none
 *  when you tick several, when no line has its pointer, or when part of what it wants to run isn't on its screen); n: its line in the list; at: the line its pointer is on. */
export function askOf(screen) {
  const lines = String(screen ?? "").split("\n").map((l) => l.replace(/[│┃]/g, " ").trimEnd());
  const width = Math.max(...lines.map((l) => l.length));
  const last = lines.findLastIndex((l) => CHOICE.test(l));
  if (last < 0 || lines.slice(last + 1).filter(Boolean).length > BELOW) return null;

  // Up to the first choice: past other choices, blank lines, and what's set further in (a description, a wrapped choice).
  const [, numbered, round] = lines[last].match(CHOICE), column = (numbered ?? round).length;
  let top = last;
  for (let i = last - 1; i >= 0 && !RULE.test(lines[i]) && (!lines[i] || CHOICE.test(lines[i]) || indent(lines[i]) > column); i--) if (CHOICE.test(lines[i])) top = i;

  let q = -1;
  for (let i = top - 1; i >= Math.max(0, top - ABOVE) && !RULE.test(lines[i]); i--) if (lines[i].endsWith("?")) { q = i; break; }
  if (q < 0) return null;
  let from = q;
  while (from > 0 && full(lines, from - 1, width)) from--;
  const text = lines.slice(from, q + 1).map((l) => l.trim()).join(" ");
  const about = VAGUE.test(text) && subject(lines, from, q, top, width), rows = choicesIn(lines, top, last, width);
  if (about === null) return null;
  const at = rows.findIndex((r) => r.pointer), ticks = rows.some((r) => TICKS.test(r.label));
  return { text: about ? `Allow this? ${about.text}` : text, at, allow: about ? true : undefined,
    choices: at < 0 || ticks || (about && !about.whole) ? [] : rows.map(({ label }, n) => ({ n, label })).filter(({ label }) => !OWN_WORDS.test(label)) };
}
export const questionOf = (screen) => askOf(screen)?.text ?? null;

// The list's lines, each with a choice that wrapped put back together. A description under one isn't part of it.
function choicesIn(lines, top, last, width) {
  const rows = [];
  for (let i = top; i <= last || (rows.length && full(lines, i - 1, width)); i++) {
    const line = lines[i];
    if (line == null || RULE.test(line)) break;
    if (CHOICE.test(line)) rows.push({ pointer: POINTER.test(line), label: line.replace(CHOICE_MARK, "").trim(), to: i });
    else if (rows.at(-1)?.to === i - 1 && line && full(lines, i - 1, width)) Object.assign(rows.at(-1), { label: `${rows.at(-1).label} ${line.trim()}`, to: i });
  }
  return rows;
}
// A line that wrapped had no room for the next one's first word.
const full = (lines, i, width) => Boolean(lines[i]) && Boolean(lines[i + 1]) && !RULE.test(lines[i]) && lines[i].length + 1 + lines[i + 1].trim().split(" ")[0].length > width - 6;

/** Answers for you, in the agent's own terminal, and says what happened: "sent", "changed" (it asks something else now, so
 *  nothing was picked) or "failed". ask is what you were shown; n the choice's. It moves the agent's pointer, reads the screen again,
 *  and presses Enter only when the pointer is on the choice you picked: a key that was lost or doubled picks nothing. */
export async function answer({ hc, sleep }, address, ask, n) {
  const read = async () => { const r = await hc(["read", address]); return r.code === 0 ? askOf(r.stdout) : null; };
  const label = ask.choices.find((c) => c.n === n)?.label, same = (a) => a?.text === ask.text && a.choices.some((c) => c.n === n && c.label === label);
  try {
    const now = await read();
    if (!label || !same(now)) return "changed";
    const steps = n - now.at;
    if (steps) {
      const moved = await hc(["keys", address, ...Array(Math.abs(steps)).fill(steps > 0 ? "down" : "up")]);
      if (moved.code !== 0) return "failed";
      let on = null;
      for (let tries = 0; tries < 10 && on?.at !== n; tries++) { await sleep(100); on = await read(); if (on && !same(on)) return "changed"; }
      if (on?.at !== n) return "failed";
    }
    return (await hc(["keys", address, "enter"])).code === 0 ? "sent" : "failed";
  } catch { return "failed"; }
}

// What a vague question is about, every line of it: Codex's "$ command" under it, else what's over it, up to the line that
// rules it off (Claude Code). { text, whole }; not whole: its start isn't on the screen. Null: nothing there.
function subject(lines, from, q, top, width) {
  const said = (a, b) => lines.slice(a, b + 1).reduce((all, l, i) => (!l ? all : !all ? l.trim() : `${all}${full(lines, a + i - 1, width) ? " " : " ↵ "}${l.trim()}`), "");
  const command = lines.findIndex((l, i) => i > q && i < top && /^\s*\$ /.test(l));
  if (command >= 0) return { text: said(command, top - 1).slice(2), whole: true };
  let end = from - 1;
  while (end >= 0 && (!lines[end] || RULE.test(lines[end]))) end--;
  if (end < 0) return null;
  const shut = lines[end + 1], over = lines.slice(0, end).findLastIndex((l) => (RULE.test(shut) ? l === shut : RULE.test(l))); // a drawn line inside a command isn't its edge
  let start = end;
  while (start > 0 && lines[start - 1] && !RULE.test(lines[start - 1])) start--;
  const named = over >= 0 && lines[over + 1]?.trim() === "Bash command" ? 2 : 1; // its title says nothing more
  return { text: said(over < 0 ? start : over + named, end), whole: over >= 0 };
}
