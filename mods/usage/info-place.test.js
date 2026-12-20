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

test("a smooth run is never called a success, a clean run or the best: it says nothing about the work", () => {
  const dir = new URL("./", import.meta.url).pathname;
  const said = readdirSync(dir).filter((f) => f.endsWith(".js") && !f.includes(".test.")).flatMap((f) => readFileSync(dir + f, "utf8").split("\n")
    .filter((l) => /["`][^"`]*(success|clean run|best for you|\bwinner\b|runs clean)[^"`]*["`]/i.test(l.replace(/\/\/ .*/, ""))).map((l) => `${f}: ${l.trim().slice(0, 80)}`));
  expect(said).toEqual([]);
});
