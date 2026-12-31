import { test, expect } from "bun:test";
import { record, stretches, ticks, pack, KEEP } from "./history.js";

const MIN = 60_000, NOW = new Date(2026, 11, 29, 14, 7).getTime(), at = (m) => NOW - m * MIN;
const one = (status, since) => [{ id: "t1", agent: true, status, since }];

test("a change is noted as it's seen; nothing new is the same object; looking at a finished agent isn't a change", () => {
  let r = record({}, one("working", at(10)), NOW);
  expect(r).toEqual({ t1: [["working", at(10)]] });
  expect(record(r, one("working", at(10)), NOW + MIN)).toBe(r);
  r = record(r, one("blocked", NOW), NOW + 500);
  r = record(r, one("done", NOW + MIN), NOW + MIN);
  expect(r.t1).toEqual([["working", at(10)], ["blocked", NOW], ["idle", NOW + MIN]]);
  expect(record(r, one("idle", NOW + MIN), NOW + 2 * MIN)).toBe(r);
});

test("a change seen late says the time before it isn't known: what happened in between was missed", () => {
  const before = { t1: [["blocked", at(50)]] };
  expect(record(before, one("working", at(20)), NOW).t1).toEqual([["?", at(50)], ["working", at(20)]]);
  expect(record(before, one("blocked", at(5)), NOW).t1).toEqual([["?", at(50)], ["blocked", at(5)]]); // answered, then asked again
});

test("no time from Herdr: from when it was first seen; a time ahead of the clock is now", () => {
  expect(record({}, one("blocked", null), NOW).t1).toEqual([["blocked", NOW]]);
  const r = record({}, one("blocked", null), NOW);
  expect(record(r, one("blocked", null), NOW + 9 * MIN)).toBe(r);
  expect(record({}, one("working", NOW + 9 * MIN), NOW).t1).toEqual([["working", NOW]]);
});

test("a copy that has just started doesn't know what happened before it, unless Herdr says since when", () => {
  const before = { t1: [["blocked", at(50)]] };
  expect(record(before, one("blocked", null), NOW, true).t1).toEqual([["?", at(50)], ["blocked", NOW]]);
  expect(record(before, one("blocked", at(50)), NOW, true)).toBe(before);
});

test("it stays small: old changes, closed agents and very many changes go", () => {
  let r = {};
  for (let i = 0; i < 500; i++) r = record(r, one(i % 2 ? "working" : "blocked", NOW + i * 5000), NOW + i * 5000);
  expect(r.t1.length).toBe(80);
  r = record({ t1: [["blocked", NOW - 3 * KEEP], ["working", NOW - 2 * KEEP], ["blocked", NOW - MIN]], gone: [["working", NOW]] }, one("working", NOW), NOW);
  expect(r).toEqual({ t1: [["working", NOW - 2 * KEEP], ["blocked", NOW - MIN], ["working", NOW]] }); // the one still running when the view starts stays
  expect(record({}, [{ id: "zsh", agent: false, status: "idle" }], NOW)).toEqual({});
});

test("noted changes are drawn as they were; before them only the times it wrote, and never a wait", () => {
  expect(stretches([["working", at(30)], ["blocked", at(12)]], [[at(90), at(80)], [at(50), at(20)]], NOW))
    .toEqual([[at(90), at(79), "work"], [at(50), at(12), "work"], [at(12), NOW, "wait"]]);
  expect(stretches([["?", at(50)], ["working", at(20)], ["idle", at(10)]], [[at(45), at(44)]], NOW)).toEqual([[at(45), at(43), "work"], [at(20), at(10), "work"]]);
  expect(stretches([["idle", at(50)]], [[at(40), at(30)]], NOW)).toEqual([]); // Herdr said it was idle then
  expect(stretches(undefined, undefined, NOW)).toEqual([]);
});

test("the hours along the top never overlap, at any width and any range", () => {
  for (const hours of [1, 3, 12]) for (let width = 100; width <= 1600; width += 7) {
    const xs = [...ticks(hours, NOW, width).map(([, x]) => x * width), width];
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(51.9);
  }
  expect(ticks(1, NOW, 400).map(([t]) => new Date(t).getMinutes())).toEqual([20, 30, 40, 50]); // 13:10 would stick out at the left, 14:00 is under "now"
  expect(ticks(12, NOW, 900).every(([t]) => new Date(t).getHours() % 2 === 0)).toBe(true);
});

test("jobs in one row take the first free line, four at most", () => {
  const job = (from, to) => ({ from, to });
  expect(pack([job(0, 5), job(1, 9), job(5, 8), job(2, 3)]).map(([j, l]) => [j.from, l])).toEqual([[0, 0], [1, 1], [2, 2], [5, 0]]);
  expect(Math.max(...pack(Array.from({ length: 60 }, () => job(0, 9))).map(([, l]) => l))).toBe(3);
});

test("with more agents than are kept, a look that finds nothing new changes nothing", () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ id: `t${i}`, agent: true, status: "working", since: 1000 })), once = record({}, many, 5000);
  expect(Object.keys(once).length).toBe(40);
  expect(record(once, many, 6000)).toBe(once);
});
