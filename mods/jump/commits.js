// ⌘E's c: the focused repo's newest 1,000 commits, read exactly as the Git log reads them (log-format.js: the same
// `git log`, blank filter, HEAD and every worktree's head), so the two never disagree; and the match as you type.
// It runs Git only through the `git` it's given, and never changes what it's given.
import { FULL_ID, logArgs, parseLog } from "./log-format.js";
import { prepOf, fuzzyOf, wordsOf, fuzzyHit } from "./fuzzy.js";

export { wordsOf, fuzzyHit };

export const LIMIT = 1000; // the Git log's first read (pr-review log-live.js LIMIT): ↵ always finds the commit listed there
const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };

// git(args, cwd) -> Promise<{ code, stdout, stderr }>, with READ put in front by the caller.
// -> { top, head (HEAD has a commit), heads (worktrees' full IDs), commits, more (Git has older ones) } or { error }: no repo, or Git's own last word on a log it couldn't read.
export async function readCommits(git, cwd) {
  const top = await git(["rev-parse", "--show-toplevel"], cwd);
  if (top.code !== 0 || !top.stdout.trim()) return { error: "No repo here" };
  const dir = top.stdout.replace(/\n$/, "");
  const [list, head] = await Promise.all([git(["worktree", "list", "--porcelain"], dir), git(["rev-parse", "--verify", "-q", "HEAD"], dir)]);
  const heads = list.code === 0 ? [...list.stdout.matchAll(/^HEAD (\S+)$/gm)].map((m) => m[1]).filter((id) => FULL_ID.test(id) && !/^0+$/.test(id)) : []; // all zeros: unborn
  const log = await git(["--no-replace-objects", ...logArgs(BLANK, LIMIT, head.code === 0, heads).args], dir);
  if (log.code !== 0) return { error: (log.stderr ?? "").trim().split("\n").filter(Boolean).at(-1) || "Git couldn't read the log" };
  const parsed = parseLog(log.stdout), commits = parsed.slice(0, LIMIT); // logArgs reads one more, to tell
  commits.forEach(prepped); // split here, in the caller's task: in render, 1,000 at once can pass its ~100 ms
  return { top: dir, head: head.code === 0, heads, commits, more: parsed.length > LIMIT };
}

const preps = new WeakMap(); // commit -> its subject and author split, so each keystroke only compares
const prepped = (c) => preps.get(c) ?? preps.set(c, { subject: prepOf(c.subject), author: prepOf(c.author ?? "") }).get(c);
// One commit against what's typed -> { tier, lit } or null: the subject's fuzzy rank (0 to 3), or a commit ID prefix
// (4+ hex) as 0; else 4 when the author fits.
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
