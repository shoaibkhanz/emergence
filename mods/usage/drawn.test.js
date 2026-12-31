// The panel's tabs drawn through its real init() and render() at the widths a panel has, with a stand-in scan.py: names
// are drawn whole, and no rate is shown where there's too little to tell.
import { test, expect } from "bun:test";
import { stand, initCx, colors, paintPath } from "../stand-ins.js";
import { addDays } from "./lib.js";
const { Background } = await import("gpui-kit"); // stand-ins.js provides it
Object.assign(Background, { linear_gradient: () => 0, stop: () => 0 });
const { default: Usage } = await import("./main.js?widths");

const HOUR = 3600000, tc = { edit: 5, read: 1, bash: 1, web: 0, agent: 0, other: 0 }, MODEL = "a-model-with-a-long-name-20260101";
const texts = (el) => typeof el === "string" ? [el] : (el?.calls ?? []).flatMap(([k, a]) => k === "child" ? texts(a) : k === "children" ? a.flatMap(texts) : []);
const session = (i) => { const at = addDays(Date.now(), -i - 1) + 10 * HOUR; return { h: i % 2 ? "claude" : "codex", id: `s${i}`, start: at, end: at + HOUR, repo: "/r", where: "a-repo", sub: false,
  models: { [MODEL]: 3000 }, effort: "high", tok: 3000, tin: 1000, tout: 1000, tcr: 1000, tcw: 0, cost: i % 2 ? 3 : null, req: 9, tools: 7, toolErr: 0, tc,
  aborts: 0, apiErr: 0, compactions: 0, commits: 2, skills: i < 6 ? { "a-skill-with-a-long-name": 1 } : {}, when: [[at, 3000, 1000, 1000, 1000, 0, 3, 2]] }; };

async function draw(tab, width, more = {}) {
  const store = { tab };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem() {} };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1200, height: 900 }) };
  stand.herdr = { layout: () => null, shared: () => undefined, setShared() {}, theme: () => colors, settings: () => ({ zoom: 1 }), props: () => ({}), appHome: () => "/none", run() {},
    window: () => ({ width: 1200, height: 900 }), nextCommand: () => new Promise(() => {}),
    exec: async (_c, args) => args.some((a) => a.endsWith("scan.py")) ? { code: 0, stdout: JSON.stringify({ scanned_at: Date.now(), sessions: Array.from({ length: 16 }, (_, i) => session(i)) }), stderr: "" }
      : { code: 1, stdout: "", stderr: "no" } };
  const v = Object.create(Usage.prototype), cx = initCx();
  cx.sleep = async () => {};
  v.init({}, cx); await new Promise((r) => setTimeout(r, 5));
  Object.assign(v, { width }, more);
  v.render(cx); await new Promise((r) => setTimeout(r, 5));
  return { v, cx, said: texts(v.render(cx)) };
}

for (const width of [300, 480, 640, 1000]) {
  test.each(["overview", "compare", "output", "harnesses", "skills", "rhythm"])(`at ${width} px, %s draws`, async (tab) => {
    const { said } = await draw(tab, width);
    expect(said).toContain("Usage");
    if (tab === "compare" || tab === "harnesses") expect(said.join("\n")).toContain(MODEL);
    if (tab === "skills") expect(said).toContain("a-skill-with-a-long-name");
  });
}

test("Overview says the period in a sentence, and says why a rate is missing", async () => {
  const { said } = await draw("overview", 640);
  expect(said.join(" ")).toContain("16 sessions cost $24.00 and made 32 commits.");
  expect(said).toContain("Was the work any good?");
  expect(said.filter((x) => x.startsWith("Couldn't work out CI: no"))).toHaveLength(1); // ci.py failed: it says so, with no rate
});

test("the week chart can be read as a table", async () => {
  const { v, cx } = await draw("overview", 640);
  stand.clicks["day-table"]({}, cx);
  expect(texts(v.render(cx))).toEqual(expect.arrayContaining(["Show the chart", "Claude Code", "All"]));
});

test("Compare sorts by the column pressed, and draws every figure when narrow", async () => {
  const narrow = await draw("compare", 300);
  expect(narrow.said.join("\n")).toContain("Still there later: not read yet");
  stand.clicks["cmp-h-cost"]({}, narrow.cx);
  expect(narrow.v.sortBy).toBe("cost");
  const wide = await draw("compare", 1000);
  expect(wide.said).toEqual(expect.arrayContaining(["Runs ↓", "Ran smoothly", "Still there later", "Per smooth run", "Tool loops", "Led to a commit"]));
});

test("Skills: a figure that's too thin gives no difference, and an open row has all four with and without", async () => {
  const { v, cx, said } = await draw("skills", 640);
  expect(said.join(" ")).toContain("6 of 16 sessions used a skill, 38% of them.");
  expect(said).toContain("About the same"); // 6 sessions with it, the same cost per commit
  stand.clicks["sk-a-skill-with-a-long-name"]({}, cx);
  v.render(cx); await new Promise((r) => setTimeout(r, 5));
  expect(texts(v.render(cx))).toEqual(expect.arrayContaining(["Cost of a commit", "Median cost of a session", "Smooth runs", "Median commits", "By harness", "By model"]));
});

// The ⓘ cards are read beside the page: each is titled as the figure it explains.
test("an ⓘ about a section or a rate carries its name", async () => {
  const { INFO } = await import("./metric-info.js");
  const r = { tiles: { smooth: null, tokens: 0, cacheShare: null }, rhythm: {}, mix: {} }, said = [];
  for (const tab of ["overview", "compare", "output", "skills"]) said.push(...(await draw(tab, 1000)).said);
  for (const id of ["smooth", "lasted", "models", "anatomy", "skills"]) expect(said).toContain(INFO[id](r, {}).title);
});
