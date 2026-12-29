// What an agent started, folded into rows: about seven however many there are, failures said on the fold.
import { test, expect } from "bun:test";
import { buildTree, fold, subItems, shellItems, metered } from "./lib.js";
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

test("agents needing you come first, then working (their sub-agents count), finished, idle, terminals, ended", () => {
  const items = [item("ended", "idle", { ended: 1 }), item("zsh", "idle", { agent: false }), item("idle", "idle"), item("done", "done"), item("busy", "done"), item("works"), item("asks", "blocked")];
  expect(lanesOf(items, { busy: { subagents: [sub(1)] } }).map((l) => l.a.id)).toEqual(["asks", "busy", "works", "done", "idle", "zsh", "ended"]);
});

test("a bar runs from its start to its end, or to now; one with no times has none", () => {
  const now = Date.now();
  expect(spanOf({ sub: sub(3) }, now).to).toBe(now);
  expect(spanOf({ sub: { running: false, startedAt: null, finishedAt: null, updatedAt: now - MIN } }, now)).toEqual({ from: now - MIN, to: now - MIN });
  expect(spanOf({ sub: { running: false } }, now)).toBe(null);
  expect(spanOf({ shell: shell(9) }, now).to).toBe(now);
});
