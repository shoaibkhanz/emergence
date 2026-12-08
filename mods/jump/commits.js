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
  const commits = parseLog(log.stdout).slice(0, LIMIT);
  commits.forEach(prepped); // split here, in the caller's task: in render, 1,000 at once can pass its ~100 ms
  return { top: dir, head: head.code === 0, heads, commits };
}

export const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
const WORD = /[\p{L}\p{N}]+/gu;
// One typed word against one word of the text, both lower case -> [rank, lit offsets in it], or null. Rank 0: the
// whole word; 1: its start; 2: inside it; 3: its letters in order, from the word's first letter.
function inWord(word, w) {
  if (word === w) return [0, range(0, w.length)];
  if (word.startsWith(w)) return [1, range(0, w.length)];
  const at = word.indexOf(w);
  if (at >= 0) return [2, range(at, w.length)];
  if (word[0] !== w[0]) return null;
  const lit = [0];
  for (let k = 1, from = 1; k < w.length; k++) {
    const j = word.indexOf(w[k], from);
    if (j < 0) return null;
    lit.push(j);
    from = j + 1;
  }
  return [3, lit];
}

// ⌘E's one fuzzy rule: text, what's typed -> { tier, lit } when every typed word fits one word of the text (its best
// fit), ranked by the worst of them; else null. Letters never match across words: "chk" finds "check" and
// "checkpoint", not "Cache the key". lit: text indices to light.
export const fuzzyHit = (text, typed) => fuzzyOf(prepOf(text), wordsOf(typed));

// A text split once: lower case, and its words with where each starts.
const prepOf = (text) => {
  const lower = text.toLowerCase();
  return { lower, parts: [...lower.matchAll(WORD)].map((m) => [m[0], m.index]) };
};
// Every typed word's letters in order somewhere in the text: needed for any fit, and cheap (render has ~100 ms).
const mayFit = (lower, words) => words.every((w) => {
  for (let k = 0, from = 0; k < w.length; k++, from++) if ((from = lower.indexOf(w[k], from)) < 0) return false;
  return true;
});

function fuzzyOf({ lower, parts }, words) {
  if (!words.length || !mayFit(lower, words)) return null;
  let tier = 0;
  const lit = [];
  for (const w of words) {
    let best = null;
    for (const [word, at] of parts) {
      const hit = inWord(word, w);
      if (hit && (!best || hit[0] < best[0])) best = [hit[0], hit[1].map((k) => k + at)];
      if (best?.[0] === 0) break;
    }
    if (!best) return null;
    tier = Math.max(tier, best[0]);
    lit.push(...best[1]);
  }
  return { tier, lit };
}

// One commit against what's typed -> { tier, lit } or null: the subject's fuzzy rank (0 to 3), or a commit ID prefix
// (4+ hex) as 0; else 4 when the author fits.
const preps = new WeakMap(); // commit -> its subject and author split, so each keystroke only compares
const prepped = (c) => preps.get(c) ?? preps.set(c, { subject: prepOf(c.subject), author: prepOf(c.author ?? "") }).get(c);
function tierOf(c, text, words) {
  const p = prepped(c), hit = fuzzyOf(p.subject, words);
  if (hit) return hit;
  if (/^[0-9a-f]{4,}$/.test(text) && c.oid.startsWith(text)) return { tier: 0, lit: [] };
  return fuzzyOf(p.author, words) ? { tier: 4, lit: [] } : null;
}

// commits (the log's order), what's typed -> [{ commit, lit: subject indices to light }], best tier first, the log's
// order within each.
export function matchCommits(commits, typed) {
  const text = typed.trim().toLowerCase();
  if (!text) return commits.map((commit) => ({ commit, lit: [] }));
  const tiers = [[], [], [], [], []], words = wordsOf(text);
  for (const commit of commits) {
    const hit = tierOf(commit, text, words);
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
