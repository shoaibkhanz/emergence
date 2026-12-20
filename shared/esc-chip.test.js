// Every clickable "Esc" chip stops its mouse down. A window (openOverlay kind "window") is dragged by any press its mod
// doesn't stop (herdr.d.ts OverlaySpec.kind), so without it the press drags the window and the click never lands: the
// chip only worked in dialogs, and in windows you had to press the Esc key.
import { test, expect } from "bun:test";
import { readdirSync, readFileSync } from "fs";

const root = new URL("..", import.meta.url).pathname;
const files = ["shared", ...readdirSync(`${root}mods`).map((m) => `mods/${m}`)]
  .flatMap((d) => { try { return readdirSync(`${root}${d}`).map((f) => `${d}/${f}`); } catch { return []; } })
  .filter((f) => f.endsWith(".js") && !f.endsWith(".test.js"));

test("each clickable Esc chip stops its mouse down, so a window doesn't drag instead", () => {
  const lost = [];
  for (const f of files) {
    const src = readFileSync(`${root}${f}`, "utf8");
    for (let at = src.indexOf('.child("Esc")'); at >= 0; at = src.indexOf('.child("Esc")', at + 1)) {
      const start = Math.max(src.lastIndexOf("div(", at), src.lastIndexOf("div2(", at)), chip = src.slice(start, at);
      if (chip.includes("on_click") && !chip.includes("stop_propagation")) lost.push(`${f}:${src.slice(0, at).split("\n").length}`);
    }
  }
  expect(lost).toEqual([]);
});

test("no Esc chip only looks like one: each closes its window on a click", () => {
  const dead = [];
  for (const f of files) {
    const src = readFileSync(`${root}${f}`, "utf8");
    for (let at = src.indexOf('.child("Esc")'); at >= 0; at = src.indexOf('.child("Esc")', at + 1)) {
      const start = Math.max(src.lastIndexOf("div(", at), src.lastIndexOf("div2(", at));
      if (!src.slice(start, at).includes("on_click")) dead.push(`${f}:${src.slice(0, at).split("\n").length}`);
    }
  }
  expect(dead).toEqual([]);
});

// RECIPE "Dialogs": a window's title is 15/600. Not a name inside one: a drawing's in the pane, a number in a card.
const TITLES = { "mods/status-plus/context-popup.js": "Context", "mods/excalidraw/library-view.js": "Drawings", "mods/side/main.js": "Side sessions",
  "mods/worktree-sweep/main.js": "Delete worktrees", "mods/emergence-settings/main.js": "Emergence settings", "mods/emergence-keys/main.js": "Emergence keys" };
test.each(Object.entries(TITLES))("%s: its title, %s, is 15/600", (file, title) => {
  const src = readFileSync(`${root}${file}`, "utf8"), at = src.indexOf(`.child("${title}")`), style = src.slice(src.lastIndexOf("div()", at), at);
  expect(at).toBeGreaterThan(0);
  expect([style.includes(".text_size(15)"), /\.font_semibold\(\)|\.font_weight\(600\)/.test(style)]).toEqual([true, true]);
});
