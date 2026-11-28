import { test, expect } from "bun:test";
import { glyphs } from "./glyphs.js";

test("glyphs: modifiers as symbols, keys upper-cased", () => {
  expect(glyphs("cmd-shift-a")).toBe("⌘⇧A");
  expect(glyphs("cmd-alt-b")).toBe("⌘⌥B");
  expect(glyphs("ctrl-j")).toBe("⌃J");
  expect(glyphs("cmd-shift-/")).toBe("⌘⇧/");
});
