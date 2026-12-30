// One Git command, for the ones that change a repository or read one for a ticket.
import { exec } from "herdr";
import { READ } from "./git-read.js";

// What went wrong is in its last line, unless that only says it stopped: then it's in the lines before. For a push, that's the
// branch that was turned down, or its hook's last words.
function lastWords(said) {
  const lines = said.trim().split("\n").map((l) => l.trim()), last = lines.at(-1), before = lines.slice(0, -1);
  if (last === "Aborting") return before.join(" ");
  const down = lines.find((l) => /^! \[/.test(l));
  return down ?? (/^error: failed to push some refs/.test(last) ? before.at(-1) ?? last : last);
}

/** What it printed. Throws Git's own last words when it fails. options: READ, or SAFE before one that writes. */
export async function git(cwd, args, options = READ, limits) {
  const r = await exec("git", [...options, "-C", cwd, ...args], limits);
  if (r.code !== 0) throw new Error(lastWords(r.stderr || "") || `git ${args[0]} failed`);
  return r.stdout;
}
/** Is `old` in `now`'s history? */
export const holds = async (cwd, old, now) => (await exec("git", [...READ, "-C", cwd, "merge-base", "--is-ancestor", old, now])).code === 0;
/** `git status`'s arguments, for parseStatus: everything there but the note's folder, which is never part of the work. */
export const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--ignore-submodules=none", "--", ".", ":(exclude).ticket"];
