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

// Spaces' git question for commits only on a worktree's branch (spaces-plus lib onlyHereArgs; a test keeps them equal).
export const onlyHereArgs = (branch) => ["rev-list", "--count", "HEAD", "--not", "--remotes", ...(branch ? [`--exclude=${branch}`] : []), "--branches"];

// Its answer -> how many commits; null: couldn't check, never 0. As Spaces' (onlyHereCount; keptNote's words for null).
export function onlyHereCount(r) {
  const n = r.code === 0 && /^\d+\n?$/.test(r.stdout) ? Number(r.stdout) : null;
  return Number.isSafeInteger(n) ? n : null;
}
export const UNCHECKED = "Couldn't check for commits that are only here.";

// `u` worktrees that couldn't be checked, then the `c` known to have some: a line cut short loses the known ones first.
const unchecked = (u, c = 0) => `${u} not checked for commits only there${c ? `; ${c} ${c === 1 ? "has" : "have"} some` : ""}`;

// The line under the list. `only`: key -> commits only on its branch (onlyHereCount); missing: not known yet.
export function tally(items, ticked, counts, only = {}) {
  const picked = items.filter((it) => ticked.has(it.key)), d = picked.filter((it) => changed(counts, it.key)).length;
  const c = picked.filter((it) => only[it.key] > 0).length, u = picked.filter((it) => only[it.key] === null).length;
  if (!picked.length) return "Nothing ticked";
  return `${picked.length} ticked` + (d ? ` · ${d} with uncommitted changes` : "")
    + (u ? ` · ${unchecked(u, c)}` : c ? ` · ${c} with commits only on ${c === 1 ? "its branch" : "their branches"}` : "");
}

// The confirm's question: `n` ticked, `d` of them with changes, `c` with commits only on their branch, `u` that
// couldn't be checked for those. One line at 680: with `u`, the other words get shorter, never `d` or `u`.
export function question(n, d, c = 0, u = 0) {
  const head = `Delete ${n} worktree${s(n)}?`;
  if (!d && u) return `${head} ${c ? "Their" : "Their folders go; their"} branches stay. ${unchecked(u, c)}.`;
  const kept = !c ? "" : ` ${c === n && n === 1 ? "It has" : `${c} ${c === 1 ? "has" : "have"}`} commits only there.`;
  if (!d) return `${head} Their folders go; their branches stay.${kept}`;
  const unsure = u ? ` ${unchecked(u)}.` : "";
  if (d === n) return `${head} ${n === 1 ? "It has" : "All have"} uncommitted changes.${unsure}`;
  return `${u ? `Delete ${n}?` : head} ${d} ${d === 1 ? "has" : "have"} uncommitted changes: Delete skips ${d === 1 ? "it" : "them"}.${unsure}`;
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

