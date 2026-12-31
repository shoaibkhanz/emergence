// What a sub-agent's details say, in its window or in the panel: told, said, doing, and each step opened to its code.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { Detail } = await import("./detail.js");
const { windowDetails } = await import("./details.js");
const { pieces, codeRows } = await import("./step-code.js");
const { ONE_LINE } = await import("./detail-head.js");

const MIN = 60_000, tasks = [];
let ran, answer;
const cx = { focus_handle: () => ({ focus() {} }), spawn: (f) => tasks.push(f(cx)), sleep: () => new Promise(() => {}), timer: { after() {} }, notify() {}, stop_propagation() {} };
beforeEach(() => {
  ran = [];
  tasks.length = 0;
  answer = {};
  Object.assign(stand, { said: [], texts: [], clicks: {} });
  stand.herdr = { props: () => ({ detail: { harness: "claude" }, owner: "t1", ownerName: "Margo" }), theme: () => colors, home: () => "/h", appHome: () => "/app", settings: () => ({}), shared: () => undefined,
    exec: async (_c, args) => { ran.push([args[2], JSON.parse(args[3] ?? "null")]); return { code: 0, stdout: JSON.stringify(answer) }; } };
});
const draw = (d, { p, host, tab = "overview" } = {}) => {
  const v = new Detail(cx, p, host);
  Object.assign(v, { loading: false, tab, d: { steps: [], read: [], edited: [], running: false, startedAt: Date.now() - 12 * MIN, endedAt: Date.now() - 5 * MIN, ...d } });
  Object.assign(stand, { said: [], texts: [] });
  v.root = v.render();
  return v;
};
const step = (call, kind, ok, more) => ({ call, at: Date.now(), tool: "x", kind, label: `do ${call}`, target: "a/b.py", ok, ms: 5, ...more });

test("finished: what it was told and what it gave back, who asked and how long it took", () => {
  draw({ task: "Find the bug", result: "It was the timer." });
  expect(stand.said).toEqual(expect.arrayContaining(["Instruction", "Output"]));
  expect(stand.texts).toEqual(["Find the bug", "It was the timer."]);
  expect(stand.said.some((x) => /^Asked by Margo at \d+:\d\d, finished 5m ago after 7m 0s$/.test(x))).toBe(true);
});

test("working: the last thing it said, and what it's doing now; nothing said yet is said", () => {
  const steps = [step("c1", "run", null, { label: "Run the tests", target: "bun test" })];
  draw({ running: true, task: "x", result: null, said: { text: "Two left.", at: Date.now() - MIN }, steps });
  expect(stand.said).toContain("Still working. This is the last thing it said, 1m ago:");
  expect(stand.texts).toContain("Two left.");
  expect(stand.said).toEqual(expect.arrayContaining(["Now: Run the tests", "bun test"]));
  draw({ running: true, task: "x", said: null });
  expect(stand.said).toContain("Still working. It hasn't said anything yet.");
  draw({ running: true, task: "x", result: "Two left.", said: { text: "Two left.", at: Date.now() } }); // the newest line isn't its report while it works
  expect(stand.said).toContain("Still working. This is the last thing it said, just now:");
});

test("no report, and an instruction Codex encrypts, are said plainly", () => {
  draw({ task: null, result: null });
  expect(stand.said).toEqual(expect.arrayContaining(["Its transcript has no instruction.", "It finished without saying what it found. Its steps show what it did."]));
  draw({ task: null, result: "ok" }, { p: { detail: { harness: "codex" } } });
  expect(stand.said).toContain("Codex encrypts what it tells a sub-agent, so it can't be shown.");
});

test("its figures stay: calls, failures, tokens, cost, model, kind, worktree and what it did", () => {
  draw({ task: "x", result: "y", tokens: 240_000, cost: 0.22, costKind: "estimate", estimate: true, model: "claude-opus-5-5", type: "Explore", worktree: "/r/.wt/fix",
    steps: [step("c1", "run", true), step("c2", "read", false)] });
  expect(stand.said).toEqual(expect.arrayContaining(["Tool calls", "2", "1 failed", "Tokens", "240k", "Cost", "at API prices", "opus-5-5", "Explore", "fix", "Run 1", "Read 1"]));
});

test("the failed steps are open already, read in one run; closing one keeps it closed", async () => {
  answer = { v: 1, steps: { c2: { call: "c2", input: "pytest", output: "FAILED a", ok: false }, c4: { call: "c4", input: "pytest", output: "FAILED b", ok: false } } };
  const v = draw({ task: "x", steps: [step("c1", "run", true), step("c2", "run", false), step("c3", "read", true), step("c4", "run", false)] }, { tab: "steps" });
  tasks.length = 0;
  ran = [];
  v.fetch(cx);
  await Promise.all(tasks);
  expect(ran).toEqual([["--step", { harness: "claude", calls: ["c2", "c4"] }]]);
  Object.assign(stand, { said: [], texts: [] });
  v.render();
  expect(stand.texts.join()).toMatch(/FAILED a[^]*FAILED b/);
  v.toggle("c2", cx);
  Object.assign(stand, { said: [], texts: [] });
  v.render();
  expect(stand.texts.join()).not.toContain("FAILED a");
  v.fetch(cx);
  expect(ran.length).toBe(1); // nothing read twice
});

test("an opened read or edit is code with the file's own line numbers", () => {
  const v = draw({ steps: [step("c1", "read", true), step("c2", "edit", true)] }, { tab: "steps" });
  v.open = new Set(["c1", "c2"]);
  v.stepInfo = { c1: { input: "/r/a.py", output: "x", ok: true, code: { from: 41, text: "def a():\n    return 1" } },
    c2: { input: "/r/a.py", output: "ok", ok: true, diff: [["-", 41, "old"], ["+", 41, "new"]] } };
  Object.assign(stand, { said: [], texts: [] });
  v.render();
  expect(stand.said).toEqual(expect.arrayContaining(["41", "42", "def", "return", "What it changed", "−", "+", "old", "new"]));
  expect(stand.texts.length).toBe(2); // the two inputs; code isn't drawn as text
});

test("a line's colours: words, strings, numbers, comments and calls, and never a letter lost", () => {
  expect(pieces("return go('a # b', 12) # why", "a.py")).toEqual([["return", "keyword"], [" ", null], ["go", "name"], ["(", null], ["'a # b'", "value"], [", ", null], ["12", "value"], [") ", null], ["# why", "comment"]]);
  for (const line of ["", "  a\"open", "x = `t` // y", "日本 = 'x'", "a.b?.c ?? null"]) for (const path of ["a.js", "a.py", "a.md", "Makefile"])
    expect(pieces(line, path).map((p) => p[0]).join("")).toBe(line);
  expect(() => codeRows(colors, "x", [], "a.py")).not.toThrow();
});

const kidsOf = (el) => (el.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((x) => x?.calls);
test("told and said stand beside each other from 640 px and stack below; the name has its own line until there's room for all", () => {
  const at = (w) => {
    const v = draw({ task: "x", result: "y" }, { host: { dock: true, room: () => w, can: () => true, dismiss() {} } });
    const head = kidsOf(v.root)[0], body = kidsOf(kidsOf(kidsOf(v.root)[1])[0])[0];
    return [head.calls[0][0], body.calls[0][0]];
  };
  expect([280, 639, 640, ONE_LINE].map(at)).toEqual([["v_flex", "v_flex"], ["v_flex", "v_flex"], ["v_flex", "h_flex"], ["h_flex", "h_flex"]]);
});

test("the arrows go to the next one and keep the tab, across a script; at the ends they're off", () => {
  const near = [{ detail: { id: "a" }, name: "A" }, { shell: { task: "s" }, name: "S", info: {} }, { detail: { id: "b" }, name: "B" }];
  stand.herdr.props = () => ({ ...near[0], owner: "t1", near, at: 0, tab: "steps" });
  const w = windowDetails(cx);
  w.render(cx);
  expect(stand.clicks["dt-prev"]).toBeUndefined();
  const next = () => { stand.clicks = {}; w.render(cx); stand.clicks["dt-next"]({}, cx); return [w.view.p.name, w.view.tab]; };
  expect([next(), next()]).toEqual([["S", undefined], ["B", "steps"]]);
  stand.clicks = {};
  w.render(cx);
  expect(stand.clicks["dt-next"]).toBeUndefined();
});

test("opened by F, its Steps start at the failed step; opened any other way, at the first", async () => {
  const opened = async (p) => {
    let loop;
    const one = { ...cx, sleep: (ms) => (ms === 16 ? Promise.resolve() : new Promise(() => {})), spawn: (f) => (loop ??= f(one)) };
    answer = { v: 1, detail: { steps: [step("c1", "run", true), step("c2", "read", true), step("c3", "run", false)], read: [], edited: [], running: false } };
    const v = new Detail(one, { detail: { id: "a" }, tab: "steps", ...p }, { dock: true, room: () => 700 });
    await new Promise((r) => setTimeout(r, 5));
    return v.selected();
  };
  expect([await opened({ atFailure: true }), await opened({})]).toEqual(["c3", "c1"]);
});

test("one huge line, as in a minified file, is cut and drawn in a few pieces", () => {
  const el = codeRows(colors, "x", [["+", 1, "f(1);".repeat(100_000)]], "a.js");
  const all = (x) => [x, ...(x?.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((y) => y?.calls).flatMap(all)];
  expect(all(el).length).toBeLessThan(100);
});

test("in a hidden panel nothing is read until it shows", async () => {
  let hidden = true, wake;
  const slow = { ...cx, sleep: (ms) => (ms === 16 ? Promise.resolve() : new Promise((r) => (wake = r))) };
  let loop;
  new Detail({ ...slow, spawn: (f) => (loop ??= f(slow)) }, { detail: { id: "a" } }, { dock: true, hidden: () => hidden, room: () => 700 });
  await Promise.resolve(); await Promise.resolve();
  expect(ran).toEqual([]);
  hidden = false;
  wake();
  await new Promise((r) => setTimeout(r, 5));
  expect(ran.map(([flag]) => flag)).toEqual(["--detail"]);
});
