// The bulk delete dialog's decisions, pure (no herdr import) so they can be tested.
// `counts`: key -> files with uncommitted changes; null: git couldn't tell; missing: not known yet.

const s = (n) => (n === 1 ? "" : "s");
// Anything but a known 0 counts as changed: only Delete permanently may lose it.
const changed = (counts, key) => counts[key] !== 0;

// The selected button after a key, of `n` in a row: ←/→ move and stop at the ends, Tab wraps (as confirm-safe).
export function step(sel, key, n) {
  if (key === "left") return Math.max(0, sel - 1);
  if (key === "right") return Math.min(n - 1, sel + 1);
  if (key === "tab") return (sel + 1) % n;
  return sel;
}

// A new set with `key` ticked or unticked.
export function tick(ticked, key) {
  const next = new Set(ticked);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

// What a delete does with the ticked items: clean ones go with plain `git worktree remove` (git checks again); changed
// ones are skipped, or, only when `force` (the red choice), go with --force.
export function plan(items, ticked, counts, force) {
  const picked = items.filter((it) => ticked.has(it.key));
  return {
    remove: picked.filter((it) => force || !changed(counts, it.key)).map((it) => ({ ...it, force: force && changed(counts, it.key) })),
    skip: force ? [] : picked.filter((it) => changed(counts, it.key)),
  };
}

// `git symbolic-ref -q HEAD`'s answer -> { known, branch }, as Spaces' (spaces-plus lib headOf; a test keeps them equal).
export function headOf(r) {
  const branch = r.code === 0 ? /^refs\/heads\/([^\0-\x20\x7f]+)\n?$/.exec(r.stdout)?.[1] ?? null : null;
  return { known: branch !== null || (r.code === 1 && r.stdout === "" && r.stderr === ""), branch };
}

// Spaces' git question for commits only on a worktree's branch (spaces-plus lib onlyHereArgs; a test keeps them equal).
export const onlyHereArgs = (branch) => ["rev-list", "--count", "HEAD", "--not", "--remotes", ...(branch ? [`--exclude=${branch}`] : []), "--branches"];

// Its answer -> how many commits; null: couldn't check, never 0. As Spaces'.
export function onlyHereCount(r) {
  const n = r.code === 0 && /^\d+\n?$/.test(r.stdout) ? Number(r.stdout) : null;
  return Number.isSafeInteger(n) ? n : null;
}

// A row's commits mark: its words and tooltip for that count (Spaces' keptNote's words, unless a branch has them), or
// null with none or not finished. `branch`: null when detached.
export function commitsMark(n, branch) {
  if (n === null) return ["commits not checked", "Couldn't check for commits that are only here."];
  if (!n) return null;
  if (branch) return [`${n} not merged`, `${n} commit${s(n)} only on ${branch}: not pushed or merged.`];
  return [`${n} on no branch`, `${n} commit${s(n)} here ${n === 1 ? "is" : "are"} on no branch or remote: deleting leaves ${n === 1 ? "it" : "them"} behind.`];
}

// How many are ticked (n); are on a branch that was just read, and their commits check gave a number (stay: HEAD can
// name a branch that doesn't exist, and that check fails without one); have changes or couldn't be checked for them (d;
// `failed` of them couldn't); couldn't be checked for commits (u); have commits that only their branch has (kept), or
// no branch, and Delete removes them (now) or only Delete permanently does (later).
// `only`: key -> commits (onlyHereCount); missing: not known yet. `branches`: key -> the branch just read, never the
// item's saved one; null: detached; missing: unknown, or not read yet.
function facts(items, ticked, counts, only, branches) {
  const picked = items.filter((it) => ticked.has(it.key)), of = (test) => picked.filter(test).length;
  const lost = (it) => branches[it.key] === null && only[it.key] > 0;
  return { n: picked.length, stay: of((it) => branches[it.key] && typeof only[it.key] === "number"),
    d: of((it) => changed(counts, it.key)), failed: of((it) => counts[it.key] === null), u: of((it) => only[it.key] === null),
    now: of((it) => lost(it) && !changed(counts, it.key)), later: of((it) => lost(it) && changed(counts, it.key)), kept: of((it) => branches[it.key] && only[it.key] > 0) };
}

// The line under the list. In it and the question, what matters most comes first (commits that no branch has, changes,
// failed checks, commits that a branch keeps, then that the branches stay).
export function tally(items, ticked, counts, only, branches) {
  const { n, d, failed, u, now, later, kept } = facts(items, ticked, counts, only, branches);
  if (!n) return "Nothing ticked";
  return [`${n} ticked`, now + later && `${now + later} with commits on no branch`, d && `${d} ${failed ? "changed or unchecked" : "with uncommitted changes"}`,
    u && `${u} not checked for commits`, kept && `${kept} with commits only on ${kept === 1 ? "its branch" : "their branches"}`].filter(Boolean).join(" · ");
}

// The question's words for changes. Plain Delete skips those worktrees; when all have changes, there's no plain Delete.
function changes({ n, d, failed }, short) {
  if (failed) return `${d < n ? "Delete skips " : ""}${d} changed or unchecked.`;
  if (d === n) return `${n === 1 ? "It has" : "All have"} uncommitted changes.`;
  return short ? `Delete skips ${d} with changes.` : `${d} ${d === 1 ? "has" : "have"} uncommitted changes: Delete skips ${d === 1 ? "it" : "them"}.`;
}

// The confirm's question. With commits on no branch or a failed check, shorter words: up to the failed checks, it has
// to fit two lines in a window 800 px wide at zoom 1.2 (lib.test.js). A longer one grows, and then the list moves.
export function question(items, ticked, counts, only, branches) {
  const f = facts(items, ticked, counts, only, branches), { n, stay, d, u, now, later, kept } = f, short = now + later + u > 0;
  const leave = (k) => `${k} ${k === 1 ? "leaves" : "leave"} commits on no branch`;
  const [go, keep] = n === 1 ? ["Its folder goes", "its branch stays"] : ["Their folders go", "their branches stay"];
  return [`Delete ${n}${short ? "" : ` worktree${s(n)}`}?`,
    now ? `${leave(now)}${later ? ` (${now + later} if permanent)` : ""}.` : later && `If permanent, ${leave(later)}.`,
    d && changes(f, short), u && `${u} not checked for commits.`,
    kept && (kept === 1 ? "1 has commits only on its branch, which keeps them." : `${kept} have commits only on their branches, which keep them.`),
    !d && (stay === n ? `${go}; ${keep}.` : `${go}.`)].filter(Boolean).join(" ");
}

// Whether any ticked one has changes (with commits on no branch or not), couldn't be checked for changes or commits,
// or has commits on no branch: the question is red.
export function risky(items, ticked, counts, only, branches) {
  const { d, u, now } = facts(items, ticked, counts, only, branches);
  return d + u + now > 0;
}

// The confirm's buttons, [label, what], left to right, and the selected one: Back, never the red one.
export function choices(n, d) {
  const list = [
    ...(d ? [[`Delete permanently, including ${d} with changes`, "force"]] : []),
    ["Back", "back"],
    ...(n > d ? [[`Delete ${n - d}${d ? " clean" : ""}`, "delete"]] : []),
  ];
  return { list, sel: d ? 1 : 0 };
}

