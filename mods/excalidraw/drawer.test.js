// The panel's drawer: ⌘O opens and closes it, one click opens a drawing through the same handoff as the window, the
// row's menu has every action, Esc closes the menu then the drawer, and nothing typed is lost on the way.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { setTimeout, clearTimeout } = globalThis;
const { default: Excalidraw } = await import("./main.js");
Object.assign(globalThis, { setTimeout, clearTimeout }); // main.js sets its own (Herdr has none)
const { LibraryView } = await import("./library-view.js");
const { toggleDrawer, frame } = await import("./panel-frame.js");
const { note } = await import("./library-drawer.js");

const INDEX = { v: 1, files: { "a.excalidraw": { title: "Checkout", sum: "1:1", seenSum: "1:1", repos: [], modified: Date.now(), words: "pay here" },
  "b.excalidraw": { title: "Gone", deleted: Date.now(), repos: [] } } };
let ran, view, cx;
beforeEach(() => {
  ran = [];
  stand.said = [];
  stand.herdr = { theme: () => colors, home: () => "/h", appHome: () => "/app", props: () => ({}), shared: () => null, setShared() {},
    panes: () => [], spaces: () => [], focused: () => null, readTextFile: async (p) => (p.endsWith("index.json") ? JSON.stringify(INDEX) : null),
    writeTextFile: async (p, text) => { ran.push(["write", p, text]); }, watchFolder: () => new Promise(() => {}),
    exec: async (...a) => { ran.push(["exec", ...a]); return { code: 0, stdout: "", stderr: "" }; }, run: (...a) => ran.push(["run", ...a]),
    layout: () => ({ id: "root", children: [{ id: "panel", children: [{ id: "stack", active: "excalidraw", children: [{ id: "excalidraw" }] }] }] }) };
  cx = initCx();
  view = Object.assign(Object.create(Excalidraw.prototype), { panelCopy: true, cx, focus: { focus() {} }, panelWidth: 400 });
});
const open = async () => { toggleDrawer(view, cx, (host) => new LibraryView(cx, null, host)); view.drawer.take(INDEX); view.drawer.tab = "all"; };
const key = (keystroke) => view.drawer.key({ keystroke, modifiers: {} }, cx);
const settle = () => new Promise((r) => setTimeout(r, 0));

test("⌘O opens and closes the drawer; what's being typed or previewed goes into the drawing first", async () => {
  const done = [];
  Object.assign(view, { editing: {}, flow: {}, endEdit: () => done.push("edit"), flowCommit: () => done.push("flow") });
  await open();
  expect([view.drawerOpen, done]).toEqual([true, ["edit", "flow"]]);
  key("cmd-o");
  expect(view.drawerOpen).toBe(false);
});

test("one click opens a drawing by open.json, as the window does; narrow closes the drawer, wide keeps it", async () => {
  for (const [width, stays] of [[400, false], [1100, true]]) {
    view.panelWidth = width; view.drawerOpen = false; ran = [];
    await open();
    view.drawer.clickRow("d:a.excalidraw", cx);
    await settle(); await settle();
    expect(ran.some(([k, p, text]) => k === "write" && p.endsWith("/open.json") && text.includes("a.excalidraw"))).toBe(true);
    expect(view.drawerOpen).toBe(stays);
  }
});

test("in a wide panel, words typed after the drawer opened are written before another drawing is asked for", async () => {
  view.panelWidth = 1100;
  await open();
  Object.assign(view, { status: "ready", editing: {}, endEdit: () => { view.editing = null; view.dirty = true; ran.push(["typed"]); },
    save: async () => { view.dirty = false; ran.push(["saved"]); } });
  view.drawer.clickRow("d:a.excalidraw", cx);
  await settle(); await settle();
  const order = ran.map((a) => (a[0] === "write" && a[1].endsWith("/open.json") ? "asked" : a[0])).filter((k) => ["typed", "saved", "asked"].includes(k));
  expect(order).toEqual(["typed", "saved", "asked"]);
});

test("the row's menu has every action the window has; Esc closes the menu, then the drawer", async () => {
  await open();
  view.drawer.openMenu("a.excalidraw", 10, cx);
  stand.said = [];
  frame(view, colors, {});
  for (const label of ["Open", "Pin", "Rename", "Duplicate", "File under…", "Trash", "New drawing", "Open a folder…", "Drawings"]) expect(stand.said).toContain(label);
  key("escape");
  expect([view.drawer.menu, view.drawerOpen]).toEqual([null, true]);
  key("escape");
  expect(view.drawerOpen).toBe(false);
});

test("a click in the Trash brings the drawing back", async () => {
  await open();
  view.drawer.setTab("trash", cx);
  view.drawer.clickRow("d:b.excalidraw", cx);
  await settle(); await settle();
  expect(ran.some((a) => a[0] === "exec" && a[1] === "sh" && a[2][1].startsWith('mv "$1/.trash/$2"'))).toBe(true);
});

test("a row says who changed it, what a search found, or its repo and age", () => {
  const now = Date.now(), r = { repos: [{ key: "github.com/acme/shop" }], modified: now - 3 * 60_000 };
  expect(note(r, null, { now }).text).toBe("shop, 3m ago");
  expect(note({ ...r, sum: "2:2", seenSum: "1:1" }, null, { now }).text).toBe("Changed by an agent");
  expect(note(r, "…pay…", { now }).text).toBe("“…pay…” is in it");
});
