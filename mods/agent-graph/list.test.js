// The list drawn with stand-ins for Herdr's modules (mods/stand-ins.js): a live agent's context figure reaches its row.
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { div } = await import("gpui-kit");
const { list } = await import("./list.js");

test("a row draws its agent's context share; a row with none read draws none", () => {
  const view = { ctx: { t1: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } },
    owners: new Map(), cardConflicts: () => [], worktreeConflicts: () => [], tip: () => null, totalLine: () => "",
    chevron: () => div(), dot: () => div(), branchTag: (_t, el) => el, measure: (el) => el };
  const agent = (id) => ({ id, name: `agent ${id}`, status: "working", agent: true, total: {}, children: [], program: { name: "Claude" } });
  const tree = [{ id: "r", kind: "repo", name: "app", worktrees: [{ id: "w", kind: "worktree", branch: "main", total: {}, agents: [agent("t1"), agent("t2")] }] }];
  stand.said = [];
  stand.tips = [];
  list.call(view, colors, tree);
  expect(stand.said.filter((s) => s.endsWith("%"))).toEqual(["50%"]);
  expect(stand.tips.filter((t) => /compacts/.test(t))).toEqual([]); // the meter shows no hover text
});

test("an agent's shells: a group row and a row each, with how long it's been open; a row goes to its agent", () => {
  const NOW = 1_790_000_000_000, H = 3_600_000, opened = [], toggled = [];
  const view = { now: NOW, ctx: {}, owners: new Map(), cardConflicts: () => [], worktreeConflicts: () => [], tip: () => null, totalLine: () => "",
    chevron: () => div(), dot: () => div(), branchTag: (_t, el) => el, measure: (el) => el, summaryChip: () => div(),
    open: (a) => opened.push(a.id), toggle: (a) => toggled.push(a.id), shellMark: () => div() };
  const shell = { id: "b1", label: "Wait for the rebuild", by: null, startedAt: NOW - 11 * H, outputAt: null, overran: false, byDone: false };
  const row = { id: "t1#~shells#b1", owner: "t1", name: shell.label, status: "idle", agent: true, shell, total: {}, children: [] };
  const group = { id: "t1#~shells", owner: "t1", name: "1 shell", status: "idle", agent: true, group: "shell", shellCard: 1, oldest: shell.startedAt, overran: 0, total: {}, children: [row] };
  const agent = { id: "t1", name: "agent", status: "idle", agent: true, total: {}, children: [group] };
  const tree = [{ id: "r", kind: "repo", name: "app", worktrees: [{ id: "w", kind: "worktree", branch: "main", total: {}, agents: [agent] }] }];
  stand.said = [];
  stand.clicks = {};
  list.call(view, colors, tree);
  for (const s of ["1 shell", "oldest 11h", "Wait for the rebuild", "open 11h, no output", ">_"]) expect(stand.said).toContain(s);
  expect(stand.said.filter((x) => x === "Idle")).toEqual(["Idle"]); // the agent's only: a shell isn't an agent, no state word
  stand.clicks["l:t1#~shells#b1"]({}, { notify() {} });
  stand.clicks["l:t1#~shells"]({}, { notify() {} });
  expect(opened).toEqual(["t1#~shells#b1"]); // open() takes a shell row to its agent's terminal (main.js)
  expect(toggled).toEqual(["t1#~shells"]);
});

test("a shell row's ring blinks while it's writing", () => {
  const NOW = 1_790_000_000_000, marks = [];
  const view = { now: NOW, ctx: {}, owners: new Map(), cardConflicts: () => [], worktreeConflicts: () => [], tip: () => null, totalLine: () => "",
    chevron: () => div(), dot: () => div(), branchTag: (_t, el) => el, measure: (el) => el, summaryChip: () => div(), open() {}, toggle() {},
    shellMark: (_t, _z, writing) => { marks.push(writing); return div(); } };
  const shell = (id, outputAt) => ({ id, label: id, by: null, startedAt: NOW - 3_600_000, outputAt, overran: false, byDone: false });
  const rows = [shell("b1", NOW - 60_000), shell("b2", null)].map((s) => ({ id: `t1#~shells#${s.id}`, owner: "t1", name: s.label, status: "idle", agent: true, shell: s, total: {}, children: [] }));
  const group = { id: "t1#~shells", owner: "t1", name: "2 shells", status: "idle", agent: true, group: "shell", shellCard: 2, oldest: NOW - 3_600_000, overran: 0, lastOutput: NOW - 60_000, total: {}, children: rows };
  const agent = { id: "t1", name: "agent", status: "idle", agent: true, total: {}, children: [group] };
  list.call(view, colors, [{ id: "r", kind: "repo", name: "app", worktrees: [{ id: "w", kind: "worktree", branch: "main", total: {}, agents: [agent] }] }]);
  expect(marks).toEqual([true, true, false]); // the group (one of its shells writes), b1, b2
});
