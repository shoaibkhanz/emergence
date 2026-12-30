// Puts an approved ticket's work into the branch it started from. Only from something you pressed, and only what was checked
// together with that branch as it is now: the commit that goes in has exactly the checked one's files.
import { failures, refuses } from "./lib.js";
import { many } from "./board.js";
import { STATUS, git, holds } from "./git.js";
import { READ, SAFE, conflictsWith, parseStatus, parseWorktrees } from "./git-read.js";
import { addEvent, readTicket } from "./store.js";
import { exec, readTextFile } from "herdr";

const LONG = 300_000; // ms: a big repository's files, and its hooks' work
const pairs = new Map(); // conflicts found so far (git-read.js)
const changes = ({ changed, conflicts }) => changed + conflicts;

// The folder where that branch is being rebased, or null: Git calls it detached until then, and puts the branch back after.
async function rebasing(trees, ref) {
  for (const { path } of trees.filter((w) => !w.branch)) {
    const files = await git(path, ["rev-parse", "--path-format=absolute", "--git-path", "rebase-merge/head-name", "--git-path", "rebase-apply/head-name"]).catch(() => ""); // a folder that's gone
    for (const file of files.split("\n").filter(Boolean)) if ((await readTextFile(file).catch(() => null))?.trim() === ref) return path;
  }
  return null;
}

/** Where the branch it goes into stands: { tip, has (the ticket has all of it), there (it has all of the ticket), clash
 *  (files they conflict in), at (the folder it's open in, or null), busy (uncommitted work there), rebasing (it's being rebased there), remote }. */
export async function standing(t) {
  const { repo, start, head } = t, tip = (await git(repo, ["rev-parse", "--verify", `refs/heads/${start}^{commit}`])).trim();
  const trees = parseWorktrees(await git(repo, ["worktree", "list", "--porcelain"])), open = trees.find((w) => w.branch === start)?.path ?? null, moving = open ? null : await rebasing(trees, `refs/heads/${start}`), at = open ?? moving;
  const [has, there, busy, remote] = await Promise.all([holds(repo, tip, head), holds(repo, head, tip), at ? git(at, STATUS).then((s) => changes(parseStatus(s)) > 0) : false, git(repo, ["remote"]).then((s) => s.trim() !== "")]);
  const clash = has ? null : await conflictsWith((args) => exec("git", [...READ, "-C", repo, ...args]), tip, head, pairs);
  return { tip, has, there, busy, rebasing: moving !== null, remote, at, clash: clash?.files ?? 0 };
}

/** Whether an approved ticket can go in: { ready, why, act: what would move it on ("update" | "fix" | "see"), label }. f: its standing(), or null. */
export function toMerge(t, f) {
  const main = t.start, bad = failures(t);
  if (t.stage === "verify") return { why: `Checking again with the latest ${main}` };
  if (bad) return { why: `${many(bad, "check")} failed` };
  if (!f) return { why: `Looking at ${main}…` };
  if (f.clash) return { why: `It conflicts with ${main} in ${many(f.clash, "file")}`, act: "fix", label: "Send back to fix it" };
  if (!f.has) return { why: `${main} has moved since the checks ran`, act: "update", label: "Update and check again" };
  if (f.remote) return { why: "This repository has a remote, so it goes in through a pull request" };
  if (f.rebasing) return { why: `${main} is being rebased in its folder. Finish that first`, act: "see", label: "See that work" };
  if (f.busy) return { why: `${main} has uncommitted work in its folder`, act: "see", label: "See that work" };
  const passed = t.want.filter((c) => c.got === "passed").length;
  return { ready: true, why: `${many(passed, "check")} passed with the latest ${main}` };
}

/** Brings the latest of that branch into the ticket's own, so its checks run again on both together. */
export async function bringIn(t) {
  const { path, branch } = t.place, f = await standing(t), now = parseStatus(await git(path, STATUS));
  if (now.branch !== branch || now.oid !== t.head || changes(now) + now.fresh) throw new Error("Its folder has changed since you approved it. Send it back, or undo that there.");
  if (f.has) return t;
  try { await git(path, ["merge", "--no-ff", "--quiet", "-m", `Bring in the latest ${t.start}`, f.tip], SAFE, { timeout: LONG }); } catch (e) {
    await git(path, ["merge", "--abort"], SAFE).catch(() => null); // there's nothing to undo when it never began
    throw new Error(`It conflicts with ${t.start}, or Git couldn't bring it in: ${e.message}`);
  }
  return addEvent(t.id, { type: "updated", head: (await git(path, ["rev-parse", "HEAD"])).trim(), main: f.tip });
}

/** Has its agent settle the conflict, as a step that's checked and read like any other. */
// shortcut: the reviewer of that step is also shown what came in from main; leave that out if it gets in the way.
export const sendBackToFix = (t) => addEvent(t.id, { type: "back", n: null, text: `It conflicts with ${t.start}. Bring that in with \`git merge ${t.start}\`, and keep what both sides meant to do.` });

/** Merges it, once more only if nothing stands in the way. Its branch and its folder stay. */
export async function mergeIn(t) {
  const now = await readTicket(t.id), no = refuses(now, { type: "merged", commit: t.head }); // you may have sent it back since, in another window
  if (no || now.head !== t.head) throw new Error(no ?? "It has changed since you looked.");
  const f = await standing(t), { ready, why } = toMerge(t, f), ref = `refs/heads/${t.start}`;
  if (!ready) throw new Error(`${why}.`);
  const commit = (await git(t.repo, ["commit-tree", `${t.head}^{tree}`, "-p", f.tip, "-p", t.head, "-m", `${t.title} (${t.id})`], SAFE)).trim();
  // Both refuse when the branch has moved since, and the first when a file of yours is in the way, ignored ones too: then nothing goes in.
  if (f.at) await git(f.at, ["merge", "--ff-only", "--no-overwrite-ignore", "--quiet", commit], SAFE, { timeout: LONG });
  else await git(t.repo, ["update-ref", "-m", `merge ${t.id}`, ref, commit, f.tip], SAFE);
  return addEvent(t.id, { type: "merged", commit });
}
