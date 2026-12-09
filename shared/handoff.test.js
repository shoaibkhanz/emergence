import { test, expect } from "bun:test";
import { previewName, previewOf, stalePreviews } from "./handoff.js";

// .previews/<base>-<size>-<mtime>-<bg>.png: the drawings window's real preview of one version, in one theme.
const NAMES = ["untitled-30-40-000000.png", "untitled-2-30-40-000000.png", "untitled-2-50-60-ffffff.png", "untitled-30-40.svg", "untitled-x-y-0.png"];

test("previewName: the drawing's base, its sum's two numbers and the background", () => {
  expect(previewName("pay", "1:2", "#121212")).toBe("pay-1-2-121212.png");
});

test("stalePreviews: this drawing's other pictures only, never untitled-2's when untitled's is made", () => {
  expect(stalePreviews(NAMES, "untitled", "untitled-31-41-000000.png")).toEqual(["untitled-30-40-000000.png"]);
  expect(stalePreviews(NAMES, "untitled-2", "untitled-2-50-60-ffffff.png")).toEqual(["untitled-2-30-40-000000.png"]);
});

test("previewOf: this version's picture, whatever the theme; another drawing's or version's never", () => {
  expect(previewOf(NAMES, "untitled", "30:40")).toBe("untitled-30-40-000000.png");
  expect(previewOf(NAMES, "untitled", "2:30")).toBeNull();
  expect(previewOf(NAMES, "untitled-2", "50:60")).toBe("untitled-2-50-60-ffffff.png");
  expect(previewOf(NAMES, "untitled", null)).toBeNull();
});
