// Graph or list when the panel opens, through its real init() and render(): the list when the graph would be too small
// to read, decided once an opening, and never over the person's own pick.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
const { default: AgentGraph } = await import("./main.js");

const NARROW = 620, WIDE = 1000; // with a sub-agent's column the graph fits at 47% and 79%
const real = { window: globalThis.window, localStorage: globalThis.localStorage };
let store, panel, view, cx;
const sub = { id: "s1", title: "Review the diff", running: true, status: "working", edited: [], startedAt: 1, tools: 1 };

beforeEach(() => {
  store = {};
  panel = { id: "panel", size: { px: NARROW }, children: [{ id: "panel-body", active: "graph" }] };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1600, height: 1000 }) };
  stand.herdr = { layout: () => ({ id: "root", children: [panel] }), props: () => ({ panel: true }), shared: () => undefined, setShared() {}, theme: () => colors,
    settings: () => ({ zoom: 1 }), appHome: () => "/none", run() {}, nextCommand: () => new Promise(() => {}), focused: () => null, spaces: () => [], panes: () => [],
    agents: () => [{ address: "t1", status: "working", title: "Checkout", app: "claude" }],
    terminals: () => [{ address: "t1", state: "live", status: "working", cwd: "/r", program: { name: "Claude Code", key: "claude", agent: true } }] };
});
afterEach(() => { Object.assign(globalThis, real); });

const start = () => { cx = initCx(); view = Object.create(AgentGraph.prototype); view.init({}, cx); view.raw = { width: NARROW, height: 900 }; };
const has = (el, id) => (el?.calls ?? []).some(([k, a]) => (k === "id" && a === id) || (k === "child" && has(a, id)) || (k === "children" && a.some((c) => has(c, id))));
// Which of Graph | List is lit (each is a box that gets a background when it's on).
const lit = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? lit(a) : k === "children" ? a.flatMap(lit) : []))
  .concat(["ag-graph", "ag-list-pick"].filter((id) => (el?.calls ?? []).some(([k, a]) => k === "id" && a === id) && el.calls.some(([k]) => k === "bg")));
const drawn = () => { const el = view.render(cx); return has(el, "ag-list") ? "list" : has(el, "ag-canvas") ? "graph" : null; };
const read = () => Object.assign(view, { loaded: true, subsRead: true, subs: { t1: { edited: [], subagents: [sub] } } }); // git and the sub-agents are in
// Herdr doesn't draw a hidden panel: only its timers run.
const reopen = (px) => { panel = { ...panel, hidden: true }; cx.every(500); panel = { ...panel, hidden: false, size: { px } }; };

test("a narrow panel opens on the list, a wide one on the graph", () => {
  start(); read();
  expect(drawn()).toBe("list");
  reopen(WIDE);
  expect(drawn()).toBe("graph");
  reopen(NARROW);
  expect(drawn()).toBe("list");
});

test("nothing is chosen before the sub-agents are read: their column is what makes the graph too wide", () => {
  start(); view.loaded = true;
  drawn();
  expect([view.opened, stand.said.at(-1)]).toEqual([null, "Reading repositories…"]);
  expect(lit(view.render(cx))).toEqual([]);
  read();
  expect(drawn()).toBe("list");
  expect(lit(view.render(cx))).toEqual(["ag-list-pick"]);
});

test("it never changes while the panel is open: not on a drag of its edge, nor as sub-agents come and go", () => {
  start(); read();
  expect(drawn()).toBe("list");
  panel = { ...panel, size: { px: WIDE } };
  expect(drawn()).toBe("list");
  reopen(WIDE);
  expect(drawn()).toBe("graph");
  panel = { ...panel, size: { px: NARROW } };
  expect(drawn()).toBe("graph");
  view.subs = { t1: { edited: [], subagents: [sub, { ...sub, id: "s2", parent: "s1" }] } };
  expect(drawn()).toBe("graph");
});

test("the person's pick wins, and is kept for a new copy", () => {
  start(); read(); drawn();
  view.setPick("graph");
  expect(drawn()).toBe("graph");
  reopen(NARROW);
  expect(drawn()).toBe("graph");
  start(); read();
  expect(drawn()).toBe("graph");
  view.setPick("list"); reopen(WIDE);
  expect(drawn()).toBe("list");
});

test("a view saved before this: a list stays a list; a graph, the default then, isn't a pick", () => {
  store.view = "list"; start(); read(); panel = { ...panel, size: { px: WIDE } };
  expect(drawn()).toBe("list");
  store.view = "graph"; start(); read(); panel = { ...panel, size: { px: NARROW } };
  expect(drawn()).toBe("list");
});

test("the large window opens on the graph at once", () => {
  stand.herdr.props = () => ({ overlay: "o" });
  start();
  expect(drawn()).toBe("graph");
  expect(view.opened).toBe("graph");
});
