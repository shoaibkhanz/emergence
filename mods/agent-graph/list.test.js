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
