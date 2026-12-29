// What an agent started, in the order it's shown, for every view: Trails and the Map draw the same rows (host-free).
// However many there are, an agent stays about seven rows tall: the three longest running and one script by name, and one
// row for the rest of each kind until it's opened.

const KINDS = {
  run: { keep: 3, id: "running", order: 0, name: (n) => `${n} more running` },
  done: { keep: 0, id: "earlier", order: 1e6, name: (n) => `${n} finished` },
  shell: { keep: 1, id: "shells", order: 2e6, name: (n) => `${n} more scripts` },
};
export const GROUP_ID = /#~(running|earlier|shells)$/;

/** One kind's cards (sorted) under their agent: the first few by themselves, the rest under one row that opens. A single
 *  card is never folded away alone. base: what the group's row shares with them; facts: what it says of the rest. */
export function grouped(owner, kind, cards, base, facts) {
  const { keep, id, order, name } = KINDS[kind];
  const all = cards.map((c, i) => ({ ...c, parent: owner, order: order + i }));
  if (all.length <= keep + 1) return all;
  const gid = `${owner}#~${id}`, rest = all.slice(keep);
  return [...all.slice(0, keep), { ...base, id: gid, parent: owner, name: name(rest.length), group: kind, order: order + keep, ...facts(rest) },
    ...rest.map((c) => ({ ...c, parent: gid }))];
}

/** Failed steps under a card (a sub-agent's own, or everything a group holds). */
export const failures = (n) => (n.sub ? n.sub.failed ?? 0 : (n.inside ?? []).reduce((sum, k) => sum + failures(k), 0));

/** What its bar and its line to its agent are coloured by. */
export const kidTone = (d) => (failures(d) ? "blocked" : d.shell || d.shellCard ? "idle" : d.status === "working" ? "working" : "done");

const LAST = 9, ORDER = { blocked: 0, working: 1, done: 2, idle: 3 };
// The most pressing thing under an agent: one that's finished with sub-agents still going isn't done.
const press = (n) => Math.min(n.ended ? LAST : !n.agent ? LAST - 1 : ORDER[n.status] ?? 3, ...(n.inside ?? []).map((k) => (k.sub || k.group ? (k.status === "working" ? 1 : LAST) : press(k))));

/** The agents of a folded tree (lib fold), one lane each, those needing you first: [{ a, w, r, rows: [{ d, depth }] }]. */
export function lanes(repos) {
  const under = (n, depth) => (n.children ?? []).flatMap((d) => [{ d, depth }, ...under(d, depth + 1)]);
  return repos.flatMap((r) => r.worktrees.flatMap((w) => w.agents.map((a) => ({ a, w, r, rows: under(a, 0), at: press(a) })))).sort((x, y) => x.at - y.at);
}

/** When a card was at work, for its bar: { from, to }, or null when that isn't known. */
export function spanOf(d, now) {
  const { sub, shell } = d;
  if (shell) return { from: shell.startedAt, to: now };
  const to = sub?.running ? now : sub?.finishedAt ?? sub?.updatedAt ?? null, from = sub?.startedAt ?? to;
  return to == null || from == null ? null : { from: Math.min(from, to), to };
}
