// What the panel opens on, through its real init(), reads and render(): Trails at every width, unless the person picked
// the Map; a choice saved before Trails still opens something.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
const { default: AgentGraph } = await import("./main.js");

const NARROW = 300, WIDE = 1300;
const real = { window: globalThis.window, localStorage: globalThis.localStorage };
let store, panel, view, cx, subagents, status, ran, live;
const sub = { id: "s1", title: "Review the diff", running: true, status: "working", edited: [], startedAt: 1, tools: 1 };

beforeEach(() => {
  store = {}; subagents = [sub]; status = "working"; ran = []; live = true;
  panel = { id: "panel", size: { px: NARROW }, children: [{ id: "panel-body", active: "graph" }] };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1600, height: 1000 }) };
  stand.herdr = { layout: () => ({ id: "root", children: [panel] }), props: () => ({ panel: true }), shared: () => undefined, setShared() {}, theme: () => colors,
    settings: () => ({ zoom: 1 }), appHome: () => "/none", run() {}, nextCommand: () => new Promise(() => {}), focused: () => null, spaces: () => [], panes: () => [],
    exec: async (cmd, args) => {
      if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "/r\n/r/.git\nmain\n" };
      if (cmd === "test") return { code: 0, stdout: "" }; // the folder is there
      if (cmd !== "python3") return { code: 1, stdout: "" };
      const script = args[1].split("/").at(-1);
      ran.push(script);
      return { code: 0, stdout: JSON.stringify(script === "subagents.py" ? { agents: { t1: { edited: [], session: "x", subagents } } } : {}) };
    },
    agents: () => [{ address: "t1", status, title: "Checkout", app: "claude" }],
    terminals: () => [{ address: "t1", state: "live", status, pid: 5, cwd: "/r", program: { name: "Claude Code", key: "claude", agent: true } }] };
});
// The panel's loop ends with its test: a view left polling would call the next file's stand-ins.
afterEach(async () => { live = false; await new Promise((r) => setTimeout(r, 20)); Object.assign(globalThis, real); });

const start = (px = panel.size.px) => {
  panel.size.px = px;
  cx = initCx();
  cx.sleep = () => new Promise((r) => setTimeout(() => { if (live) r(); }, 1));
  view = Object.create(AgentGraph.prototype);
  view.init({}, cx);
  view.raw = { width: px, height: 900 };
};
const has = (el, id) => (el?.calls ?? []).some(([k, a]) => (k === "id" && a === id) || (k === "child" && has(a, id)) || (k === "children" && a.some((c) => has(c, id))));
// Which of Trails | Map is lit (each is a box that gets a background when it's on).
const lit = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? lit(a) : k === "children" ? a.flatMap(lit) : []))
  .concat(["ag-trails-pick", "ag-map"].filter((id) => (el?.calls ?? []).some(([k, a]) => k === "id" && a === id) && el.calls.some(([k]) => k === "bg")));
const drawn = () => { const el = view.render(cx); return [has(el, "ag-trails") ? "trails" : has(el, "ag-canvas") ? "map" : null, ...lit(el)]; };
const reads = () => new Promise((r) => setTimeout(r, 80)); // the reads the last draw asked for are in
const opened = async () => { drawn(); await reads(); return drawn(); };
const reopened = (px) => { panel = { ...panel, hidden: true }; cx.every(500); panel = { ...panel, hidden: false, size: { px } }; view.raw = { width: px, height: 900 }; return opened(); };
const TRAILS = ["trails", "ag-trails-pick"], MAP = ["map", "ag-map"];

test("it opens on Trails, however wide, at once and as sub-agents come and go", async () => {
  start();
  expect(drawn()).toEqual(TRAILS); // before anything is read
  await reads();
  expect(drawn()).toEqual(TRAILS);
  subagents = [sub, { ...sub, id: "s2" }];
  expect(await reopened(WIDE)).toEqual(TRAILS);
});

test("the person's pick wins, and is kept for a new copy", async () => {
  start(); await opened();
  view.setMode("map");
  expect(drawn()).toEqual(MAP);
  expect(await reopened(WIDE)).toEqual(MAP);
  start();
  expect(await opened()).toEqual(MAP);
  view.setMode("trails");
  start();
  expect(await opened()).toEqual(TRAILS);
});

test("a choice saved before Trails: a list opens Trails, a graph the Map; the older key's graph was only the default", async () => {
  for (const [saved, opens] of [[{ pick: "list" }, TRAILS], [{ pick: "graph" }, MAP], [{ view: "list" }, TRAILS], [{ view: "graph" }, TRAILS], [{ pick: "nonsense" }, TRAILS]]) {
    for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, saved); start();
    expect(await opened()).toEqual(opens);
  }
});

test("the context figures are read as it opens; an empty Active says so", async () => {
  start(); await opened();
  expect(ran).toContain("context.py");
  subagents = []; status = "idle"; await reads();
  view.subs = {}; view.activeOnly = true; stand.said.length = 0;
  drawn();
  expect(stand.said).toContain("Nothing active right now.");
});

test("the large window opens on Trails too", () => {
  stand.herdr.props = () => ({ overlay: "o" });
  start(WIDE);
  expect(drawn()).toEqual(TRAILS);
});
