// Trails drawn with stand-ins for Herdr's modules: where rows go, what they say, scrolling, keys, and how quick it is.
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
import { openPanel, drawn, agent, sub, done, shell, MIN, HOUR } from "./panel-setup.js";
import { columns, placeRows, stickTo, scrollFor, rowsIn } from "./trails-lib.js";
const { spanOf } = await import("./rows.js");

const many = (f, n, more) => Array.from({ length: n }, (_, i) => f(i + 1, more?.(i)));
const last = (el, name) => el?.calls.filter(([k]) => k === name).at(-1)?.[1];
const box = (el) => ({ left: last(el, "left"), w: last(el, "w"), top: last(el, "top"), h: last(el, "h") });
const inside = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((x) => x?.calls).flatMap((x) => [x, ...inside(x)]);

test("the words and the time axis never share a column, at any width from 280 px", () => {
  for (let W = 280; W <= 2000; W += 1) {
    const c = columns(W);
    if (c.narrow) expect([c.x0 >= 0, c.x1 <= W, c.x1 - c.x0 > 240]).toEqual([true, true, true]);
    else expect([c.x0 > 14 + c.name, c.x1 + c.right < W, c.x1 - c.x0 > 180]).toEqual([true, true, true]);
  }
});

test("rows never overlap, with 0, 1, 5, 12 and 60 sub-agents, wide and narrow", async () => {
  for (const width of [280, 420, 559, 560, 700, 1140, 1600]) for (const n of [0, 1, 5, 12, 60]) {
    const p = await openPanel([agent("t1", { subagents: many(sub, n), shells: many(shell, 4) }), agent("t2")], { width, height: 3000 });
    const rows = p.view.placed.rows;
    for (let i = 1; i < rows.length; i++) expect(rows[i].y).toBeGreaterThanOrEqual(rows[i - 1].y + rows[i - 1].h);
    expect(rows.length).toBe(2 + (n === 0 ? 2 : n === 1 ? 3 : n === 5 ? 4 + 2 : 4 + 2));
    for (const r of rows) {
      const el = drawn(p.view.root, `tr-${r.id}`)[0], at = box(el);
      expect([at.left >= 0, at.left + at.w <= width, at.h]).toEqual([true, true, r.h]);
      for (const x of inside(el).map(box)) if (x.left != null && x.w != null) expect(x.left + x.w).toBeLessThanOrEqual(at.w + 1);
    }
  }
});

test("an agent's row: its name and place, since when, its cost and context, its pull request, and what it's called", async () => {
  const p = await openPanel([agent("t1", { status: "blocked", since: Date.now() - 12 * MIN, title: "Add rate limits", startedAt: Date.now() - 40 * MIN })],
    { branch: "feat/limits", pr: { number: 7, state: "OPEN", isDraft: false, title: "Limits", url: "u" } });
  p.view.ctx = { t1: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  p.draw();
  for (const words of ["Add rate limits", "feat/limits", "Needs you 12m", "≈ $1.00", "18%", "5 calls"]) expect(stand.said).toContain(words);
  expect(stand.said.some((s) => s.startsWith("#7"))).toBe(true);
  p.click("tr-t1");
  expect(p.ran).toContainEqual(["agent.focus", { terminal: "t1" }]);
});

test("a repo is named once, over its agents in every worktree; a click there lists its worktrees", async () => {
  for (const width of [320, 700, 1200]) {
    const p = await openPanel([agent("t1", { cwd: "/r/app" }), agent("t2", { cwd: "/r/app-tax", branch: "tax", status: "done" })], { width });
    const id = "rp-|/r/app/.git", head = box(drawn(p.view.root, id)[0]), rows = ["tr-t1", "tr-t2"].map((x) => box(drawn(p.view.root, x)[0]));
    expect([stand.said.filter((s) => s === "app").length, stand.said.includes("main"), stand.said.includes("tax")]).toEqual([1, true, true]);
    expect(head.top + head.h).toBeLessThanOrEqual(Math.min(...rows.map((r) => r.top)));
    p.click(id);
    expect(p.overlays.at(-1)).toMatchObject({ mod: "worktree", props: { folder: "/r/app-tax" } }); // the finished one leads, as on the Map
  }
});

test("scrolling up to a repo's first agent brings its name along", () => {
  const r = { id: "r" }, P = placeRows([{ a: { id: "a" }, r: { id: "q" }, rows: [] }, { a: { id: "b" }, r, rows: [] }, { a: { id: "c" }, r, rows: [] }], { narrow: false });
  expect(P.lanes.map((l) => l.lead > 0)).toEqual([true, true, false]);
  expect(scrollFor(P, "b", 9999, 60)).toBe(P.lanes[1].y - P.lanes[1].lead);
});

test("an agent whose context wasn't read has no meter, and a meter has no hover of its own", async () => {
  const p = await openPanel([agent("t1"), agent("t2")]);
  p.view.ctx = { t1: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  p.draw();
  expect(stand.said.filter((s) => s.endsWith("%"))).toEqual(["18%"]);
  expect(stand.tips.filter((t) => /compacts/.test(t))).toEqual([]);
});

test("a script's row: its command, when it last wrote, a sign that breathes only while it writes; a click opens it", async () => {
  const p = await openPanel([agent("t1", { subagents: [], shells: [shell(1), shell(2, { outputAt: null })] })]);
  for (const words of ["bun run dev:1", "wrote 1m ago", "bun run dev:2", "no output", ">_"]) expect(stand.said).toContain(words);
  const breathes = (id) => inside(drawn(p.view.root, `tr-t1#~shells#${id}`)[0]).some((x) => x.calls.some(([k]) => k === "loop"));
  expect([breathes("b1"), breathes("b2")]).toEqual([true, false]);
  expect(stand.tips.some((x) => /Started by this agent\nopen 1m, output 1m ago/.test(x))).toBe(true); // how long it's been open, and past its limit, on hover
  p.click("tr-t1#~shells#b1");
  expect(p.view.dock.id).toBe("t1#~shells#b1");
});

test("the scripts' group breathes while any in it writes", async () => {
  for (const [at, breathes] of [[Date.now() - MIN, true], [null, false]]) {
    const p = await openPanel([agent("t1", { shells: many((i) => shell(i, { outputAt: i === 1 ? at : null }), 4) })]);
    expect(inside(drawn(p.view.root, "tr-t1#~shells")[0]).some((x) => x.calls.some(([k]) => k === "loop"))).toBe(breathes);
  }
});

test("a wait is dotted, work is solid, and only what was seen: the transcript's stretches before that", async () => {
  const now = Date.now(), shared = { "agent-graph.trail": { t1: [["working", now - 30 * MIN], ["blocked", now - 12 * MIN]] } };
  const p = await openPanel([agent("t1", { status: "blocked", since: now - 12 * MIN, active: [[now - 50 * MIN, now - 45 * MIN]] })], { shared });
  const row = drawn(p.view.root, "tr-t1")[0], painted = (kind) => inside(row).filter((x) => x.calls[0][0] === "paint_path" && x.calls[0][1][kind]);
  expect([painted("stroke").length, painted("fill").length]).toEqual([1, 2]);
});

test("a light surges along the line of an agent that works, and nothing moves on one that waits", async () => {
  const now = Date.now();
  for (const [status, surges] of [["working", true], ["blocked", false]]) {
    const p = await openPanel([agent("t1", { status, since: now - 12 * MIN })], { shared: { "agent-graph.trail": { t1: [[status, now - 12 * MIN]] } }, width: 1200 });
    expect(inside(drawn(p.view.root, "tr-t1")[0]).some((x) => x.calls.some(([k, prop]) => k === "loop" && prop === "width"))).toBe(surges);
  }
});

test("its changes of state are noted while the panel is hidden, and nothing is written when nothing changed", async () => {
  const list = [agent("t1", { status: "working", since: Date.now() - MIN })], p = await openPanel(list);
  p.view.note();
  const first = p.shared["agent-graph.trail"];
  expect(first.t1.at(-1)[0]).toBe("working");
  p.view.note();
  expect(p.shared["agent-graph.trail"]).toBe(first);
  p.view.shown = () => false;
  Object.assign(list[0], { status: "blocked", since: Date.now() });
  p.cx.every(500);
  expect(p.shared["agent-graph.trail"].t1.map(([s]) => s)).toEqual(["working", "blocked"]);
});

test("a fold says the failures in it; one failed sub-agent says how many of its own", async () => {
  await openPanel([agent("t1", { subagents: [sub(1, { failed: 2 }), ...many(done, 5, () => ({ failed: 1 }))] })]);
  expect(stand.said).toEqual(expect.arrayContaining(["2 failed steps", "5 finished", "5 failed steps"]));
});

test("scrolling: a row's agent stays at the top, the next pushes it off, and a wanted row comes clear of it", () => {
  const lanes = [{ a: { id: "a" }, rows: many((i) => ({ d: { id: `a${i}` }, depth: 0 }), 30) }, { a: { id: "b" }, rows: [] }], P = placeRows(lanes, { narrow: false }), [a, b] = P.lanes;
  expect(stickTo(a, 0)).toBe(0);
  expect(stickTo(a, 300)).toBe(0);
  expect(stickTo(a, a.end - 20)).toBe(20 - a.h);
  expect(stickTo(b, 300)).toBe(b.y - 300);
  expect(scrollFor(P, null, 99999, 400)).toBe(P.height - 400);
  expect(scrollFor(P, null, -50, 400)).toBe(0);
  for (const { id } of P.rows) for (const from of [0, 300, 9999]) expect(rowsIn(P, scrollFor(P, id, from, 400), 400)).toContain(id);
  expect(scrollFor(P, "a1", 10, 400)).toBe(0 + 10 - 10); // under its agent's name
});

test("the wheel moves only what's drawn; the thumb drags", async () => {
  const p = await openPanel([agent("t1", { subagents: many(sub, 60) })], { height: 400, store: { folds: "{}" } });
  p.view.setFold(["t1#~running"], false);
  p.draw();
  const body = () => drawn(p.view.root, "ag-trails")[0], wheel = (y) => { body().calls.find(([k]) => k === "on_scroll_wheel")[1]({ delta: { x: 0, y } }, p.cx); p.draw(); };
  expect(drawn(p.view.root, "tr-t1#s60").length + drawn(p.view.root, "tr-t1#s1").length).toBe(1); // the longest running is on screen, the newest isn't
  wheel(-99999);
  expect(drawn(p.view.root, "tr-t1#s1").length).toBe(1);
  const under = box(drawn(p.view.root, "tr-t1")[0]);
  expect(under.top).toBe(0); // its agent's name is still there, and no row hides under it to be pressed or hovered
  for (const r of p.view.placed.rows) for (const el of r.d ? drawn(p.view.root, `tr-${r.id}`) : []) expect(box(el).top + r.h).toBeGreaterThan(under.h);
  wheel(99999);
  expect(p.view.scrollY).toBe(0);
  drawn(p.view.root, "ag-thumb")[0].calls.find(([k]) => k === "on_mouse_down")[2]({ position: { x: 0, y: 40 } }, p.cx);
  body().calls.find(([k]) => k === "on_mouse_move")[1]({ position: { x: 0, y: 340 } }, p.cx);
  expect(p.view.scrollY).toBeGreaterThan(800);
  body().calls.find(([k]) => k === "on_mouse_up")[2]({}, p.cx);
  expect(p.view.thumb).toBe(null);
});

test("keys: ↑↓ keep the row in view, ← in an open group folds it, F opens the next failure's steps, A and Esc as before", async () => {
  const list = [agent("t1", { subagents: [...many(sub, 8), ...many(done, 3, (i) => ({ failed: i === 2 ? 1 : 0 }))].map((s, i) => ({ ...s, id: `s${i}` })) })];
  const p = await openPanel(list, { height: 420 });
  p.view.setFold(["t1#~running"], false);
  p.view.sel = "t1#~running";
  p.draw();
  p.press("down"); p.press("down");
  expect(rowsIn(p.view.placed, p.view.scrollY, p.view.area.height - 34)).toContain(p.view.sel);
  p.press("left");
  expect([p.view.sel, p.view.folds["t1#~running"]]).toEqual(["t1#~running", true]);
  p.press("f");
  expect([p.view.dock.id, p.view.dock.view.tab, p.view.folds["t1#~earlier"]]).toEqual(["t1#s10", "steps", false]);
  p.press("escape");
  expect(p.view.dock).toBe(null);
  const was = p.view.activeOnly;
  p.press("a");
  expect(p.view.activeOnly).toBe(!was);
  p.press("escape");
  expect(p.ran).toEqual([["tabs-plus.back"]]);
});

test("the hours: kept, and a bar outside them isn't drawn", async () => {
  const p = await openPanel([agent("t1", { subagents: [done(100)] })], { width: 1200 }), bars = () => inside(drawn(p.view.root, "tr-t1#s100")[0]).filter((x) => x.calls[0][0] === "paint_path" || last(x, "size") === 2.5).length;
  expect(bars()).toBe(0);
  p.click("ag-range-3");
  expect([bars(), p.store.range]).toEqual([1, "3"]);
  expect((await openPanel([agent("t1")], { store: p.store })).view.range).toBe(3);
  expect((await openPanel([agent("t1")], { store: { range: "7" } })).view.range).toBe(1);
});

test("a worktree minimised in the Map still has its agents in Trails, and stays minimised there", async () => {
  const p = await openPanel([agent("t1", { subagents: [sub(1)] })]), id = "|/r";
  p.view.setFold([id], true);
  p.draw();
  expect(p.view.placed.rows.map((r) => r.id)).toEqual(["t1", "t1#s1"]);
  p.view.open(p.view.kin.get("t1")[0], p.cx);
  expect(p.view.folds[id]).toBe(true);
});

test("switching to the Map and back keeps your place: the open row, else the selected one you can see, else the first you can", async () => {
  const p = await openPanel(many((i) => agent(`t${i}`, { subagents: many(sub, 6) }), 12), { height: 500, width: 900 });
  p.view.scrollY = 1200; p.view.sel = "t1"; p.draw();
  const first = p.view.rowsShown()[0];
  p.click("ag-map");
  expect(p.view.nodesShown()).toContain(first);
  p.click("ag-trails-pick");
  expect(p.view.scrollY).toBeGreaterThan(200);
  p.view.open(p.view.kin.get("t12")[0], p.cx); p.draw();
  p.click("ag-map");
  expect(p.view.nodesShown()).toContain(p.view.dock.id);
});

test("quick with 5 agents and 60 sub-agents each, folded and opened (Herdr's engine takes 11 to 20 times as long)", async () => {
  const list = many((i) => agent(`t${i}`, { subagents: [...many(sub, 30), ...many((k) => done(k + 100), 30)], shells: many(shell, 5) }), 5);
  for (const folds of [{}, Object.fromEntries(list.flatMap((a) => [[`${a.address}#~running`, false], [`${a.address}#~earlier`, false]]))]) {
    const p = await openPanel(list, { width: 1100, height: 900 });
    p.view.setFold(Object.keys(folds), false);
    for (let i = 0; i < 20; i++) p.draw();
    const from = performance.now();
    for (let i = 0; i < 20; i++) p.draw();
    const ms = (performance.now() - from) / 20;
    if (process.env.TIMES) console.log("trails", Object.keys(folds).length, ms.toFixed(2));
    expect(ms).toBeLessThan(30);
  }
});

test("an agent another agent started: its harness, since when, its context, and whether you're on it", async () => {
  const kid = agent("t2", { parent: "t1", status: "blocked", since: Date.now() - 3 * MIN, title: "Fix the tax" });
  for (const width of [420, 800]) {
    const p = await openPanel([agent("t1"), kid], { width });
    const read = { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" };
    p.view.ctx = { t1: read, t2: read };
    stand.herdr.focused = () => ({ terminal: "t2" });
    stand.herdr.theme = () => Object.assign(Object.create(colors), { accent: "#abcdef" });
    p.draw();
    const row = drawn(p.view.root, "tr-t2")[0], says = [row, ...inside(row)].flatMap((x) => x.calls.filter(([k, a]) => k === "child" && typeof a === "string").map(([, a]) => a));
    for (const words of ["Fix the tax", "Needs you 3m", "18%"]) expect(says).toContain(words);
    expect(last(row, "border_color")).toBe("#abcdef8c");
    expect(last(drawn(p.view.root, "tr-t1")[0], "border_color")).not.toContain("#abcdef");
    expect(inside(row).some((x) => x.calls.some(([k]) => k === "dash_array") || x.calls[0][0] === "paint_path")).toBe(true); // its wait is on its line
  }
});
