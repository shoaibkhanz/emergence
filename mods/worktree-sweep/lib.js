// The bulk delete dialog's decisions, pure (no herdr import) so they can be tested.
// `counts`: key -> files with uncommitted changes; null: git couldn't tell; missing: not known yet.
// `only`: key -> commits only there (onlyHereCount); null: couldn't check; missing: not known yet.
// `branches`: key -> the branch just read, never the item's saved one; null: detached; missing: unknown, or not read yet.

const s = (n) => (n === 1 ? "" : "s");
// Anything but a known 0 counts as changed, also when only `status` failed: Git might remove that one without --force.
const changed = (counts, key) => counts[key] !== 0;
// Detached, with commits that no branch or remote has: deleting leaves them behind.
const lost = (key, only, branches) => branches[key] === null && only[key] > 0;
// Its commits weren't checked: the check failed, or its count or its branch read is missing or odd (that can't be once
// both checks have ended, but then it's never safe).
const unsure = (key, only, branches) => !Number.isInteger(only[key]) || only[key] < 0 || branches[key] === undefined;
// Whether the checks find a worktree at risk. The one rule for the plan, the buttons, the question and its colour.
// Commits that its own branch keeps don't count. One that isn't at risk can still lose work, such as ignored files.
export const atRisk = (key, counts, only, branches) => changed(counts, key) || unsure(key, only, branches) || lost(key, only, branches);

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

// What a delete asks git to do with the ticked items. Delete skips each one at risk, and the rest go with plain
// `git worktree remove` (git checks for changes again). With `force` (the red choice), none is skipped, and --force is
// only for the changed ones: git refuses the changes it sees without it. Git can still refuse some, such as locked ones.
export function plan(items, ticked, counts, only, branches, force) {
  const picked = items.filter((it) => ticked.has(it.key)), risk = (it) => atRisk(it.key, counts, only, branches);
  return {
    remove: picked.filter((it) => force || !risk(it)).map((it) => ({ ...it, force: force && changed(counts, it.key) })),
    skip: force ? [] : picked.filter(risk),
  };
}

// A row's commits mark: its words and tooltip for that count (Spaces' keptNote's words, unless a branch has them), or
// null with none or not finished. `branch`: null when detached.
export function commitsMark(n, branch) {
  if (n === null) return ["commits not checked", "Couldn't check for commits that are only here."];
  if (!n) return null;
  if (branch) return [`${n} not merged`, `${n} commit${s(n)} only on ${branch}: not pushed or merged.`];
  return [`${n} on no branch`, `${n} commit${s(n)} here ${n === 1 ? "is" : "are"} on no branch or remote: deleting leaves ${n === 1 ? "it" : "them"} behind.`];
}

// How many are ticked (n) and at risk (r): they have commits on no branch (a), have changes or couldn't be
// checked for them (b; `failed` of them couldn't), or their commits weren't checked (c; u of those checks failed: the
// line says only those, as it also shows before a check ends). One worktree can be in more than one. And how many are
// on a branch that was just read (stay: that's said only when none is at risk, so each one's commits check gave
// a number; HEAD can name a branch that doesn't exist, and that check fails without one), or have commits that only
// their branch has (kept).
function facts(items, ticked, counts, only, branches) {
  const keys = items.filter((it) => ticked.has(it.key)).map((it) => it.key), of = (test) => keys.filter(test).length;
  return { n: keys.length, r: of((k) => atRisk(k, counts, only, branches)), a: of((k) => lost(k, only, branches)),
    b: of((k) => changed(counts, k)), failed: of((k) => counts[k] === null), c: of((k) => unsure(k, only, branches)), u: of((k) => only[k] === null),
    stay: of((k) => branches[k]), kept: of((k) => branches[k] && only[k] > 0) };
}

// The line under the list. In it and the question, what matters most comes first (commits that no branch has, changes,
// failed checks, then commits that a branch keeps).
export function tally(items, ticked, counts, only, branches) {
  const { n, a, b, failed, u, kept } = facts(items, ticked, counts, only, branches);
  if (!n) return "Nothing ticked";
  return [`${n} ticked`, a && `${a} with commits on no branch`, b && `${b} ${failed ? "changed or unchecked" : "with uncommitted changes"}`,
    u && `${u} not checked for commits`, kept && `${kept} with commits only on ${kept === 1 ? "its branch" : "their branches"}`].filter(Boolean).join(" · ");
}

// The confirm's question: how many Delete skips, and why (when all are at risk, there's no plain Delete), then the
// commits that a branch keeps. With none at risk, that the folders go, and that the branches stay if that's known.
// Up to the reasons, it's shorter than what was measured to fit two lines in a window 800 px wide at zoom 1.2
// (lib.test.js). A longer one grows, and then the list moves.
export function question(items, ticked, counts, only, branches) {
  const { n, r, a, b, failed, c, stay, kept } = facts(items, ticked, counts, only, branches);
  const keeps = kept && (kept === 1 ? "1 has commits only on its branch, which keeps them." : `${kept} have commits only on their branches, which keep them.`);
  if (!r) {
    const [go, keep] = n === 1 ? ["Its folder goes", "its branch stays"] : ["Their folders go", "their branches stay"];
    return [`Delete ${n} worktree${s(n)}?`, keeps, stay === n ? `${go}; ${keep}.` : `${go}.`].filter(Boolean).join(" ");
  }
  const why = n === 1
    ? [a && "It has commits on no branch.", b && (failed ? "It couldn't be checked for changes." : "It has uncommitted changes."), c && "It couldn't be checked for commits."]
    : [`${r < n ? `Delete skips ${r}` : "All could lose work"}: ${[a && `${a} with commits on no branch`, b && `${b} ${failed ? "changed or unchecked" : "with changes"}`,
      c && `${c} not checked for commits`].filter(Boolean).join(", ")}.`];
  return [`Delete ${n}?`, ...why, keeps].filter(Boolean).join(" ");
}

// The confirm's buttons, [label, what], left to right, for `r` of `n` at risk, and the selected one: Back, never
// the red one. The red one skips none, so it's there whenever one is at risk. Delete skips those at risk.
export function choices(n, r) {
  const list = [
    ...(r ? [[n === 1 ? "Delete permanently" : `Delete all ${n} permanently`, "force"]] : []),
    ["Back", "back"],
    ...(n > r ? [[`Delete ${r ? "the other " : ""}${n - r}`, "delete"]] : []),
  ];
  return { list, sel: r ? 1 : 0 };
}


// `du -sk`'s exec result -> KB, or null (it failed, or some of it couldn't be read: the total would be short).
export const duKb = (r) => (r?.code === 0 && /^\d+\t/.test(r.stdout) ? Number(r.stdout.split("\t")[0]) : null);
// As Finder counts: decimal units of the 1024-byte blocks du reports.
export function sizeText(kb) {
  const mb = (kb * 1024) / 1e6;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : mb < 1 ? "under 1 MB" : `${Math.round(mb)} MB`;
}

// The rows' groups, [heading, indexes into items], in the order drawn: what can't lose work, then what could. One list
// with no heading until every check has ended, so rows don't move under the pointer one by one.
export function groups(items, counts, only, branches) {
  const all = items.map((_it, i) => i);
  if (!items.every((it) => it.key in counts && it.key in only)) return [[null, all]];
  const risk = (i) => atRisk(items[i].key, counts, only, branches);
  return [["No work would be lost", all.filter((i) => !risk(i))], ["Has work that is only here", all.filter(risk)]].filter(([, list]) => list.length);
}

// The next item to measure: from the first one on screen (`first`, a place in `order`) down, then those above it.
// `sizes`: key -> KB, or null (being measured, or couldn't be); missing: not yet. null: none left.
export function nextToMeasure(items, order, first, sizes) {
  const from = Math.max(0, Math.min(first, order.length - 1));
  return [...order.slice(from), ...order.slice(0, from)].map((i) => items[i]).find((it) => !(it.key in sizes)) ?? null;
}

// " , free 843 MB" for a button that removes `list`, only once every one of them is measured.
export const freed = (list, sizes) => (list.length && list.every((it) => Number.isFinite(sizes[it.key]))
  ? `, free ${sizeText(list.reduce((sum, it) => sum + sizes[it.key], 0))}` : "");
