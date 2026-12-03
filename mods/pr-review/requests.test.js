// What a PR left open for 10 minutes asks the forge, with stand-in answers (tabs-setup.js), never a real account. These
// are counts of gh calls, not GitHub's own rate-limit numbers. Before PR 4 (beb55f5) it was BEFORE calls; checks and
// conflicts may add at most one every 30 s.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, begin, end } from "./changes-setup.js";
import { go, press, later, forge, isPr } from "./tabs-setup.js";

const BEFORE = 140, TEN_MINUTES = 600000, MORE_EACH = 30000;

beforeEach(begin);
afterEach(end);

test("a PR open for 10 minutes asks the forge at most one more time every 30 s than before checks were shown", async () => {
  await go();
  await press("rail-1");
  const n = w.runs.length;
  await later(TEN_MINUTES);
  const asked = forge(n), kinds = {};
  for (const line of asked) { const kind = line.split(" ").slice(0, 2).join(" "); kinds[kind] = (kinds[kind] ?? 0) + 1; }
  console.log(`forge calls in 10 minutes: ${asked.length}`, kinds, `local Git: ${w.runs.slice(n).filter((r) => isPr(r.args)).length}`);
  expect(asked.length).toBeLessThanOrEqual(BEFORE + TEN_MINUTES / MORE_EACH);
});
