import { test, expect } from "bun:test";
import { leftText } from "./lib.js";

test("the menu says what is only here, and never that nothing is when a check failed", () => {
  expect(leftText({ changes: 1, only: 2 })).toBe("1 file not committed, 2 commits not pushed or merged");
  expect(leftText({ changes: 0, only: 1, detached: true })).toBe("1 commit on no branch");
  expect(leftText({ changes: 0, only: 0 })).toBe("Nothing is only here");
  expect(leftText({ changes: null, only: 0 })).toBe("Couldn't check what's only here");
  expect(leftText({ changes: 2, only: null })).toBe("2 files not committed, couldn't check the rest");
  expect(leftText({ changes: null, only: null })).toBe("Couldn't check what's only here");
});
