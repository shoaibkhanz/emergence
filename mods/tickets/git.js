// One Git command, for the ones that change a repository or read one for a ticket.
import { exec } from "herdr";
import { READ } from "./git-read.js";

/** What it printed. Throws Git's own last words when it fails. options: READ, or SAFE before one that writes. */
export async function git(cwd, args, options = READ, limits) {
  const r = await exec("git", [...options, "-C", cwd, ...args], limits);
  if (r.code !== 0) throw new Error((r.stderr || "").trim().split("\n").at(-1) || `git ${args[0]} failed`);
  return r.stdout;
}
/** Is `old` in `now`'s history? */
export const holds = async (cwd, old, now) => (await exec("git", [...READ, "-C", cwd, "merge-base", "--is-ancestor", old, now])).code === 0;
/** `git status`'s arguments, for parseStatus: everything there but the note's folder, which is never part of the work. */
export const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--ignore-submodules=none", "--", ".", ":(exclude).ticket"];
