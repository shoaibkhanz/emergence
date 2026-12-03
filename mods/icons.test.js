// Our icons are one set: Lucide's 24-unit grid, drawn with the same line. Herdr's own (mods/workspace-chrome) aren't here,
// and Excalidraw's tools (mods/excalidraw/icons) are the whiteboard's own set.
import { test, expect } from "bun:test";

const STYLE = { widths: ["1.5"], grid: ["0 0 24 24"] };
const WINDOW_BUTTON = { widths: ["1"], grid: ["0 0 16 16"] }; // thin, on a 16-unit grid, like the system's window buttons
const OTHERS = {
  "tabs-plus/win-close.svg": WINDOW_BUTTON,
  "tabs-plus/win-max.svg": WINDOW_BUTTON,
  "tabs-plus/win-min.svg": WINDOW_BUTTON,
  "tabs-plus/win-restore.svg": WINDOW_BUTTON,
  "pr-review/spinner.svg": { ...STYLE, widths: ["3.2"] }, // a thick ring that turns, not a line drawing
};

test("every icon of ours with a line is drawn at 1.5 on a 24-unit grid, but for the ones named here", async () => {
  const drawn = {}, asked = {};
  for await (const f of new Bun.Glob("*/*.svg").scan(import.meta.dir)) {
    if (f.startsWith("excalidraw/")) continue;
    const svg = await Bun.file(`${import.meta.dir}/${f}`).text();
    if (!svg.includes("stroke")) continue; // filled, like inbox/omp.svg
    const found = (re) => [...new Set([...svg.matchAll(re)].map((m) => m[1]))];
    drawn[f] = { widths: found(/stroke-width\s*[=:]\s*["']?([^"';\s>]+)/g), grid: found(/viewBox=["']([^"']+)["']/g) };
    asked[f] = OTHERS[f] ?? STYLE;
  }
  expect(drawn).toEqual(asked);
  expect(Object.keys(drawn)).toEqual(expect.arrayContaining(Object.keys(OTHERS))); // each is still there, and still drawn its own way
});
