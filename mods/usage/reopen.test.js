// A panel shown again rescans at once, through its real init(), timers and render(). Herdr doesn't draw a hidden panel:
// only its timers run.
import { test, expect } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
const { Background } = await import("gpui-kit"); // stand-ins.js provides it
Object.assign(Background, { linear_gradient: () => 0, stop: () => 0 });
const { default: Usage } = await import("./main.js?reopen"); // its own copy: a read another test file left unanswered would hold this one up

test("shown again, it rescans at once; while it stays open, or hidden, it doesn't", async () => {
  let hidden = false, active = "usage", scans = 0;
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1200, height: 900 }) };
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", active }] }] }), shared: () => undefined, setShared() {},
    theme: () => colors, settings: () => ({ zoom: 1 }), props: () => ({ panel: true }), appHome: () => "/none", run() {}, window: () => ({ width: 1200, height: 900 }), nextCommand: () => new Promise(() => {}),
    exec: async (_c, args) => {
      if (!args.some((a) => a.endsWith("scan.py"))) return { code: 1, stdout: "", stderr: "no" };
      scans++;
      return { code: 0, stdout: JSON.stringify({ scanned_at: Date.now(), sessions: [] }), stderr: "" };
    } };
  const view = Object.create(Usage.prototype), cx = initCx(), rest = () => new Promise((r) => setTimeout(r, 5));
  cx.sleep = async () => {};
  view.init({}, cx); view.render(cx); await rest();
  const opened = scans;
  expect(opened).toBeGreaterThan(0);

  cx.every(500); view.render(cx); await rest();
  expect(scans).toBe(opened); // still open

  hidden = true; cx.every(500); await rest();
  expect(scans).toBe(opened);
  hidden = false; view.render(cx); await rest();
  expect(scans).toBe(opened + 1);

  active = "graph"; cx.every(500); // another panel in its place
  active = "usage"; view.render(cx); await rest();
  expect(scans).toBe(opened + 2);
});
