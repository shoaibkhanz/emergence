// An edge dragged with the pointer: what the size does, and what is kept.
import { beforeEach, expect, test } from "bun:test";
import { colors, stand } from "../mods/stand-ins.js";
const { DragSizes } = await import("./drag-sizes.js");

let kept, writes, sizes;
const cx = { stop_propagation() {}, notify() {} };
const send = (name, x, pressed_button = "left") => sizes.edge(colors, { id: "edge", which: "w", axis: "x", sign: -1 }).calls.find(([k]) => k === name).at(-1)({ position: { x, y: 0 }, pressed_button }, cx);
const make = (more) => new DragSizes({ key: "k", fit: (s) => ({ w: s.w == null ? null : Math.max(100, Math.min(s.w, 300)) }), start: () => 200, ...more });
beforeEach(() => { kept = { k: { other: 1 } }; writes = 0;
  stand.herdr = { shared: (k) => kept[k], setShared: (k, v) => { kept[k] = v; writes++; }, settings: () => ({ zoom: 2 }) }; sizes = make(); });

test("it follows the pointer in Herdr's zoom, within its limits, and is kept once, when you let go", () => {
  send("on_mouse_down", 500);
  send("on_window_mouse_move", 460); expect(sizes.now().w).toBe(220); // 40 px of screen is 20 here, and it grows leftwards
  send("on_window_mouse_move", 0); expect([sizes.now().w, writes]).toEqual([300, 0]);
  send("on_window_mouse_up", 0); expect([kept.k, writes]).toEqual([{ other: 1, w: 300 }, 1]);
  send("on_window_mouse_move", 460); expect(sizes.now().w).toBe(300); // let go: it no longer follows
  expect(make().now().w).toBe(300); // the next one starts there
});
test("let go outside the window, it ends at the next move", () => {
  send("on_mouse_down", 500); send("on_window_mouse_move", 460); send("on_window_mouse_move", 100, null);
  expect([sizes.drag, kept.k.w]).toEqual([null, 220]);
});
test("a press alone keeps nothing, and one before it's measured does nothing", () => {
  send("on_mouse_down", 500); send("on_window_mouse_up", 500); expect([writes, sizes.now().w]).toEqual([0, null]);
  sizes = make({ start: () => null }); send("on_mouse_down", 500); expect(sizes.drag).toBe(null);
});
