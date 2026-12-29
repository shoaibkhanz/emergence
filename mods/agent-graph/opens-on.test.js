// Graph or list when the panel opens, through its real init(), reads and render(): the list when the graph would be too
// small to read, chosen once an opening, and never over the person's own pick.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
const { default: AgentGraph } = await import("./main.js");

const NARROW = 620, WIDE = 1000; // with a sub-agent's column the graph fits at 47% and 79%; without, at 66% and more
const real = { window: globalThis.window, localStorage: globalThis.localStorage };
let store, panel, view, cx, subagents, status, ran, held, live;
const sub = { id: "s1", title: "Review the diff", running: true, status: "working", edited: [], startedAt: 1, tools: 1 };

beforeEach(() => {
  store = {}; subagents = [sub]; status = "working"; ran = []; held = null; live = true;
  panel = { id: "panel", size: { px: NARROW }, children: [{ id: "panel-body", active: "graph" }] };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1600, height: 1000 }) };
  stand.herdr = { layout: () => ({ id: "root", children: [panel] }), props: () => ({ panel: true }), shared: () => undefined, setShared() {}, theme: () => colors,
    settings: () => ({ zoom: 1 }), appHome: () => "/none", run() {}, nextCommand: () => new Promise(() => {}), focused: () => null, spaces: () => [], panes: () => [],
    exec: async (cmd, args) => {
      if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "/r\n/r/.git\nmain\n" };
      if (cmd === "test") return { code: 0, stdout: "" }; // the folder is there
      if (cmd !== "python3") return { code: 1, stdout: "" };
      const script = args[1].split("/").at(-1), agents = { t1: { edited: [], session: "x", subagents } }; // as it was when it was asked
      ran.push(script);
      if (script === "subagents.py") await held;
      return { code: 0, stdout: JSON.stringify(script === "subagents.py" ? { agents } : {}) };
    },
    agents: () => [{ address: "t1", status, title: "Checkout", app: "claude" }],
    terminals: () => [{ address: "t1", state: "live", status, pid: 5, cwd: "/r", program: { name: "Claude Code", key: "claude", agent: true } }] };
});
// The panel's loop ends with its test: a view left polling would call the next file's stand-ins.
afterEach(async () => { live = false; await new Promise((r) => setTimeout(r, 20)); Object.assign(globalThis, real); });

const start = () => {
  cx = initCx();
  cx.sleep = () => new Promise((r) => setTimeout(() => { if (live) r(); }, 1));
  view = Object.create(AgentGraph.prototype);
  view.init({}, cx);
  view.raw = { width: NARROW, height: 900 };
};
const has = (el, id) => (el?.calls ?? []).some(([k, a]) => (k === "id" && a === id) || (k === "child" && has(a, id)) || (k === "children" && a.some((c) => has(c, id))));
// Which of Graph | List is lit (each is a box that gets a background when it's on).
const lit = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? lit(a) : k === "children" ? a.flatMap(lit) : []))
  .concat(["ag-graph", "ag-list-pick"].filter((id) => (el?.calls ?? []).some(([k, a]) => k === "id" && a === id) && el.calls.some(([k]) => k === "bg")));
const drawn = () => { const el = view.render(cx); return has(el, "ag-list") ? "list" : has(el, "ag-canvas") ? "graph" : null; };
const reads = () => new Promise((r) => setTimeout(r, 80)); // the reads the last draw asked for are in
const opened = async () => { drawn(); await reads(); return drawn(); };
// Herdr doesn't draw a hidden panel: only its timers run.
const hide = () => { panel = { ...panel, hidden: true }; cx.every(500); };
const show = (px) => { panel = { ...panel, hidden: false, size: { px } }; };
const reopened = (px) => { hide(); show(px); return opened(); };
const hold = () => { let free; held = new Promise((r) => { free = r; }); return () => { held = null; free(); }; };

test("a narrow panel opens on the list, a wide one on the graph", async () => {
  start();
  expect(await opened()).toBe("list");
  expect(await reopened(WIDE)).toBe("graph");
  expect(await reopened(740)).toBe("list"); // 57%
  expect(await reopened(800)).toBe("graph"); // 62%
});

test("the first time, nothing is chosen before the sub-agents are read: their column is what makes the graph too wide", async () => {
  const free = hold();
  start(); drawn(); await reads();
  const el = view.render(cx);
  expect([has(el, "ag-list"), lit(el), stand.said.at(-1)]).toEqual([false, [], "Reading repositories…"]);
  free(); await reads();
  expect([drawn(), lit(view.render(cx))]).toEqual(["list", ["ag-list-pick"]]);
});

test("shown again it chooses at once, and once more with the sub-agents that came while it was hidden", async () => {
  subagents = []; start();
  expect(await opened()).toBe("graph");
  hide(); await reads(); subagents = [sub]; show(NARROW);
  expect(drawn()).toBe("graph");
  await reads();
  expect(drawn()).toBe("list");
  hide(); show(WIDE);
  expect(drawn()).toBe("graph");
});

test("a read begun before the panel was shown again doesn't settle it, even when nothing works", async () => {
  subagents = []; status = "idle"; start();
  expect(await opened()).toBe("graph");
  const free = hold();
  view.refresh(cx, true); hide(); subagents = [{ ...sub, running: false, endedAt: Date.now() }]; show(NARROW); drawn();
  free(); await reads();
  expect(view.subs.t1.subagents.length).toBe(1);
  drawn();
  expect(view.settled).toBe(true);
});

test("it never changes while the panel is open: not on a drag of its edge, nor as sub-agents come and go", async () => {
  start();
  expect(await opened()).toBe("list");
  panel = { ...panel, size: { px: WIDE } };
  expect(await opened()).toBe("list");
  expect(await reopened(WIDE)).toBe("graph");
  panel = { ...panel, size: { px: NARROW } };
  expect(await opened()).toBe("graph");
  subagents = [sub, { ...sub, id: "s2", parent: "s1" }];
  expect(await opened()).toBe("graph");
});

test("the person's pick wins, and is kept for a new copy", async () => {
  start(); await opened();
  view.setPick("graph");
  expect(drawn()).toBe("graph");
  expect(await reopened(NARROW)).toBe("graph");
  start();
  expect(await opened()).toBe("graph");
  view.setPick("list");
  expect(await reopened(WIDE)).toBe("list");
});

test("a view saved before this: a list stays a list; a graph, the default then, isn't a pick", async () => {
  store.view = "list"; panel.size.px = WIDE; start();
  expect(await opened()).toBe("list");
  store.view = "graph"; panel.size.px = NARROW; start();
  expect(await opened()).toBe("list");
  store.view = "graph"; panel.size.px = WIDE; start();
  expect(await opened()).toBe("graph");
});

test("the list's context figures are read as it opens; on the list by itself, an empty Active says so", async () => {
  start();
  expect(await opened()).toBe("list");
  expect(ran).toContain("context.py");
  subagents = []; status = "idle"; await reads();
  view.subs = {}; view.activeOnly = true; stand.said.length = 0;
  drawn();
  expect(stand.said).toContain("Nothing active right now.");
});

test("the large window opens on the graph at once", () => {
  stand.herdr.props = () => ({ overlay: "o" });
  start();
  expect([drawn(), view.opened, lit(view.render(cx))]).toEqual(["graph", "graph", ["ag-graph"]]);
});
