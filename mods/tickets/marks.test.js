// The stages' colours: each its own, and readable on the card and the page, on dark and light.
import { expect, test } from "bun:test";
import "../stand-ins.js";
const { stageInk } = await import("./marks.js");
const { SEVEN } = await import("./board.js");

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test("each stage has its own colour, at 4.5:1 or more", () => {
  for (const [t, under] of [[{ background: "#000000", accent: "#ffb066", done: "#86c99a" }, ["#000000", "#1c1c1c"]], [{ background: "#ffffff", accent: "#9a5b00", done: "#1f7a3d" }, ["#ffffff", "#f2f2f2"]]]) {
    const inks = SEVEN.map(([stage]) => stageInk(t, stage)); expect(new Set(inks).size).toBe(7);
    for (const ink of inks) for (const bg of under) expect([ink, contrast(ink, bg) >= 4.5]).toEqual([ink, true]);
  }
});
