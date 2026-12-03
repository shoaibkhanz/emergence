import { test, expect } from "bun:test";
import { needYou, waiting, agentOrder } from "./waiting.js";

const tab = (id, changed_at, settled) => [id, { id, changed_at, settled }];
test("waiting: blocked anywhere, else done or idle in an unsettled tab, never a sub-agent's finish; blocked, done, idle, newest first", () => {
  const a = (address, status, tabId) => ({ address, status, tab: tabId });
  const all = [a("idle-new", "idle", "t3"), a("done-old", "done", "t1"), a("done-new", "done", "t2"), a("working", "working", "t1"),
    a("blocked-settled", "blocked", "t4"), a("done-settled", "done", "t4"), a("sub-done", "done", "t1")];
  const tabs = new Map([tab("t1", 1), tab("t2", 5), tab("t3", 9), tab("t4", 2, true)]);
  const parents = new Map([["sub-done", "done-old"]]);
  expect(waiting(all, tabs, parents).map((x) => x.address)).toEqual(["blocked-settled", "done-new", "done-old", "idle-new"]);
});

test("agentOrder: the cards' addresses, then the rest", () => {
  const all = [{ address: "w" }, { address: "c1" }, { address: "x" }, { address: "c2" }];
  expect(agentOrder([all[3], all[1]], all)).toEqual(["c2", "c1", "w", "x"]);
});

test("needYou: blocked agents and blocked sub-agents, each once", () => {
  const agents = [{ address: "a", status: "blocked" }, { address: "b", status: "working" }];
  const sub = (address, status) => ({ address, status, state: "live", parent: "a", program: { agent: true }, cwd: "/r" });
  expect(needYou(agents, [sub("s", "blocked"), sub("e", "error"), sub("a", "blocked")])).toBe(3);
  expect(needYou([], [])).toBe(0);
});
