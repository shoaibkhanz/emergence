import { test, expect } from "bun:test";
import { EVERY_MS, keepOutcomes } from "./outcomes.js";

// outcomes.py, run by hand: each run waits in `runs` until the test ends it.
function setup() {
  const runs = [], clock = { t: 1e12 };
  const work = keepOutcomes(() => new Promise((ok, fail) => runs.push({ ok, fail })), () => clock.t);
  return { runs, clock, work };
}

test("a run's pieces are kept, with no error", async () => {
  const { runs, work } = setup(), asked = work.ask(true);
  expect([work.pieces, work.error]).toEqual([null, null]); // still reading
  runs[0].ok([{ id: "a" }]);
  await asked;
  expect([work.pieces, work.error]).toEqual([[{ id: "a" }], null]);
});

test("a failed run says why until one succeeds: the minute timer asking again doesn't wipe it", async () => {
  const { runs, clock, work } = setup(), asked = work.ask(false);
  runs[0].fail(new Error("git went away"));
  await asked;
  expect(work.error).toContain("git went away");
  clock.t += 60000;
  await work.ask(true);
  expect(runs.length).toBe(1); // not asked again yet
  expect(work.error).toContain("git went away");
  const again = work.ask(false); // ↻
  runs[1].ok([]);
  await again;
  expect([work.pieces, work.error]).toEqual([[], null]);
});

test("a copy opened during a run waits for that run", async () => {
  const { runs, work } = setup();
  let told = false;
  work.ask(true);
  const second = work.ask(true).then(() => { told = true; });
  expect(runs.length).toBe(1);
  await Promise.resolve();
  expect(told).toBe(false);
  runs[0].ok([]);
  await second;
  expect(told).toBe(true);
});

test("on the timer it runs again only once the wait is over, counted from the end of the last run", async () => {
  const { runs, clock, work } = setup(), asked = work.ask(true);
  clock.t += 3 * 60000; // a long first run
  runs[0].ok([]);
  await asked;
  clock.t += EVERY_MS;
  await work.ask(true);
  expect(runs.length).toBe(1);
  clock.t += 1;
  work.ask(true);
  expect(runs.length).toBe(2);
});

test("a later failure keeps the last good answer", async () => {
  const { runs, work } = setup(), first = work.ask(false);
  runs[0].ok([{ id: "a" }]);
  await first;
  const second = work.ask(false);
  runs[1].fail(new Error("no"));
  await second;
  expect(work.pieces).toEqual([{ id: "a" }]);
});
