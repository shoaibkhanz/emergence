// What an agent started, folded into rows: about seven however many there are, failures said on the fold.
import { test, expect } from "bun:test";
import { buildTree, fold, layout, subItems, shellItems, metered } from "./lib.js";
import { lanes, failures, spanOf } from "./rows.js";
import { sub, done, shell, MIN } from "./panel-setup.js";

const git = () => ({ top: "/r", common: "/r/.git", branch: "main" }), prs = () => undefined;
const item = (id, status = "working", more = {}) => ({ id, cwd: "/r", status, agent: true, name: id, machine: null, ...more });
const lanesOf = (items, scan, folds = {}) => lanes(fold(buildTree(metered(items, scan), git, prs, { subs: [...subItems(items, scan), ...shellItems(items, scan)] }), folds));
const many = (f, n, more) => Array.from({ length: n }, (_, i) => f(i + 1, more?.(i)));
const rowsFor = (n, folds) => lanesOf([item("t1")], { t1: { subagents: [...many(sub, Math.ceil(n / 2)), ...many((i) => done(i + 100), Math.floor(n / 2))], shells: many(shell, n ? 4 : 0) } }, folds)[0].rows;

test("0, 1, 5, 12 and 60 sub-agents: never more than seven rows until a group is opened", () => {
  expect([0, 1, 5, 12, 60].map((n) => rowsFor(n).map((x) => x.d.name))).toEqual([[],
    ["Ticket 1", "bun run dev:4", "3 more scripts"],
    ["Ticket 3", "Ticket 2", "Ticket 1", "2 finished", "bun run dev:4", "3 more scripts"],
    ["Ticket 6", "Ticket 5", "Ticket 4", "3 more running", "6 finished", "bun run dev:4", "3 more scripts"],
    ["Ticket 30", "Ticket 29", "Ticket 28", "27 more running", "30 finished", "bun run dev:4", "3 more scripts"]]); // the longest running first
  expect(rowsFor(60, { "t1#~running": false }).length).toBe(7 + 27);
  expect(rowsFor(60, { t1: true })).toEqual([]);
});

test("a row alone in its kind is itself, not a fold of one", () => {
  const names = (scan) => lanesOf([item("t1")], { t1: scan })[0].rows.map((x) => x.d.name);
  expect(names({ subagents: many(sub, 4) }).length).toBe(4);
  expect(names({ subagents: [done(1)], shells: many(shell, 2) })).toEqual(["Ticket 1", "bun run dev:2", "bun run dev:1"]);
});

test("a fold says the failures inside it", () => {
  const rows = lanesOf([item("t1")], { t1: { subagents: [...many(sub, 6, (i) => ({ failed: i ? 0 : 2 })), ...many(done, 3, () => ({ failed: 1 }))] } })[0].rows;
  expect(rows.map((x) => [x.d.name, failures(x.d)])).toEqual([["Ticket 6", 0], ["Ticket 5", 0], ["Ticket 4", 0], ["3 more running", 2], ["3 finished", 3]]);
});

test("a repo's agents stay together in the Map's order: its repos, its worktrees, then its agents", () => {
  const at = { "/shop": ["/shop/.git", "main"], "/shop-tax": ["/shop/.git", "tax"], "/api": ["/api/.git", "main"] };
  const git2 = (_m, c) => ({ top: c, common: at[c][0], branch: at[c][1], ahead: 0, behind: 0 });
  const tree = buildTree(metered([item("tax", "idle", { cwd: "/shop-tax" }), item("api", "working", { cwd: "/api" }), item("shop", "blocked", { cwd: "/shop" })], {}), git2, prs, {});
  const all = lanes(fold(tree, {}));
  expect(all.map((l) => [l.r.name, l.w.branch, l.a.id])).toEqual([["shop", "main", "shop"], ["shop", "tax", "tax"], ["api", "main", "api"]]); // the idle one beside its repo's, not last
  const onMap = layout(tree).nodes.filter((n) => n.kind === "agent").sort((a, b) => a.y - b.y).map((n) => n.data.id);
  expect(all.map((l) => l.a.id)).toEqual(onMap);
});

test("a bar runs from its start to its end, or to now; one with no times has none", () => {
  const now = Date.now();
  expect(spanOf({ sub: sub(3) }, now).to).toBe(now);
  expect(spanOf({ sub: { running: false, startedAt: null, finishedAt: null, updatedAt: now - MIN } }, now)).toEqual({ from: now - MIN, to: now - MIN });
  expect(spanOf({ sub: { running: false } }, now)).toBe(null);
  expect(spanOf({ shell: shell(9) }, now).to).toBe(now);
});
