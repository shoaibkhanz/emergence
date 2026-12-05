import { test, expect } from "bun:test";
import { cleanTitle, taskOf } from "./task.js";

test("taskOf: a name you gave the tab, else what the agent is on; a name Emergence gave it (the branch) isn't the task", () => {
  const program = { name: "Claude Code", key: "claude" }, a = { program, title: "Add rate limits" };
  expect(taskOf(a, { id: "t1", named: true, name: "Limits" }, {})).toBe("Limits");
  expect(taskOf(a, { id: "t1", named: true, name: "feat/rate-limit" }, { t1: "feat/rate-limit" })).toBe("Add rate limits");
  expect(taskOf(a, { id: "t1", named: true, name: "Limits" }, { t1: "feat/rate-limit" })).toBe("Limits"); // renamed since
  expect(taskOf({ program, title: "✳ Add rate limits" }, { id: "t1", name: "1" }, {})).toBe("Add rate limits");
  for (const title of ["", "Claude Code", "claude", "~/code/shop", "me@mac"]) expect(taskOf({ program, title }, { id: "t1", named: true, name: "main" }, { t1: "main" })).toBe("Claude Code");
});

test("cleanTitle: harness marks and icon glyphs off; a title that isn't text is none", () => {
  expect(cleanTitle("π > ⁂Fix the build")).toBe("Fix the build");
  expect(cleanTitle(" Two  words ")).toBe("Two words");
  expect(cleanTitle(7)).toBe("");
  expect(taskOf({ title: 7, program: { key: "claude", name: "Claude Code" } }, null, undefined)).toBe("Claude Code");
});
