import { test, expect } from "bun:test";
import "./stand-ins.js";

const { div } = await import("gpui-kit");

// Herdr throws "expected a number, got nil" for a size or style call given no value, and a row that throws draws nothing.
test("a size or style call given no value throws, as Herdr does; one given a value doesn't", () => {
  for (const name of ["flex_shrink", "flex_grow", "w", "h", "gap", "px", "mt", "rounded", "rounded_tl", "text_size", "size", "min_w", "max_h", "border_b", "left", "opacity"]) {
    expect(() => div()[name]()).toThrow(`${name}() expected a number, got nil`);
    expect(() => div()[name](null)).toThrow();
    expect(() => div()[name](1)).not.toThrow();
  }
  expect(() => div().w_full().flex_none().rounded_full().border_color("#000")).not.toThrow();
});
