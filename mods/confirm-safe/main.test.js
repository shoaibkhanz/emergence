// The confirm, drawn with stand-ins for Herdr's modules (mods/stand-ins.js): what a click on each button does. No Git,
// and nothing runs: run and closeOverlay are stand-ins.
import { test, expect, mock, afterAll } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { default: ConfirmSafe } = await import("./main.js");

// The stand-ins are one element that keeps only text. In this file, each h_flex keeps its on_click, by its id.
const flat = { ...await import("gpui-base") }, clicks = {};
function row() {
  let id;
  const el = new Proxy({}, { get: (_me, k) => (...a) => {
    if (k === "id") [id] = a;
    if (k === "on_click") clicks[id] = a[0];
    return el;
  } });
  return el;
}
mock.module("gpui-base", () => ({ ...flat, h_flex: row }));
afterAll(() => { mock.module("gpui-base", () => flat); });

test("a double-click never confirms: each button ignores a click counted above 1; a first, late or uncounted click works", () => {
  const command = { name: "spaces-plus.delete" }, extra = { action: "Delete permanently", warn: "It loses changes.", command: { name: "spaces-plus.force-delete" } };
  // Its props, and what each button runs, left to right (null: Cancel).
  const dialogs = [[{ action: "Delete", danger: true, command }, [null, command]], [{ action: "Archive", command, extra }, [extra.command, null, command]]];
  for (const [props, runs] of dialogs) for (const [i, ran] of runs.entries()) {
    // No count, or 0: a click that isn't the mouse's, such as a key's or a screen reader's.
    for (const late of [{ click_count: 1 }, { click_count: 0 }, {}, undefined]) {
      const did = [];
      stand.herdr = { props: () => props, theme: () => colors, home: () => "/home/me", setShared() {}, closeOverlay: () => did.push("closed"), run: (name) => did.push(name) };
      const view = new ConfirmSafe();
      view.init({}, { focus_handle: () => ({ focus() {} }), timer: { after() {} } });
      view.render();
      for (const n of [2, 3, 9]) clicks[`b${i}`]({ click_count: n }); // the rest of a double-click that began before the dialog opened
      expect([i, did]).toEqual([i, []]);
      clicks[`b${i}`](late);
      expect([i, late, did]).toEqual([i, late, ["closed", ...(ran ? [ran.name] : [])]]);
    }
  }
});
