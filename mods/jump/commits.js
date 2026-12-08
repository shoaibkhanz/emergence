// ⌘E's c: the focused repo's newest 1,000 commits, read exactly as the Git log reads them (log-format.js: the same
// `git log`, blank filter, HEAD and every worktree's head), so the two never disagree; and the match as you type.
// It runs Git only through the `git` it's given, and never changes what it's given.
import { FULL_ID, logArgs, parseLog } from "./log-format.js";

export const LIMIT = 1000; // the Git log's first read (pr-review log-live.js LIMIT): ↵ always finds the commit listed there
const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };

// git(args, cwd) -> Promise<{ code, stdout, stderr }>, with READ put in front by the caller.
// -> { top, head (HEAD has a commit), heads (worktrees' full IDs), commits } or { error }: no repo, or Git's own last word on a log it couldn't read.
export async function readCommits(git, cwd) {
  const top = await git(["rev-parse", "--show-toplevel"], cwd);
  if (top.code !== 0 || !top.stdout.trim()) return { error: "No repo here" };
  const dir = top.stdout.replace(/\n$/, "");
  const [list, head] = await Promise.all([git(["worktree", "list", "--porcelain"], dir), git(["rev-parse", "--verify", "-q", "HEAD"], dir)]);
  const heads = list.code === 0 ? [...list.stdout.matchAll(/^HEAD (\S+)$/gm)].map((m) => m[1]).filter((id) => FULL_ID.test(id) && !/^0+$/.test(id)) : []; // all zeros: unborn
  const log = await git(["--no-replace-objects", ...logArgs(BLANK, LIMIT, head.code === 0, heads).args], dir);
  if (log.code !== 0) return { error: (log.stderr ?? "").trim().split("\n").filter(Boolean).at(-1) || "Git couldn't read the log" };
  return { top: dir, head: head.code === 0, heads, commits: parseLog(log.stdout).slice(0, LIMIT) };
}

export const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// Where each letter of `q` first fits in `text`, in order, or null.
function inOrder(text, q) {
  const lower = text.toLowerCase(), lit = [];
  let at = 0;
  for (const ch of q) {
    const i = lower.indexOf(ch, at);
    if (i < 0) return null;
    lit.push(i);
    at = i + 1;
  }
  return lit;
}
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
// The first place `word` stands as a whole word in `text` (lower case), or -1.
function wholeAt(lower, word) {
  for (let i = lower.indexOf(word); i >= 0; i = lower.indexOf(word, i + 1)) {
    const before = lower[i - 1], after = lower[i + word.length];
    if (!/[\p{L}\p{N}]/u.test(before ?? " ") && !/[\p{L}\p{N}]/u.test(after ?? " ")) return i;
  }
  return -1;
}

// subject, what's typed -> the subject indices to light when every typed word is a whole word of it, else null.
export function wordHit(subject, typed) {
  const words = wordsOf(typed), lower = subject.toLowerCase();
  if (!words.length || !words.every((w) => wholeAt(lower, w) >= 0)) return null;
  return words.flatMap((w) => range(wholeAt(lower, w), w.length));
}

// One commit against what's typed -> { tier, lit } or null. 0: every word is a whole word of the subject, or a commit
// ID prefix (4+ hex); 1: a run of the subject; 2: its letters in order in the subject; 3: in order in the author.
function tierOf(c, text) {
  const lower = c.subject.toLowerCase(), q = text.replace(/\s+/g, "");
  const whole = wordHit(c.subject, text);
  if (whole) return { tier: 0, lit: whole };
  if (/^[0-9a-f]{4,}$/.test(text) && c.oid.startsWith(text)) return { tier: 0, lit: [] };
  const run = lower.indexOf(text);
  if (run >= 0) return { tier: 1, lit: range(run, text.length) };
  const lit = inOrder(c.subject, q);
  if (lit) return { tier: 2, lit };
  return inOrder(c.author ?? "", q) ? { tier: 3, lit: [] } : null;
}

// commits (the log's order), what's typed -> [{ commit, lit: subject indices to light }], best tier first, the log's
// order within each.
export function matchCommits(commits, typed) {
  const text = typed.trim().toLowerCase();
  if (!text) return commits.map((commit) => ({ commit, lit: [] }));
  const tiers = [[], [], [], []];
  for (const commit of commits) {
    const hit = tierOf(commit, text);
    if (hit) tiers[hit.tier].push({ commit, lit: hit.lit });
  }
  return tiers.flat();
}

const LIT_FROM = 24, LIT_LEAD = 12; // ~38 characters fit a row's subject: a first lit letter past 24 starts it 12 before
// The subject as a row draws it: when the first lit letter is far in, from LIT_LEAD before it after "…", lit moved along.
export function windowed(subject, lit) {
  const first = lit.length ? Math.min(...lit) : 0;
  if (first <= LIT_FROM) return { text: subject, lit };
  const from = first - LIT_LEAD;
  return { text: `…${subject.slice(from)}`, lit: lit.map((i) => i - from + 1) };
}
