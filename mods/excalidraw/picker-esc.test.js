// The folder picker's Esc, the key and a click on its chip: closes the window, or goes back to the pane's drawing.
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { setTimeout, clearTimeout } = globalThis;
const { default: Excalidraw } = await import("./main.js");
Object.assign(globalThis, { setTimeout, clearTimeout }); // main.js sets its own (Herdr has none): other tests keep Bun's

test("the folder picker's Esc: the key and its chip close the window; in a pane they go back to the drawing", () => {
  const shut = [], opened = [], cx = { notify() {}, stop_propagation() {} };
  stand.herdr = { theme: () => colors, home: () => "/h", closeOverlay: (id) => shut.push(id) };
  const view = (over) => Object.assign(Object.create(Excalidraw.prototype), { openFile: (f) => opened.push(f) }, over);
  for (const over of [{ overlay: 7 }, { overlay: null, file: "/r/a.excalidraw" }]) {
    view(over).pickerEsc(cx);
    view(over).pickerKey({ key: "escape" }, cx);
  }
  view({ overlay: null, file: null }).pickerEsc(cx); // nothing to go back to
  expect([shut, opened]).toEqual([[7, 7], ["/r/a.excalidraw", "/r/a.excalidraw"]]);
});
