// The Date filter's times (log-lib.js sinceOf) in time zones off GMT, each in a Bun of its own with TZ set: a sign
// flipped, or an offset's half hour lost, shows only there.
import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIB = join(import.meta.dir, "log-lib.js");
const NOW = Date.parse("2026-12-01T12:00:00Z");

function inZone(tz) {
  const script = `const { sinceOf } = await import(${JSON.stringify(LIB)}); console.log(JSON.stringify([sinceOf(0, ${NOW}), sinceOf(7, ${NOW})]));`;
  const r = spawnSync(process.execPath, ["-e", script], { cwd: tmpdir(), env: { PATH: process.env.PATH, TZ: tz }, encoding: "utf8", timeout: 30000 });
  if (r.status !== 0) throw new Error(`${tz}: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

test.each([
  ["America/St_Johns", ["2026-12-01T00:00:00-03:30", "2026-11-24T08:30:00-03:30"]],
  ["Asia/Kolkata", ["2026-12-01T00:00:00+05:30", "2026-11-24T17:30:00+05:30"]],
  ["UTC", ["2026-12-01T00:00:00+00:00", "2026-11-24T12:00:00+00:00"]],
])("sinceOf in %s: local midnight for Today, and 7 days before now, with the zone's own offset", (tz, want) => {
  const got = inZone(tz);
  expect(got).toEqual(want);
  expect(got.map(Date.parse)).toEqual([Date.parse(want[0]), NOW - 7 * 86400000]);
});
