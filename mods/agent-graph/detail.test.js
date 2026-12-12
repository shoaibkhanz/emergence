// The details dialog drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to count its work: Herdr stops a
// draw that takes too long ("interrupted"), and then the view shows nothing else.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { Detail } = await import("./detail.js");
const { BREATH } = await import("./lib.js");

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

// A step's dot: its colour says what kind of tool, and it says how the call went. Still: done; breathing (the Agents
// graph's working pulse): running; a red ✕: failed. The header's "Working" amber marks no step: it said every shell command was still running.
test("a step's dot: kind by colour; done still, running breathing, failed a red ✕", () => {
  const tone = { working: "#aa0001", blocked: "#aa0002", ansi4: "#aa0003", muted: "#aa0004" };
  stand.herdr.theme = () => new Proxy(tone, { get: (o, k) => o[k] ?? "#808080" });
  const view = new Detail({ focus_handle: () => handle, spawn() {}, timer: { after() {} }, notify() {} });
  const step = (call, kind, ok) => ({ call, at: Number(call.slice(1)), tool: kind === "read" ? "Read" : "Bash", kind, label: call, target: "a/b", ok, ms: ok == null ? null : 5 });
  view.d = { running: true, startedAt: 0, steps: [step("c1", "run", true), step("c2", "read", false), step("c3", "read", null)], read: [], edited: [] };
  view.tab = "steps";
  const root = view.render();
  const kids = (el) => (el.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((x) => x?.calls);
  const all = (el) => [el, ...kids(el).flatMap(all)];
  const row = (id) => all(root).find((el) => el.calls.some(([k, a]) => k === "id" && a === `st-${id}`));
  const has = (els, name, value) => els.some((el) => el.calls.some(([k, a]) => k === name && a === value));
  const dot = (id) => kids(kids(kids(row(id))[1])[0])[0]; // offset, then the indent, its 9px slot, the dot
  const call = (d, name) => d.calls.find(([k, a]) => k === name && (name !== "child" || typeof a === "string"))?.[1] ?? null;
  const look = (id) => { const d = dot(id); return { fill: call(d, "bg") ?? false, pulse: call(d, "loop"), mark: call(d, "child") }; };
  expect(look("c1")).toEqual({ fill: tone.muted, pulse: null, mark: null }); // a finished shell command: filled, grey
  expect(look("c2")).toMatchObject({ pulse: null, mark: "✕" }); // failed: a red ✕
  expect(has([dot("c2")], "text_color", tone.blocked)).toBe(true);
  expect(look("c3")).toEqual({ fill: tone.ansi4, pulse: "opacity", mark: null }); // a read still running: the read colour, breathing
  expect(dot("c3").calls.find(([k]) => k === "loop")[2]).toEqual(BREATH);
  expect(["c1", "c2", "c3"].flatMap((id) => all(row(id))).some((el) => el.calls.some(([k, a]) => k === "bg" && a === tone.working))).toBe(false); // the header's "Working" keeps it
});
