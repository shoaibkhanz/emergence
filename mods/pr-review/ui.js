// What PR review's files share: sizes, names, small helpers for drawing, and git.
import { svg } from "gpui-kit";
import { exec } from "herdr";

export const MONO = "Geist Mono";
export const icon = (name) => svg(`mods/pr-review/${name}.svg`);
export const tint = (c, a) => c.slice(0, 7) + a;
export const H = { file: 40, row: 20, hunk: 28, note: 36, thread: 132, resolved: 44 };
export const GUTTER = 104; // two line-number columns + sign: cards and notes line up with the code
// ponytail: a code character's width, guessed from Geist Mono's 0.6em advance at 12px; wide (CJK) glyphs run past it.
export const CH = 7.2;
export const field = (_e, cx) => cx.stop_propagation(); // a text box's own press: it takes the keyboard, not the view
export const holds = (it, ri) => (it.k === "row" && it.ri === ri) || (it.k === "pair" && (it.l === ri || it.r === ri)); // a laid-out line showing row ri
export const STATES = [["open", "Open"], ["closed", "Closed"], ["all", "All"]];
export const BLOCK = "prs"; // this mod's block id in the layout's panel-body stack
export const NARROW = 760; // panel width below which it drills down: list → PR → diff

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export async function git(id, args) {
  const r = await exec("git", args, { cwd: id.repo, on: id.machine });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `git ${args[0]} failed`);
  return r.stdout;
}

export const TALK = { id: "talk", where: "issues" }; // the conversation, standing in for a thread in the comment writes (busy, drafts, errors)
