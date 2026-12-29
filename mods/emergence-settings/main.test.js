// Emergence settings drawn with stand-ins (mods/stand-ins.js): every row is on screen, and Welcome stays reachable
// with the sections list and without it.
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
import { sections } from "./lib.js";
const { default: Settings } = await import("./main.js");

test("every setting is drawn under its section; Welcome is the nav's button, or a last row in a narrow window", async () => {
  const real = globalThis.window, shared = (k) => (k === "agent-graph.historyOffered" ? true : undefined), ran = [];
  stand.herdr = { theme: () => colors, shared, setShared() {}, knownAgents: async () => [], props: () => ({ overlay: "o" }), closeOverlay() {},
    run: (...a) => ran.push(a), settings: () => ({ zoom: 1 }) };
  for (const width of [1400, 700]) {
    globalThis.window = { viewport_size: () => ({ width, height: 900 }) };
    const view = new Settings(), cx = initCx();
    view.init({}, cx);
    stand.said = []; stand.clicks = {};
    view.render(cx);
    for (const s of sections(shared, {}).filter((s) => s.title !== "Welcome")) for (const r of s.rows) expect(stand.said).toContain(r.name);
    stand.clicks[width > 800 ? "es-o-welcome" : "es-welcome"]({}, cx);
    expect(ran.pop()).toEqual(["mod.open", { name: "emergence-welcome" }]);
  }
  globalThis.window = real;
});
