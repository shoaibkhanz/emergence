// The status bar drawn with stand-ins for Herdr's modules (mods/stand-ins.js): the context segment's name, meter and
// text reach the draw, with the System stats switched off.
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { Bar } = await import("./bar.js");

test("the context segment draws the agent's name, its meter, used / point and the window", () => {
  stand.herdr = { theme: () => colors, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }) };
  const cx = { timer: { every() {}, after() {} }, notify() {} }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer: { harness: "claude", model: "m", name: "Opus 5.5", effort: "high", used: 182000, point: 367000, window: 1000000,
    estimate: true, source: "s" } };
  stand.said = [];
  bar.render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["Opus 5.5 · high", "182k / ~367k", "of 1M"]));
  bar.width = 1000; // below WIDE: the agent's name again
  stand.said = [];
  bar.render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["Claude", "182k / ~367k"]));
  expect(stand.said).not.toContain("Opus 5.5 · high");
});
