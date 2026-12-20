// Every card metric-info.js writes has its ⓘ somewhere in the panel, and every ⓘ its card.
import { test, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import "../stand-ins.js";
const { INFO } = await import("./metric-info.js");

test("each info card is placed once", () => {
  const dir = new URL("./", import.meta.url).pathname;
  const placed = readdirSync(dir).filter((f) => f.endsWith(".js") && !f.includes(".test.")).flatMap((f) => [...readFileSync(dir + f, "utf8").matchAll(/this\.about\(t, "(\w+)"/g)].map((m) => m[1]));
  expect(placed.sort()).toEqual(Object.keys(INFO).sort());
});
