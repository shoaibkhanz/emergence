// The details dialog drawn with stand-ins for Herdr's modules (an element takes any call and is itself), to count its
// work: Herdr stops a draw that takes too long ("interrupted"), and then the view shows nothing else.
import { test, expect, mock } from "bun:test";

const el = new Proxy(() => el, { get: () => () => el });
const colors = new Proxy({}, { get: () => "#808080" });
const handle = { focus() {}, is_focused: () => false };
mock.module("gpui-kit", () => ({ div: () => el }));
mock.module("gpui-base", () => ({ v_flex: () => el, h_flex: () => el, ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  TextView: { markdown: () => el }, Editor: { new: () => el }, EditorState: { new: () => ({ release() {} }) } }));
mock.module("herdr", () => ({ run() {}, exec: async () => ({}), props: () => ({ detail: {}, owner: "ended:x" }), theme: () => colors,
  setShared() {}, closeOverlay() {}, appHome: () => "/app", home: () => "/home" }));
const { Detail } = await import("./detail.js");

// How many times one draw of `tab` looks at a step, or a file it read, among n (no three of a kind in a row: none fold).
function looks(tab, n, sel = null) {
  let count = 0;
  const counted = (list) => new Proxy(list, { get: (t, k) => { if (typeof k === "string" && /^\d+$/.test(k)) count++; return t[k]; } });
  const view = new Detail({ focus_handle: () => handle, spawn() {}, timer: { after() {} }, notify() {} });
  const steps = Array.from({ length: n }, (_, i) => ({ call: `c${i}`, at: i, tool: i % 2 ? "Read" : "Bash", kind: i % 2 ? "read" : "run",
    label: "x", target: "a/b", ok: true, ms: 1 }));
  const read = Array.from({ length: n }, (_, i) => ({ path: `/r/${i}`, rel: `${i}` }));
  view.d = { running: false, startedAt: 0, steps: counted(steps), read: counted(read), edited: [] };
  view.tab = tab;
  view.sel = { ...view.sel, [tab]: sel };
  view.render();
  return count;
}

test("a draw looks at each row a few times however many there are, so a long sub-agent still draws", () => {
  for (const [tab, sel] of [["steps", null], ["steps", "gone"], ["files", null]]) { // gone: a selection no longer there
    const some = looks(tab, 100, sel), many = looks(tab, 1000, sel);
    expect(some).toBeGreaterThan(0);
    expect({ tab, sel, perRow: Math.round(many / 1000) }).toEqual({ tab, sel, perRow: Math.round(some / 100) });
  }
});
