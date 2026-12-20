// What a space's Git card says (cardParts: branch, files, main, latest), and the reads behind it.
// No Herdr import.
import { READ, parseStatus, defaultBase, conflictsWith, isMergeCheck } from "./git-read.js";
import { branchText } from "./lib.js";

// The whole argument list of one Git command (hover.js runs it, and so does hover-git.test.js). merge-tree never downloads
// (--no-lazy-fetch): if it needs missing files it gives 128. conflictsWith doesn't keep that, so there's no warning
// until the files arrive and the row is read again. It costs older Git nothing: `merge-tree --quiet` needs Git 2.50 and
// --no-lazy-fetch 2.45, so a Git that lacks the option can't make the check anyway.
export const readArgs = (args) => [...READ, ...(isMergeCheck(args) ? ["--no-lazy-fetch"] : []), ...args];

const MAX_TEXT = 72;
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// Whole characters: a flag, a letter with marks, a skin tone, a keycap or a joined emoji (family) is one. No Intl: Herdr's runtime may lack it.
const chars = (s) => s.match(/\p{RI}\p{RI}|.[\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u{200D}.[\p{M}\p{Emoji_Modifier}]*)*/gsu) ?? [];
const clip = (s) => {
  const t = s.replace(/\s+/g, " ").trim(), all = chars(t);
  return all.length <= MAX_TEXT ? t : all.slice(0, MAX_TEXT - 1).join("") + "…";
};

function age(ms) {
  const m = Math.floor(ms / 60e3);
  if (m < 1) return "just now"; // a commit dated in the future too
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}

export const clean = (s) => clip(typeof s === "string" ? s : ""); // "" when there is nothing left to show

function filesPart(f) {
  if (!f.status) return null; // too slow: left out, never a "Loading"
  const { conflicts, changed, fresh } = f.status;
  if (conflicts > 0) return { text: `${plural(conflicts, "conflict")} to fix`, kind: "problem" };
  const todo = [changed > 0 && `${changed} changed`, fresh > 0 && `${fresh} new`].filter(Boolean);
  if (todo.length) return { text: `Not committed: ${todo.join(", ")}`, kind: "todo" };
  return { text: f.push === 0 ? "Nothing to commit or push" : "Nothing to commit", kind: "quiet" }; // "or push" only when known
}

function mainPart(f) {
  if (f.isBase || !f.base) return null;
  if (f.conflict && !(f.status?.conflicts > 0)) // conflicts to fix come first
    return { text: `Would conflict with ${f.base}${f.conflict.files ? `: ${plural(f.conflict.files, "file")}` : ""}`, kind: "problem" };
  return f.behind > 0 ? { text: `${f.behind} behind ${f.base}`, kind: "quiet" } : null;
}

function latestPart(f, now) {
  const task = clean(f.agent?.task);
  if (task) return { text: task, kind: "task" };
  const subject = f.last ? clean(f.last.subject) : "";
  return subject ? { text: `${subject}, ${age(now - f.last.at)}`, kind: "commit" } : null; // clipped before the age, so it stays whole
}

// What a space's card says, as parts for the view to draw. Pure: never changes `facts`.
export function cardParts(facts, now) {
  return {
    branch: branchText(facts.branch),
    push: facts.push > 0 ? facts.push : 0,
    pull: facts.isBase && facts.pull > 0 ? facts.pull : 0,
    files: filesPart(facts),
    main: mainPart(facts),
    latest: latestPart(facts, now),
  };
}

// The card when the place's Git can't be read (the folder has gone, or the machine is away): its name and why.
export const unreadParts = (name) => ({
  branch: branchText(name), push: 0, pull: 0, main: null, latest: null,
  files: { text: "Can't read its Git: the folder may be gone", kind: "problem" },
});

// Answers in time, or null: a lost race, a failed read and a rejected one all leave only this fact out.
const orNull = (p, late) => Promise.race([p.then((r) => (r.code === 0 ? r : null), () => null), late]);

// Not --short: Git says heads/main if there's also a tag called main, and that isn't the default branch's name.
async function branchOf(git) {
  const r = await git(["symbolic-ref", "-q", "HEAD"]);
  if (r.code === 1) return null; // detached
  if (r.code !== 0) throw new Error(`git symbolic-ref exited ${r.code}`);
  return r.stdout.trim().replace(/^refs\/heads\//, "");
}

const safely = async (read) => { try { return await read(); } catch { return null; } }; // only its own fact is left out
const count = async (git, args) => safely(async () => {
  const r = await git(args);
  return r.code === 0 ? Number.parseInt(r.stdout, 10) : null;
});

async function headOf(git) {
  const r = await safely(() => git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]));
  return r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

async function pushPull(git) {
  const r = await safely(() => git(["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]));
  const m = r?.code === 0 ? /^(\d+)\s+(\d+)/.exec(r.stdout) : null;
  return { push: m ? Number(m[1]) : null, pull: m ? Number(m[2]) : null };
}

async function lastCommit(git) {
  const r = await safely(() => git(["log", "-1", "--no-show-signature", "--format=%ct %s"]));
  const m = r?.code === 0 ? /^(\d+) ?([\s\S]*)/.exec(r.stdout.trim()) : null;
  return m ? { at: Number(m[1]) * 1000, subject: m[2] } : null;
}

// Facts for cardParts. The branch, push/pull and last-commit reads never wait for status; `sleep(ms)` (Herdr has no setTimeout) ends the wait for status
// and the conflict check after `timeout`, but the check carries on so the next hover finds it ready. Rejects only when the
// branch can't be read, so the caller keeps its old text. `git` gets bare arguments, and adds the options with readArgs.
export async function readHover(git, { cache, timeout = 400, sleep }) {
  const late = sleep(timeout).then(() => null, () => null);
  const status = orNull(git(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]), late);
  const [branch, head, upstream, last, base] = await Promise.all([branchOf(git), headOf(git), pushPull(git), lastCommit(git), defaultBase(git)]);
  const isBase = !!base && branch === base.name;
  const behind = base && head && !isBase ? await count(git, ["rev-list", "--count", `${head}..${base.oid}`]) ?? 0 : 0;
  const check = base && head && !isBase && behind > 0 ? Promise.race([conflictsWith(git, base.oid, head, cache), late]) : null;
  const [parsed, conflict] = await Promise.all([status, check]);
  return { branch, base: base?.name ?? null, isBase, ...upstream, behind, status: parsed && parseStatus(parsed.stdout), conflict, last };
}
