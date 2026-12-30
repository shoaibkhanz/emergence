// Puts an approved ticket's work into the branch it started from. Only from something you pressed, and only what was checked
// together with that branch as it is now: the commit that goes in has exactly the checked one's files.
import { failures, refuses } from "./lib.js";
import { many } from "./board.js";
import { STATUS, git, holds } from "./git.js";
import { READ, SAFE, conflictsWith, parseStatus, parseWorktrees } from "./git-read.js";
import { addEvent, readTicket } from "./store.js";
import { exec, readTextFile } from "herdr";

const LONG = 300_000; // ms: a big repository's files, and its hooks' work
const pairs = new Map(); // `${base} ${head}` -> what was found. Only finished answers: a look dies with the window that started it, and nobody may wait for it
async function conflict(repo, base, head) {
  const key = `${base} ${head}`, own = new Map();
  if (pairs.has(key)) return pairs.get(key);
  const found = await conflictsWith((args) => exec("git", [...READ, "-C", repo, ...args]), base, head, own);
  if (own.size) pairs.set(key, found); // empty: Git failed, so it's asked again
  return found;
}
const changes = ({ changed, conflicts }) => changed + conflicts;

// The folder where that branch is being rebased, or null: Git calls it detached until then, and puts the branch back after.
async function rebasing(trees, ref) {
  for (const { path } of trees.filter((w) => !w.branch)) {
    const files = await git(path, ["rev-parse", "--path-format=absolute", "--git-path", "rebase-merge/head-name", "--git-path", "rebase-apply/head-name"]).catch(() => ""); // a folder that's gone
    for (const file of files.split("\n").filter(Boolean)) if ((await readTextFile(file).catch(() => null))?.trim() === ref) return path;
  }
  return null;
}

// Where that branch comes from, when the repository has a server: { remote, base (its name there), ref (where it's kept here), tip (null: it isn't there) }, or null.
async function serverOf(repo, start) {
  const [follows, name, kept] = (await git(repo, ["for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)", `refs/heads/${start}`])).trim().split("\0");
  const remotes = (await git(repo, ["remote"])).split("\n").filter(Boolean), up = remotes.includes(follows), remote = up ? follows : remotes.includes("origin") ? "origin" : remotes[0];
  if (!remote) return null;
  const ref = up ? kept : `refs/remotes/${remote}/${start}`, tip = await git(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then((s) => s.trim(), () => null);
  return { remote, base: up ? name.replace("refs/heads/", "") : start, ref, tip };
}

/** Where the branch it goes into stands: { tip, has (the ticket has all of it), there (it has all of the ticket), clash
 *  (files they conflict in), at (the folder it's open in, or null), busy (uncommitted work there), rebasing (it's being rebased there), server (serverOf), extra (commits of yours on that branch that aren't there, and would go along) }.
 *  With a server, it's that one's branch, as this Mac last saw it. */
export async function standing(t) {
  const { repo, start, head } = t, server = await serverOf(repo, start), tip = server?.tip ?? (await git(repo, ["rev-parse", "--verify", `refs/heads/${start}^{commit}`])).trim();
  const trees = parseWorktrees(await git(repo, ["worktree", "list", "--porcelain"])), open = trees.find((w) => w.branch === start)?.path ?? null, moving = open ? null : await rebasing(trees, `refs/heads/${start}`), at = open ?? moving;
  const [has, there, busy, extra] = await Promise.all([holds(repo, tip, head), holds(repo, head, tip), at ? git(at, STATUS).then((s) => changes(parseStatus(s)) > 0) : false, server?.tip ? git(repo, ["rev-list", "--count", `${server.tip}..${t.place?.base ?? tip}`]).then(Number) : 0]);
  const clash = has ? null : await conflict(repo, tip, head);
  return { tip, has, there, busy, rebasing: moving !== null, server, extra, at, clash: clash?.files ?? 0 };
}

/** Whether an approved ticket can go in: { ready, why, act: what would move it on ("update" | "fix" | "see"), label }. f: its standing(), or null. */
export function toMerge(t, f) {
  const main = t.start, bad = failures(t);
  if (t.stage === "verify") return { why: `Checking again with the latest ${main}` };
  if (bad) return { why: `${many(bad, "check")} failed` };
  if (!f) return { why: `Looking at ${main}…` };
  if (f.clash) return { why: `It conflicts with ${main} in ${many(f.clash, "file")}`, act: "fix", label: "Send back to fix it" };
  if (!f.has) return { why: `${main} has moved since the checks ran`, act: "update", label: "Update and check again" };
  if (f.server) return { why: "This repository has a remote, so it goes in through a pull request" };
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

/** Has its agent settle the conflict, as a sub-ticket that's checked and read like any other. from: what it conflicts with. */
// shortcut: the reviewer of that sub-ticket is also shown what came in from main; leave that out if it gets in the way.
export const sendBackToFix = (t, from = t.start) => addEvent(t.id, { type: "back", n: null, text: `It conflicts with ${t.start}. Bring that in with \`git merge ${from}\`, and keep what both sides meant to do.` });

/** Throws when it isn't approved any more, as you saw it: you may have sent it back since, in another window. */
export async function approvedNow(t) {
  const now = await readTicket(t.id), no = refuses(now, { type: "merged", commit: t.head });
  if (no || now.head !== t.head) throw new Error(no ?? "It has changed since you looked.");
}

/** Merges it, once more only if nothing stands in the way. Its branch and its folder stay. */
export async function mergeIn(t) {
  await approvedNow(t);
  const f = await standing(t), { ready, why } = toMerge(t, f), ref = `refs/heads/${t.start}`;
  if (!ready) throw new Error(`${why}.`);
  const commit = (await git(t.repo, ["commit-tree", `${t.head}^{tree}`, "-p", f.tip, "-p", t.head, "-m", `${t.title} (${t.id})`], SAFE)).trim();
  // Both refuse when the branch has moved since, and the first when a file of yours is in the way, ignored ones too: then nothing goes in.
  if (f.at) await git(f.at, ["merge", "--ff-only", "--no-overwrite-ignore", "--quiet", commit], SAFE, { timeout: LONG });
  else await git(t.repo, ["update-ref", "-m", `merge ${t.id}`, ref, commit, f.tip], SAFE);
  return addEvent(t.id, { type: "merged", commit });
}
