// Spaces drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { default: Spaces } = await import("./main.js");

let px;
beforeEach(() => {
  stand.bars = [];
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px } }] }), theme: () => colors, spaces: () => [],
    shared: () => undefined, setShared() {}, settings: () => ({ zoom: 1.2 }), window: () => null };
});
function draw(width) {
  px = width;
  stand.bars = [];
  const view = Object.create(Spaces.prototype);
  Object.assign(view, { kb: { tick() {} }, fh: { is_focused: () => false }, list: {}, foldedSpaces: new Set(), grouped: () => [], shareCursor() {} });
  view.render({});
  return stand.bars;
}

test("the list's scrollbar shows at any width: there are no narrow sizes left without one", () => {
  for (const width of [268, 48, 20]) expect(draw(width)).toEqual(["spaces-list"]);
});
