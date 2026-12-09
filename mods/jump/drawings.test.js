import { test, expect } from "bun:test";
import { parseIndex, matchDrawings } from "./drawings.js";

const D = "/home/.config/herdr-app/data/excalidraw";
const index = (files) => JSON.stringify({ v: 1, files });
const E = (o) => ({ title: "t", nodes: 3, sum: "1:2", preview: ".previews/x-1-2.svg", repos: [], tags: [], modified: 1, words: "", ...o });

test("parseIndex: the drawings, newest first, each with its file and sketch; trashed, broken and odd names left out", () => {
  const got = parseIndex(index({
    "old.excalidraw": E({ title: "Old", modified: 1 }), "new.excalidraw": E({ title: "New", modified: 5, preview: ".previews/new-1-2.svg" }),
    "gone.excalidraw": E({ deleted: 9 }), "bad.excalidraw": E({ broken: "not JSON" }),
    "../up.excalidraw": E(), "x/y.excalidraw": E(), "notes.txt": E(), "pic.excalidraw": E({ preview: "../../etc/x.svg" }),
  }), D);
  expect(got.drawings.map((d) => [d.name, d.file, d.sketch])).toEqual([
    ["new.excalidraw", `${D}/new.excalidraw`, "data/excalidraw/.previews/new-1-2.svg"],
    ["old.excalidraw", `${D}/old.excalidraw`, "data/excalidraw/.previews/x-1-2.svg"],
    ["pic.excalidraw", `${D}/pic.excalidraw`, null],
  ]);
  expect(got.words).toBe(true);
});

test("parseIndex: no index yet, a broken one, or one from before words says so", () => {
  expect(parseIndex(null, D)).toEqual({ error: "none" });
  expect(parseIndex("{oops", D)).toEqual({ error: "none" });
  const { words, ...old } = E();
  expect(parseIndex(index({ "a.excalidraw": old }), D).words).toBe(false);
});

test("matchDrawings: one fuzzy rule; titles first, then the words inside, with the phrase around the match", () => {
  const { drawings } = parseIndex(index({
    "a.excalidraw": E({ title: "Payments", words: "intro · retry the webhook with backoff · the end", modified: 3 }),
    "b.excalidraw": E({ title: "Webhook design", modified: 1 }),
    "c.excalidraw": E({ title: "Checkout flow", modified: 2 }),
  }), D);
  const hits = matchDrawings(drawings, "webhook");
  expect(hits.map((h) => [h.drawing.name, h.lit.length > 0, h.found])).toEqual([["b.excalidraw", true, null], ["a.excalidraw", false, "…retry the webhook with backoff · the end"]]);
  expect(matchDrawings(drawings, "chk").map((h) => h.drawing.name)).toEqual(["c.excalidraw"]);
  expect(matchDrawings(drawings, "").map((h) => h.drawing.name)).toEqual(["a.excalidraw", "c.excalidraw", "b.excalidraw"]);
  expect(matchDrawings(drawings, "zzq")).toEqual([]);
});

test("parseIndex: an entry with no time (or not a number) gets 0, and long titles and words are cut", () => {
  const got = parseIndex(index({ "seen.excalidraw": { seenSum: "1:2" }, "odd.excalidraw": E({ modified: "x" }), "big.excalidraw": E({ title: "t".repeat(5000), words: "w".repeat(5000), modified: 2 }) }), D);
  expect(got.drawings.map((d) => [d.name, d.modified, d.title.length, d.words.length])).toEqual([["big.excalidraw", 2, 120, 400], ["seen.excalidraw", 0, 4, 0], ["odd.excalidraw", 0, 1, 0]]);
});

import { pngOf, pngSize } from "./drawings.js";
test("pngOf: the drawings window's real preview for this version of the drawing, from a listing of .previews", () => {
  const names = ["pay-1-2.svg", "pay-1-2-121212.png", "pay-9-9-121212.png", "payments-1-2-121212.png", "other-1-2-fff.png"];
  expect(pngOf(names, { name: "pay.excalidraw", sum: "1:2" })).toBe("data/excalidraw/.previews/pay-1-2-121212.png");
  expect(pngOf(names, { name: "pay.excalidraw", sum: "3:4" })).toBeNull();
  expect(pngOf(names, { name: "pay.excalidraw", sum: null })).toBeNull();
  expect(pngOf(["../x-1-2-a.png"], { name: "x.excalidraw", sum: "1:2" })).toBeNull();
});

test("pngSize: width and height from a PNG's first 24 bytes (od's numbers); anything else null", () => {
  const head = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 128, 0, 0, 1, 104];
  expect(pngSize(head.join(" "))).toEqual({ width: 640, height: 360 });
  expect(pngSize("1 2 3")).toBeNull();
  expect(pngSize(head.map((b, i) => (i === 1 ? 0 : b)).join(" "))).toBeNull();
});

test("pngOf: 'pay' never takes 'pay-1''s picture, and an index sum that isn't Excalidraw's size:mtime is dropped", () => {
  expect(pngOf(["pay-1-2-3-000000.png"], { name: "pay.excalidraw", sum: "1:2" })).toBeNull();
  expect(pngOf(["pay-1-2-3-000000.png"], { name: "pay-1.excalidraw", sum: "2:3" })).toBe("data/excalidraw/.previews/pay-1-2-3-000000.png");
  expect(pngOf(["pay-1-2-x/y.png"], { name: "pay.excalidraw", sum: "1:2" })).toBeNull();
  const got = parseIndex(index({ "a.excalidraw": E({ sum: 12 }), "b.excalidraw": E({ sum: "1:2:3" }), "c.excalidraw": E({ sum: "5:6" }) }), D);
  expect(Object.fromEntries(got.drawings.map((d) => [d.name, d.sum]))).toEqual({ "a.excalidraw": null, "b.excalidraw": null, "c.excalidraw": "5:6" });
});
