import { test, expect } from "bun:test";
import { readFileSync, readdirSync, existsSync } from "node:fs";

// Every info card is written to one shape, so none grows into a wall of text or leaves its sum out.
const root = new URL("../mods/", import.meta.url).pathname;
const mods = readdirSync(root).filter((m) => existsSync(`${root}${m}/metric-info.js`));
const cards = (await Promise.all(mods.map(async (m) => (await import(`${root}${m}/metric-info.samples.js`)).SAMPLES.map((card) => [m, card.title, card])))).flat();

test("each mod with info cards draws them with the shared dot and has its icon", () => {
  expect(mods.length).toBeGreaterThan(0);
  for (const m of mods) {
    expect(existsSync(`${root}${m}/info-dot.js`) && existsSync(`${root}${m}/info.svg`)).toBe(true);
    expect(readFileSync(`${root}${m}/info.svg`, "utf8")).toBe(readFileSync(`${root}${mods[0]}/info.svg`, "utf8"));
  }
});

test.each(cards)("%s, %s: a title, what it means, a formula, and short notes", (_m, _t, card) => {
  expect(card.title.length).toBeLessThanOrEqual(32);
  expect(card.means.length).toBeLessThanOrEqual(200);
  const lines = [card.formula].flat();
  expect(lines.length).toBeGreaterThan(0);
  for (const l of [...lines, ...[card.now ?? []].flat()]) expect([l, l.length <= 110]).toEqual([l, true]);
  expect(card.notes.length).toBeLessThanOrEqual(3);
  for (const n of card.notes) expect([n, n.length <= 230]).toEqual([n, true]);
  expect(JSON.stringify(card)).not.toMatch(/undefined|NaN|null GB|—/);
});
