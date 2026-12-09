import { test, expect } from "bun:test";
import { parseIndex, matchDrawings } from "./drawings.js";

const D = "/home/.config/herdr-app/data/excalidraw";
const index = (files) => JSON.stringify({ v: 1, files });
const E = (o) => ({ title: "t", nodes: 3, sum: "1:2", preview: ".previews/x-1-2.svg", repos: [], tags: [], modified: 1, words: "", wordsV: 2, ...o });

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
});

test("parseIndex: no index yet, or a broken one, says so", () => {
  expect(parseIndex(null, D)).toEqual({ error: "none" });
  expect(parseIndex("{oops", D)).toEqual({ error: "none" });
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
  const got = parseIndex(index({ "seen.excalidraw": { seenSum: "1:2" }, "odd.excalidraw": E({ modified: "x" }), "big.excalidraw": E({ title: "t".repeat(5000), words: "w".repeat(20_000), modified: 2 }) }), D);
  expect(got.drawings.map((d) => [d.name, d.modified, d.title.length, d.words.length])).toEqual([["big.excalidraw", 2, 120, 10_000], ["seen.excalidraw", 0, 4, 0], ["odd.excalidraw", 0, 1, 0]]);
});

import { pngOf, pngSize, pictureFit } from "./drawings.js";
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

// ---- drawings the window hasn't read yet: ⌘E reads them itself (never writing the index) ----
import { toRead, drawingOf, withFolder } from "./drawings.js";
const L = (name, sum, modified = 9000) => ({ name, size: Number(sum.split(":")[0]), sum, modified });
const strip = ({ words, ...e }) => e;

test("toRead: drawings not in the index, changed since, or with no words there yet; a trashed entry's name counts as new", () => {
  const p = parseIndex(index({ "same.excalidraw": E(), "changed.excalidraw": E(), "old.excalidraw": strip(E()), "cut.excalidraw": E({ wordsV: undefined, words: "x".repeat(400) }), "trashed.excalidraw": E({ deleted: 5 }), "bad.excalidraw": E({ broken: "x" }) }), D);
  const folder = ["same", "changed:1:3", "old", "cut", "trashed", "bad", "new:5:6"].map((n) => { const [name, ...sum] = n.split(":"); return L(`${name}.excalidraw`, sum.join(":") || "1:2"); });
  expect(toRead(p, folder).map((f) => f.name)).toEqual(["changed.excalidraw", "old.excalidraw", "cut.excalidraw", "trashed.excalidraw", "new.excalidraw"]); // cut: words from the old 400 limit
  expect(toRead({ error: "none" }, [L("a.excalidraw", "1:2")]).map((f) => f.name)).toEqual(["a.excalidraw"]);
});

test("drawingOf: the title, words and shapes from the file, as the drawings window reads them; an unreadable one by its name", () => {
  const doc = JSON.stringify({ elements: [{ type: "rectangle" }, { type: "text", text: "Kafka topic", containerId: "r" }, { type: "text", text: "note" }], appState: { herdr_title: "Pipeline" } });
  expect(drawingOf(L("p.excalidraw", "10:20", 20000), doc, D)).toEqual({ name: "p.excalidraw", file: `${D}/p.excalidraw`, title: "Pipeline", words: "Kafka topic · note", nodes: 2, modified: 20000, sum: "10:20", sketch: null });
  for (const text of [null, "{oops", "{}", "null"]) expect(drawingOf(L("x.excalidraw", "1:2"), text, D)).toMatchObject({ title: "x", words: "", nodes: 0, sketch: null });
});

test("withFolder: the folder decides: gone drawings leave, new and changed ones come from their reads, newest first", () => {
  const p = parseIndex(index({ "kept.excalidraw": E({ title: "Kept", modified: 5000 }), "gone.excalidraw": E({ title: "Gone" }), "changed.excalidraw": E({ title: "Before", modified: 1 }) }), D);
  const after = drawingOf(L("changed.excalidraw", "1:3", 7000), JSON.stringify({ elements: [], appState: { herdr_title: "After" } }), D), born = drawingOf(L("new.excalidraw", "1:4", 3000), "{}", D);
  const folder = [L("kept.excalidraw", "1:2"), L("changed.excalidraw", "1:3"), L("new.excalidraw", "1:4")];
  expect(withFolder(p, folder, [after, born]).drawings.map((d) => d.title)).toEqual(["After", "Kept", "new"]);
  expect(withFolder(p, null, []).drawings).toEqual(p.drawings); // the folder couldn't be listed: the index as it is
  expect(withFolder({ error: "none" }, [L("new.excalidraw", "1:4")], [born]).drawings).toEqual([born]); // no index yet
  expect(withFolder({ error: "none" }, null, []).drawings).toEqual([]);
});

test("withFolder: a title the person gave a drawing in the window stays when it's read again (the window keeps it too)", () => {
  const p = parseIndex(index({ "foo.excalidraw": E({ title: "Payments flow", named: true }), "bar.excalidraw": E({ title: "Old" }) }), D);
  const doc = JSON.stringify({ elements: [], appState: { herdr_title: "From the agent" } });
  const fresh = [drawingOf(L("foo.excalidraw", "1:3"), doc, D), drawingOf(L("bar.excalidraw", "1:3"), doc, D)];
  expect(withFolder(p, [L("foo.excalidraw", "1:3"), L("bar.excalidraw", "1:3")], fresh).drawings.map((d) => [d.name, d.title]))
    .toEqual([["foo.excalidraw", "Payments flow"], ["bar.excalidraw", "From the agent"]]);
});

test("pictureFit: a picture inside a box, its shape kept, never enlarged (a small window's preview pane)", () => {
  expect(pictureFit({ width: 640, height: 360 }, { width: 400, height: 240 })).toEqual({ width: 400, height: 225 });
  expect(pictureFit({ width: 640, height: 360 }, { width: 250, height: 240 })).toEqual({ width: 250, height: 141 });
  expect(pictureFit({ width: 100, height: 50 }, { width: 400, height: 240 })).toEqual({ width: 100, height: 50 });
  expect(pictureFit({ width: 640, height: 360 }, { width: -20, height: 240 })).toEqual({ width: 0, height: 0 });
});
