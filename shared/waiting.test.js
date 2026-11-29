import { test, expect } from "bun:test";
import { needYou } from "./waiting.js";

test("needYou: blocked agents and blocked sub-agents, each once", () => {
  const agents = [{ address: "a", status: "blocked" }, { address: "b", status: "working" }];
  const sub = (address, status) => ({ address, status, state: "live", parent: "a", program: { agent: true }, cwd: "/r" });
  expect(needYou(agents, [sub("s", "blocked"), sub("e", "error"), sub("a", "blocked")])).toBe(3);
  expect(needYou([], [])).toBe(0);
});
