// "An agent added N shapes": only what arrived from outside the canvas, and never a label or an arrow.
import { test, expect } from "bun:test";
import "../stand-ins.js";
const { shapeIds, unseenIds, seenOf, addedText } = await import("./added.js");

const box = (id, more) => ({ id, type: "rectangle", ...more });
const label = { id: "t", type: "text", containerId: "a" };

test("added: ids new since the last look; what's waiting stays waiting until it's dismissed", () => {
  const before = [box("a"), label], after = [...before, box("b"), { id: "w", type: "arrow" }, box("gone", { isDeleted: true })];
  expect(shapeIds(after)).toEqual(["a", "b"]);
  expect(unseenIds(after, null)).toEqual([]); // never looked: nothing claimed
  const fresh = unseenIds(after, seenOf(before, []));
  expect(fresh).toEqual(["b"]);
  const mine = [...after, box("c")]; // drawn by you while b waits
  expect(unseenIds(mine, seenOf(mine, fresh))).toEqual(["b"]);
  expect(unseenIds(mine, seenOf(mine, []))).toEqual([]); // Got it
  expect([addedText(1), addedText(3)]).toEqual(["An agent added 1 shape", "An agent added 3 shapes"]);
});
