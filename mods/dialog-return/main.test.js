// dialog-return, drawn with stand-ins for Herdr's modules (mods/stand-ins.js): what it writes to emergence.over.
import { test, expect } from "bun:test";
import { stand, initCx } from "../stand-ins.js";
const { default: DialogReturn } = await import("./main.js");

test("it says open when it opens, and closed with where you were then when it closes; it never takes the keyboard", async () => {
  const wrote = [];
  let space = "s1";
  stand.herdr = { setShared: (k, v) => wrote.push([k, v]), focused: () => ({ space }), spaces: () => [{}, {}, {}] };
  const view = new DialogReturn();
  view.init({}, initCx());
  space = "s2"; // Herdr's dialog moved you on: the way back compares, later (shared/keyboard.js)
  await view.close();
  expect(wrote.map(([k, v]) => [k, v.open, v.went, v.from])).toEqual([
    ["emergence.over", true, undefined, undefined],
    ["emergence.over", false, false, { space: "s1", count: 3 }]]);
});
