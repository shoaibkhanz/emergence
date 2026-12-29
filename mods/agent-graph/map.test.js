// The Map drawn with stand-ins: small cards for what an agent started, the same rows, words and clicks as Trails, cards
// that never overlap, an agent's name that stays in view, and how quick it is.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
import { openPanel, drawn, agent, sub, done, shell } from "./panel-setup.js";

const many = (f, n, more) => Array.from({ length: n }, (_, i) => f(i + 1, more?.(i)));
const MAP = { store: { pick: "map" } };
const kids = (n) => ({ subagents: [...many(sub, Math.ceil(n / 2)), ...many((i) => done(i + 100, { failed: i === 1 ? 1 : 0 }), Math.floor(n / 2))], shells: many(shell, n ? 4 : 0) });

test("no two cards overlap, with 0, 1, 5, 12 and 60 sub-agents, folded and open", async () => {
  const list = [0, 1, 5, 12, 60, 0].map((n, i) => agent(`t${i}`, { cwd: i % 2 ? "/r" : "/q", ...kids(n) }));
  const p = await openPanel(list, { ...MAP, width: 1300 });
  for (const open of [false, true]) {
    if (open) p.view.setFold(p.view.allFolds, false);
    p.draw();
    const at = p.view.onMap.nodes;
    expect(at.length).toBeGreaterThan(open ? 80 : 20);
    for (const a of at) for (const b of at) if (a.id < b.id) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  }
});

test("it says and does what Trails does: the same rows, words and clicks", async () => {
  const list = [agent("t1", { ...kids(12), title: "Checkout" })], ctx = { t1: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  const seen = [];
  for (const pick of ["map", "trails"]) {
    const p = await openPanel(list, { store: { pick }, width: 1600, height: 900 });
    p.view.ctx = ctx; p.draw();
    for (const words of ["Checkout", "Working 20m", "50%", "≈ $1.00", "Ticket 6", "3 more running", "6 finished", "1 failed step", "bun run dev:4", "3 more scripts"]) expect([pick, stand.said.includes(words) && words]).toEqual([pick, words]);
    seen.push((p.view.onMap ? p.view.onMap.nodes.filter((n) => n.kind === "agent" || n.kind === "kid").map((n) => n.data.id) : p.view.placed.rows.map((r) => r.id)).sort());
    const id = (k) => (pick === "map" ? `a:${k}` : `tr-${k}`);
    p.click(id("t1#s6"));
    expect(p.view.dock.id).toBe("t1#s6");
    p.click(id("t1#s6"));
    expect(p.view.dock).toBe(null);
    p.click(id("t1#~running"));
    expect(p.view.folds["t1#~running"]).toBe(false);
    p.click(id("t1"));
    expect(p.ran).toEqual([["agent.focus", { terminal: "t1" }]]);
  }
  expect(seen[0]).toEqual(seen[1]);
});

test("it opens at a size you can read, scrolling when it doesn't fit; an agent's card slides along its list", async () => {
  const p = await openPanel([agent("t1", { subagents: many(sub, 60) })], { ...MAP, width: 640, height: 600 });
  expect(p.view.fitted.z).toBe(0.85);
  p.view.setFold(["t1#~running"], false);
  p.draw();
  const card = () => { const n = p.view.onMap.nodes.find((x) => x.data.id === "t1" && x.kind === "agent"), v = p.view.view ?? p.view.fitted; return n.y * v.z + v.y; };
  for (const y of [0, -400, -900, -1500]) {
    p.view.view = { ...p.view.fitted, y }; p.draw();
    expect(card()).toBeGreaterThan(-1);
    expect(card()).toBeLessThan(600);
  }
});

test("a dragged card stays where it's put, and starts from where it was", async () => {
  const p = await openPanel([agent("t1", { subagents: many(sub, 60) })], { ...MAP, width: 640, height: 600 });
  p.view.setFold(["t1#~running"], false);
  p.view.view = { ...p.view.fitted, y: -900 }; p.draw();
  const node = () => p.view.onMap.nodes.find((n) => n.id === "a:t1"), was = node().y;
  drawn(p.view.root, "a:t1")[0].calls.find(([k]) => k === "on_mouse_down")[2]({ position: { x: 0, y: 0 } }, p.cx);
  drawn(p.view.root, "ag-canvas")[0].calls.find(([k]) => k === "on_mouse_move")[1]({ position: { x: 0, y: 34 } }, p.cx);
  p.draw();
  expect(node().y - was).toBeCloseTo(40, 0);
  p.press("r");
  expect(p.view.offsets.size).toBe(0);
});

test("the arrows bring a card into view; 0 fits again; F is the next failure here too", async () => {
  const p = await openPanel(many((i) => agent(`t${i}`, kids(12)), 6), { ...MAP, width: 640, height: 500 });
  for (let i = 0; i < 30; i++) { p.press("down"); const n = p.view.onMap.nodes.find((x) => x.data.id === p.view.sel); if (n.kind !== "worktree") expect(p.view.nodesShown()).toContain(p.view.sel); }
  expect(p.view.view).not.toBe(null);
  p.press("0");
  expect(p.view.view).toBe(null);
  p.press("f");
  expect([p.view.dock.id, p.view.dock.view.tab]).toEqual([expect.stringMatching(/#s101$/), "steps"]);
});

test("quick with 5 agents and 60 sub-agents each", async () => {
  const list = many((i) => agent(`t${i}`, kids(60)), 5);
  for (const open of [false, true]) {
    const p = await openPanel(list, { ...MAP, width: 1100, height: 900 });
    if (open) p.view.setFold(p.view.allFolds, false);
    for (let i = 0; i < 20; i++) p.draw();
    const from = performance.now();
    for (let i = 0; i < 20; i++) p.draw();
    const ms = (performance.now() - from) / 20;
    if (process.env.TIMES) console.log("map", open, ms.toFixed(2));
    expect(ms).toBeLessThan(30);
  }
});
