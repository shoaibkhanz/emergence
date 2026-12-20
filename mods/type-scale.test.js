// The sizes in RECIPE's type scale ("Type is Geist"): the only half size is 11.5, for labels and section headers. A 12.5
// or 12.8 beside a 12 and a 13 looks like a mistake, and was one. Not the name in the window's corner, drawn as a logo.
import { test, expect } from "bun:test";
import { readdirSync, readFileSync } from "fs";

const mods = new URL(".", import.meta.url).pathname, LOGO = "emergence-brand/main.js";

test("text is drawn in the type scale's sizes: no half size but 11.5", () => {
  const files = readdirSync(mods).flatMap((m) => { try { return readdirSync(mods + m).map((f) => `${m}/${f}`); } catch { return []; } })
    .filter((f) => f.endsWith(".js") && !f.endsWith(".test.js") && f !== LOGO);
  const odd = files.flatMap((f) => readFileSync(mods + f, "utf8").split("\n").flatMap((line, i) =>
    [...line.matchAll(/\.text_size\((\d+\.\d+)/g)].filter(([, size]) => size !== "11.5").map(([, size]) => `${f}:${i + 1} ${size}`)));
  expect(odd).toEqual([]);
});
