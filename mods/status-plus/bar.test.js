// The status bar drawn with stand-ins for Herdr's modules (mods/stand-ins.js): the context segment's name, meter and
// text reach the draw, with the System stats switched off.
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { Bar } = await import("./bar.js");

test("the context segment draws the agent's name, its meter, used / point and the window", () => {
  stand.herdr = { theme: () => colors, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }) };
  const cx = { timer: { every() {}, after() {} }, notify() {} }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  stand.said = [];
  bar.render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["Claude", "182k / ~367k", "of 1M"]));
});

test("the meter's dots: lit in the level's ink, empty ones dimmed, those past the compaction line in the border colour", () => {
  const t = { ...Object.fromEntries(["chrome", "hover", "dim", "foreground", "working", "blocked"].map((k) => [k, "#808080"])),
    muted: "#lit", input: "#input", border: "#border" };
  stand.herdr = { theme: () => t, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }) };
  const cx = { timer: { every() {}, after() {} }, notify() {} }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  const all = (el) => [el, ...(el.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).flatMap(all)];
  const look = (el) => [el.calls.find(([k]) => k === "bg")[1], el.calls.find(([k]) => k === "opacity")?.[1] ?? 1];
  const dots = all(bar.render(cx)).filter((el) => el.calls?.some(([k, v]) => k === "size" && v === 3)).map(look);
  // 182k of a 367k point in 1M: the line before column 6, so dots 0–5 lit, 6–11 empty before it, 12–31 past it
  expect(dots).toEqual([...Array(6).fill(["#lit", 1]), ...Array(6).fill(["#input", 0.6]), ...Array(20).fill(["#border", 1])]);
});
