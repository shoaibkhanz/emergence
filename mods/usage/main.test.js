// The panel, through its real init() and render(), with a stand-in scan.py: what's drawn for a period that no session
// started in, when one begun before it was still at work there.
import { test, expect } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
import { addDays } from "./lib.js";
const { Background } = await import("gpui-kit"); // stand-ins.js provides it
Object.assign(Background, { linear_gradient: () => 0, stop: () => 0 });
const { default: Usage } = await import("./main.js?drawn"); // its own copy: a read another test file left unanswered would hold this one up

const HOUR = 3600000, tc = { edit: 5, read: 1, bash: 1, web: 0, agent: 0, other: 0 };
const texts = (el) => typeof el === "string" ? [el] : (el?.calls ?? []).flatMap(([k, a]) => k === "child" ? texts(a) : k === "children" ? a.flatMap(texts) : []);

async function draw(tab, custom) {
  const day = addDays(Date.now(), -3), before = addDays(day, -1) + 20 * HOUR, on = day + 10 * HOUR;
  const s = { h: "omp", id: "a", start: before, end: on + HOUR, repo: "/r", where: "r", sub: false, models: { m: 3000 }, effort: null, tok: 3000, tin: 1000, tout: 1000, tcr: 1000, tcw: 0,
    cost: 30, req: 9, tools: 7, toolErr: 0, tc, aborts: 0, apiErr: 0, compactions: 0, commits: 12, skills: {},
    when: [[before, 1000, 1000, 0, 0, 0, 10, 2], [on, 2000, 0, 1000, 1000, 0, 20, 10]] };
  const store = { tab, range: custom ? "custom" : "7", ...(custom ? { custom: JSON.stringify({ from: day, to: day }) } : {}) };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem() {} };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1200, height: 900 }) };
  stand.herdr = { layout: () => null, shared: () => undefined, setShared() {}, theme: () => colors, settings: () => ({ zoom: 1 }), props: () => ({}), appHome: () => "/none", run() {},
    window: () => ({ width: 1200, height: 900 }), nextCommand: () => new Promise(() => {}),
    exec: async (_c, args) => args.some((a) => a.endsWith("scan.py")) ? { code: 0, stdout: JSON.stringify({ scanned_at: Date.now(), sessions: [s] }), stderr: "" } : { code: 1, stdout: "", stderr: "no" } };
  const v = Object.create(Usage.prototype), cx = initCx();
  cx.sleep = async () => {};
  v.init({}, cx); await new Promise((r) => setTimeout(r, 5));
  if (!custom) v.setSel({ kind: "days", keys: new Set([day]) });
  v.render(cx); await new Promise((r) => setTimeout(r, 5));
  return { tiles: v.memo.r.tiles, said: texts(v.render(cx)) };
}

for (const [name, tab, custom, card] of [["Overview, a picked day", "overview", false, "Where the spend went"], ["Overview, a custom day", "overview", true, "Where the spend went"], ["Harnesses, a custom day", "harnesses", true, "Models"]]) {
  test(`${name}: what a session begun the day before spent there is drawn`, async () => {
    const { tiles, said } = await draw(tab, custom);
    expect([tiles.sessions, tiles.cost, tiles.commits]).toEqual([0, 20, 10]);
    expect([said.filter((x) => x.startsWith("No sessions in")), said.includes(card)]).toEqual([[], true]);
  });
}
