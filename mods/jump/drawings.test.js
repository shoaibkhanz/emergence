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
