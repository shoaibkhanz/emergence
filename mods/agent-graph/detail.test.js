// The details dialog drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to count its work: Herdr stops a
// draw that takes too long ("interrupted"), and then the view shows nothing else.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { Detail } = await import("./detail.js");

const handle = { focus() {}, is_focused: () => false };
beforeEach(() => {
  stand.herdr = { props: () => ({ detail: {}, owner: "ended:x" }), theme: () => colors, exec: async () => ({}), appHome: () => "/app", home: () => "/home" };
});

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
