// What a waiting agent asks, read off its screen (`hc read`): the question above its last list of choices. Each harness
// draws that its own way: Claude Code "❯ 1. Yes", pi "> 1. Yes", Codex "› 1. Yes", omp "❯ ○ Yes" in a box.
// Null when it isn't sure: the card then only says "Needs you", which is better than a wrong question.
// shortcut: choices with neither a number nor a round mark (Claude Code's folder trust) aren't read; add them if agents ask more that way.
// A round mark counts only when it's set in: a harness's own status line can start with one ("● ready").
const CHOICE = /^(?:(\s*(?:[❯›>→]\s*)?)\d+\.|(\s*[❯›>→]\s*|\s{2,})[○●◉◯☐☑])\s+\S/;
const RULE = /^\s*[─╌━═╭╰]{4,}|^\s*[╭╰]/;
const BELOW = 9; // lines with text under the last choice: a hint, a border and the harness's own footer
const ABOVE = 14; // lines looked at over the first choice
const VAGUE = /^(do you want to proceed|would you like to run the following command|allow|proceed|continue)\b[^?]{0,3}\?$/i;

const indent = (line) => line.length - line.trimStart().length;

export function questionOf(screen) {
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
  // A line that wrapped had no room for the next one's first word.
  const wrapped = (i) => lines[i] && !RULE.test(lines[i]) && lines[i].length + 1 + lines[i + 1].trim().split(" ")[0].length > width - 6;
  let from = q;
  while (from > 0 && wrapped(from - 1)) from--;
  const text = lines.slice(from, q + 1).map((l) => l.trim()).join(" ");
  if (!VAGUE.test(text)) return text;
  const about = subject(lines, from, q, top);
  return about && `Allow this? ${about}`;
}

// What a vague question is about: Codex's "$ command" under it, else the lines just over it (Claude Code rules them off).
function subject(lines, from, q, top) {
  const command = lines.slice(q + 1, top).find((l) => /^\s*\$ /.test(l));
  if (command) return command.trim().slice(2);
  let end = from - 1;
  while (end >= 0 && (!lines[end] || RULE.test(lines[end]))) end--;
  let start = end;
  while (start > 0 && lines[start - 1] && !RULE.test(lines[start - 1])) start--;
  return end < 0 ? null : lines.slice(start, end + 1).map((l) => l.trim()).join(" ");
}
