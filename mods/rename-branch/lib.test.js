import { test, expect } from "bun:test";
import { nameProblem, SAFE } from "./lib.js";

const ctx = { old: "feat/x", branches: ["main", "feat/x", "feat/taken"] };

test("SAFE: Git refuses a folder that committed files made a repo", () => {
  expect(SAFE).toEqual(["-c", "safe.bareRepository=explicit"]);
});

test("nameProblem: a free, well-formed name can be used, trimmed", () => {
  expect(nameProblem("feat/y", ctx)).toBe(null);
  expect(nameProblem("  feat/y ", ctx)).toBe(null);
});

test("nameProblem: empty asks for a name; unchanged can't be used and says nothing", () => {
  for (const n of ["", "   "]) expect(nameProblem(n, ctx)).toBe("Type a name.");
  expect(nameProblem("feat/x", ctx)).toBe("");
  expect(nameProblem(" feat/x ", ctx)).toBe("");
});

test("nameProblem: a leading - would be read as an option", () => {
  for (const n of ["-D", "--force", "-x/y"]) expect([n, nameProblem(n, ctx)]).toEqual([n, "A branch name can't start with -."]);
});

test("nameProblem: names Git won't take", () => {
  for (const n of ["a b", "a\tb", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b", "a..b", "a@{b", "/a", "a/", "a//b", "a.", "a.lock"])
    expect([n, nameProblem(n, ctx)]).toEqual([n, "Git won't take that name."]);
});

test("nameProblem: an existing branch is taken", () => {
  expect(nameProblem("feat/taken", ctx)).toBe("That's already a branch.") // the name is in the field above;
  expect(nameProblem("main", ctx)).toBe("That's already a branch.");
});
