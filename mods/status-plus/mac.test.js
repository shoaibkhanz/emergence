// The Mac's figures as the bar and the System window both read them.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
import { DF } from "./fixtures.js";
const { readDisk, onTheClock, EVERY_MS } = await import("./mac.js");

const FREE = 14447236; // DF's, in KB
const disk = (more) => { stand.herdr = { home: () => "/h", exec: async (cmd) => (cmd === "df" ? { code: 0, stdout: DF } : more) }; return readDisk(); };

test("disk: what Finder calls available, and df's free when macOS can't say or says less", async () => {
  expect((await disk({ code: 0, stdout: `${(FREE + 2_700_000) * 1024}\n` })).free).toBe(FREE + 2_700_000);
  for (const none of [{ code: 0, stdout: "0\n" }, { code: 0, stdout: "undefined\n" }, { code: 1, stdout: "" }]) expect((await disk(none)).free).toBe(FREE);
});

test("the bar and the window measure at the same moments, whenever each was opened", () => {
  const clock = Date.now, at = [];
  try {
    for (const opened of [1_000_000_001_200, 1_000_000_003_900]) {
      let now = opened, next;
      Date.now = () => now;
      const cx = { timer: { after: (ms, fn) => { next = [now + ms, fn]; } } };
      onTheClock(cx, () => at.push(now));
      for (let i = 0; i < 3; i++) { const [due, fn] = next; now = due; fn(cx); }
    }
  } finally { Date.now = clock; }
  expect(new Set(at).size).toBe(3);
  expect(at.every((x) => x % EVERY_MS === 0)).toBe(true);
});
