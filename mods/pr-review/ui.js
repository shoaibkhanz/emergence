// What PR review's files share: sizes, names, small helpers for drawing, and git.
import { div, svg } from "gpui-kit";
import { exec } from "herdr";

export const MONO = "Geist Mono";
export const icon = (name) => svg(`mods/pr-review/${name}.svg`);
export const URGENT = { blocked: "Needs you", working: "Working", done: "Finished" }; // agents' states, the most urgent first
// An agent's state, as the sidebar marks it.
export const mark = (t, state) => (state === "blocked" ? div().size(7).rounded(4).flex_none().bg(t.blocked)
  : svg(state === "working" ? "mods/pr-review/spinner.svg" : "mods/workspace-chrome/check.svg").size(12).flex_none().text_color(t[state]));
export const tint = (c, a) => c.slice(0, 7) + a;
export const H = { file: 40, row: 20, hunk: 28, note: 36, thread: 132, resolved: 44 };
export const GUTTER = 104; // two line-number columns + sign: cards and notes line up with the code
// ponytail: a code character's width, guessed from Geist Mono's 0.6em advance at 12px; wide (CJK) glyphs run past it.
export const CH = 7.2;
export const WRAP_LINES = 50; // the most lines a wrapped diff line takes: one minified line could be 20,000 of them
export const field = (_e, cx) => cx.stop_propagation(); // a text box's own press: it takes the keyboard, not the view
export const holds = (it, ri) => (it.k === "row" && it.ri === ri) || (it.k === "pair" && (it.l === ri || it.r === ri)); // a laid-out line showing row ri
export const STATES = [["open", "Open"], ["closed", "Closed"], ["all", "All"]];
export const BLOCK = "prs"; // this mod's block id in the layout's panel-body stack
export const LIST_ROOM = 760; // width from which a list has its own column; under it, the panel's PR list and a PR take turns
export const NARROW = 380; // panel width below which even a file and its list take turns: list → PR → diff
export const PICKER_ROWS = 200; // the most rows a picker draws: a clone's 100,000 branches took 2 s to draw
export const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); // 1284 → "1,284"

// One line of text from Git or a forge as it's drawn: cut first, so a huge one costs no more than a short one, then
// every control character, the two Unicode line and paragraph separators, and the bidi controls, written out as an escape.
const CUT = 300; // characters drawn of a subject, name or path; the rest is cut off first
const ch = (...codes) => String.fromCharCode(...codes);
const hex = (code) => `\\u${code.toString(16).padStart(4, "0")}`;
const RANGES = [[0, 0x1f], [0x7f, 0x9f], [0x200e, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069]];
const UNSEEN = new RegExp(`[${RANGES.map(([from, to]) => `${hex(from)}-${hex(to)}`).join("")}]`, "g");
const escape = (c) => { const json = JSON.stringify(c).slice(1, -1); return json !== c ? json : hex(c.charCodeAt(0)); };
// Each escape, worked out once, as a list of files can have a lot of them. From the ranges: looking through every
// character for them took Herdr's engine over 60 ms on a busy Mac, and it sometimes stopped the mod as it loaded.
const ESCAPES = Object.fromEntries(RANGES.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => ch(from + i))).map((c) => [c, escape(c)]));
export const writtenOut = (text) => String(text ?? "").replace(UNSEEN, (c) => ESCAPES[c]); // the same, with nothing cut
export function shown(text) {
  const s = String(text ?? "");
  if (s.length <= CUT) return writtenOut(s);
  const end = /[\ud800-\udbff]/.test(s[CUT - 1]) ? CUT - 1 : CUT; // never half a character
  return `${writtenOut(s.slice(0, end))}…`;
}

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Options for every command here. Not READ (git-read.js): its diff.autoRefreshIndex=false makes some diffs (--raw,
// --name-only) list a file whose time changed but not its contents. A patch doesn't in Git 2.56, but may in others, and
// nothing here may change what a diff shows. So a diff can still update the index.
// - --no-optional-locks: a diff doesn't update the indexes of submodules. core.fsmonitor=false: no fsmonitor program.
// - safe.bareRepository=explicit: a repo can commit a folder that is itself a Git folder, whose config came with the
//   clone. Git 2.38 and later won't use it. Nothing here checks the version.
export const SAFE = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit"];

// timeout: Herdr's limit in ms, if any.
export async function git(id, args, timeout) {
  const r = await exec("git", [...SAFE, ...args], { cwd: id.repo, on: id.machine, ...(timeout && { timeout }) });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `git ${args[0]} failed`);
  return r.stdout;
}

// Why a write or a repo's lookup failed, always as text: anything can be thrown, even something that throws when it's read.
export function reason(e) {
  let message;
  try { message = e?.message; } catch { /* it can't be read, so it isn't text */ }
  return [message, e].find((x) => typeof x === "string" && x.trim()) ?? "No reason was given.";
}

export const TALK = { id: "talk", where: "issues" }; // the conversation, standing in for a thread in the comment writes (busy, drafts, errors)
