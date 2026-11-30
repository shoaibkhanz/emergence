// A section hidden with the sidebar isn't drawn, so its ring can't be brought up to date: its 250 ms check must not ask
// for a redraw then (every redraw redraws the whole window), and must still ask while it is showing. Each section's
// real init() and timer are run, with stand-ins for Herdr's modules (mods/stand-ins.js).
import { describe, test, expect, beforeEach } from "bun:test";
import { stand, initCx, colors } from "./stand-ins.js";

const SECTIONS = { inbox: "./inbox/main.js", ports: "./ports/main.js", "side-chats": "./side-chats/main.js", "spaces-plus": "./spaces-plus/main.js" };
let sidebar;
beforeEach(() => {
  sidebar = undefined;
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  stand.herdr = { layout: () => ({ id: "root", children: sidebar ? [{ id: "sidebar", ...sidebar }] : [] }), shared: () => undefined, setShared() {},
    theme: () => colors, settings: () => ({ zoom: 1 }), spaces: () => [{ id: "new", tabs: [] }], panes: () => [], machines: () => [], agents: () => [], terminals: () => [],
    keys: () => [], window: () => ({ active: false }), home: () => "/h", exec: async () => ({ code: 1, stdout: "", stderr: "" }), run() {}, nextCommand: () => new Promise(() => {}),
    hc: async () => ({}), watchFolder() {}, props: () => ({}) };
});

// The section as Herdr starts it, its keyboard ring out of date: it believes it holds the keyboard, which has gone.
async function stale(name) {
  const { default: View } = await import(SECTIONS[name]);
  const view = Object.create(View.prototype), cx = initCx();
  view.init({}, cx);
  view.ringed = true;
  view.seen = new Set(["new"]); // spaces-plus: it has seen the one space the stand-in lists, so only the ring can ask
  cx.view = view;
  view.refreshGit = () => {}; // spaces-plus: its git reading answers later, and redraws for its own reasons
  await new Promise((r) => setTimeout(r, 0)); // what init started (spaces-plus asks for its machines) has answered
  cx.notified = 0;
  return cx;
}

describe("spaces-plus: a space it hasn't seen yet, ring up to date", () => {
  const fresh = async () => {
    const cx = await stale("spaces-plus");
    Object.assign(cx, { focus: true }); // is_focused matches ringed (true)
    cx.view.seen = new Set(); // the space the stand-in lists ("new") is unseen
    return cx;
  };
  test("hidden: no redraw", async () => {
    sidebar = { size: { px: 268 }, hidden: true };
    const cx = await fresh();
    cx.every(250);
    expect(cx.notified).toBe(0);
    expect(cx.view.born.new).toBeDefined(); // the rest of checkNew still runs
  });
  test("showing: a redraw", async () => {
    sidebar = { size: { px: 268 } };
    const cx = await fresh();
    cx.every(250);
    expect(cx.notified).toBeGreaterThan(0);
  });
});

for (const name of Object.keys(SECTIONS)) {
  describe(name, () => {
    test("hidden with the sidebar: its check never asks for a redraw", async () => {
      sidebar = { size: { px: 268 }, hidden: true };
      const cx = await stale(name);
      cx.every(250);
      expect(cx.notified).toBe(0);
    });
    test("showing: a ring out of date asks for a redraw", async () => {
      sidebar = { size: { px: 268 } };
      const cx = await stale(name);
      cx.every(250);
      expect(cx.notified).toBeGreaterThan(0);
    });
    test("a layout with no sidebar node counts as showing", async () => {
      const cx = await stale(name);
      cx.every(250);
      expect(cx.notified).toBeGreaterThan(0);
    });
  });
}
