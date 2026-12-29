import { test, expect } from "bun:test";
import { shortPath, step, duKb, sizeText, fate } from "./lib.js";

test("shortPath: home as ~, long paths shortened in the middle, short ones whole", () => {
  expect(shortPath("/Users/me/code/x/wt", "/Users/me")).toBe("~/code/x/wt");
  expect(shortPath("/Users/me/.herdr/worktrees/emergence-sandbox/fix-unicode-names", "/Users/me")).toBe("~/.herdr/…/emergence-sandbox/fix-unicode-names");
  expect(shortPath("/private/tmp/claude-501/-Users-x/abc/scratchpad/gt/wt3", "/Users/me")).toBe("/private/…/gt/wt3");
  expect(shortPath("/Users/meta/x", "/Users/me")).toBe("/Users/meta/x");
});

test("step: ←/→ move along the buttons and stop at the ends, Tab wraps, other keys leave it", () => {
  expect(step(0, "right", 2)).toBe(1);
  expect(step(1, "right", 2)).toBe(1);
  expect(step(1, "left", 2)).toBe(0);
  expect(step(0, "left", 2)).toBe(0);
  expect(step(0, "tab", 2)).toBe(1);
  expect(step(1, "tab", 2)).toBe(0);
  expect(step(1, "left", 3)).toBe(0); // [Delete permanently] [Cancel] [Archive]: ← from Cancel
  expect(step(2, "tab", 3)).toBe(0);
  expect(step(1, "enter", 3)).toBe(1);
});

test("sizes: du's KB as MB or GB; a du that failed, even partly, says nothing", () => {
  expect([duKb({ code: 0, stdout: "823000\t/x\n" }), duKb({ code: 1, stdout: "5\t/x\n" }), duKb(null)]).toEqual([823000, null, null]);
  expect([sizeText(100), sizeText(831000), sizeText(2000000)]).toEqual(["under 1 MB", "851 MB", "2.0 GB"]);
});

test("fate: a branch keeps its commits; detached commits are left behind; what couldn't be checked is said, never kept", () => {
  expect(fate({ branch: "fix/x", changes: 1, only: 1 })).toEqual({ goes: [["1 file you haven't committed", true], ["Files git ignores there", false]],
    stays: ["The branch fix/x", "1 commit not pushed or merged, on that branch"], notes: [] });
  expect(fate({ branch: null, changes: 0, only: 2 })).toEqual({ goes: [["Files git ignores there", false], ["2 commits on no branch or remote: deleting leaves them behind", true]],
    stays: [], notes: ["It isn't on a branch."] });
  expect(fate({ branch: "gone", changes: null, only: null })).toEqual({ goes: [["Any files you haven't committed (couldn't check for them)", true], ["Files git ignores there", false]],
    stays: [], notes: ["Couldn't check for commits that are only here."] });
  const busy = fate({ changes: 0, only: null, space: true, agents: ["Codex"] });
  expect(busy.goes.slice(1)).toEqual([["Its open space and terminals", false], ["Codex is still working in it, and will stop", true]]);
  expect(busy.notes).toContain("Couldn't read its branch.");
});
