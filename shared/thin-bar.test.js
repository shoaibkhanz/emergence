// The thin bar: never past its end, nothing at none, and the least amount still seen.
import { test, expect } from "bun:test";
import { colors } from "../mods/stand-ins.js";
const { thinBar } = await import("./thin-bar.js");

test("a share fills that much of the line, kept to it; only an amount above none has a least width", () => {
  const fill = (share) => { const { calls } = thinBar(colors, share, "#fff").calls.find(([k]) => k === "child")[1]; return ["w", "min_w"].map((k) => calls.find(([c]) => c === k)[1]); };
  expect([0, 0.001, 0.5, 1.4, -1].map(fill)).toEqual([["0%", 0], ["0.1%", 2], ["50%", 2], ["100%", 2], ["0%", 0]]);
});
