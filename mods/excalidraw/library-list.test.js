// The drawings window's list (library-list.js): date groups, tabs that filter, Older folded, selection by name.
import { test, expect } from "bun:test";
import { dateGroup, listRows, tabCounts, step, keep, openName, chosen, nextAfter, rowKey, rowSize, rowIndex } from "./library-list.js";

const DAY = 86400000, NOW = Date.UTC(2026, 11, 8, 12); // a Tuesday, noon
const E = (name, o) => ({ name, title: name, repos: [], tags: [], pinned: false, modified: NOW, ...o });
const SHOP = { key: "github.com/acme/shop", path: "/s" };

test("dateGroup: today, this week, this month, older, by the file's date", () => {
  expect(dateGroup(NOW - 3600000, NOW)).toBe("today");
  expect(dateGroup(NOW - 2 * DAY, NOW)).toBe("week");
  expect(dateGroup(NOW - 20 * DAY, NOW)).toBe("month");
  expect(dateGroup(NOW - 40 * DAY, NOW)).toBe("older");
});

test("listRows: date headers with counts, newest first, Older folded to one row", () => {
  const es = [E("a", { modified: NOW - 40 * DAY }), E("b"), E("c", { modified: NOW - 2 * DAY }), E("d", { modified: NOW - 50 * DAY })];
  const rows = listRows(es, { tab: "all", now: NOW });
  expect(rows.map((r) => (r.kind === "header" ? `[${r.label} ${r.count}${r.folded ? " folded" : ""}]` : r.entry.name)))
    .toEqual(["[Today 1]", "b", "[This week 1]", "c", "[Older 2 folded]"]);
  const open = listRows(es, { tab: "all", now: NOW, olderOpen: true });
  expect(open.slice(-3).map((r) => r.entry?.name ?? r.label)).toEqual(["Older", "a", "d"]);
});

test("listRows: This repo and Unfiled filter; Pinned shows pinned only", () => {
  const es = [E("filed", { repos: [SHOP] }), E("loose"), E("star", { pinned: true })];
  const names = (o) => listRows(es, { now: NOW, ...o }).filter((r) => r.kind === "drawing").map((r) => r.entry.name);
  expect(names({ tab: "repo", current: SHOP.key })).toEqual(["filed"]);
  expect(names({ tab: "unfiled" })).toEqual(["loose", "star"]);
  expect(names({ tab: "pinned" })).toEqual(["star"]);
});

test("listRows: a search is one flat list over every drawing, folded or not", () => {
  const es = [E("shop-old", { modified: NOW - 90 * DAY }), E("shop-new"), E("other")];
  const rows = listRows(es, { tab: "all", now: NOW, query: "shop" });
  expect(rows.every((r) => r.kind === "drawing")).toBe(true);
  expect(rows.map((r) => r.entry.name)).toEqual(["shop-new", "shop-old"]);
});

test("tabCounts: each tab's number", () => {
  const es = [E("filed", { repos: [SHOP] }), E("loose", { pinned: true })];
  expect(tabCounts(es, [E("gone")], SHOP.key)).toEqual({ all: 2, repo: 1, unfiled: 1, pinned: 1, trash: 1 });
});

test("step and keep: the selection follows the drawing, skipping headers", () => {
  const rows = listRows([E("b"), E("c", { modified: NOW - 2 * DAY })], { tab: "all", now: NOW });
  expect(keep(rows, null)).toBe("b");
  expect(keep(rows, "c")).toBe("c");
  expect(keep(rows, "gone")).toBe("b");
  expect(step(rows, "b", 1)).toBe("c");
  expect(step(rows, "c", 1)).toBe("c");
  expect(step(rows, "c", -1)).toBe("b");
  expect(keep([], "x")).toBe(null);
});

test("openName: the drawing open.json names, when it's in the drawings folder", () => {
  expect(openName('{"file": "/h/data/excalidraw/a.excalidraw"}', "/h/data/excalidraw")).toBe("a.excalidraw");
  expect(openName('{"file": "/elsewhere/a.excalidraw"}', "/h/data/excalidraw")).toBe(null);
  expect(openName("not json", "/h/data/excalidraw")).toBe(null);
  expect(openName(null, "/h/data/excalidraw")).toBe(null);
});

test("chosen: nothing chosen yet is the first drawing; a chosen one that's gone is none, never another", () => {
  const rows = listRows([E("a"), E("b", { modified: NOW - 2 * DAY })], { tab: "all", now: NOW });
  expect(chosen(rows, null)).toBe("a");
  expect(chosen(rows, "b")).toBe("b");
  expect(chosen(rows, "deleted-by-an-agent")).toBe(null);
});

test("nextAfter: the drawing below, else the one above, once this one leaves the list", () => {
  const rows = listRows([E("a"), E("b"), E("c")].map((e, i) => ({ ...e, modified: NOW - i * 1000 })), { tab: "all", now: NOW });
  expect(nextAfter(rows, "b")).toBe("c");
  expect(nextAfter(rows, "c")).toBe("b");
  expect(nextAfter(listRows([E("a")], { now: NOW }), "a")).toBe(null);
});

test("rowKey, rowSize, rowIndex: what the virtual list needs, headers included", () => {
  const rows = listRows([E("b"), E("old", { modified: NOW - 40 * DAY })], { tab: "all", now: NOW });
  expect(rows.map(rowKey)).toEqual(["h:today", "d:b", "h:older"]);
  expect(rows.map(rowSize)).toEqual([24, 28, 28]); // a plain header is shorter; the folded one is a row you click
  expect(rowIndex(rows, "b")).toBe(1);
  expect(rowIndex(rows, "gone")).toBe(-1);
});

test("searching: a drawing found by its words carries the phrase, and its row is taller", async () => {
  const { listRows: rows, rowSize: size } = await import("./library-list.js");
  const list = [{ name: "a.excalidraw", title: "Payments", words: "retry the webhook", repos: [], tags: [], pinned: false, modified: 1 },
    { name: "b.excalidraw", title: "Webhook", words: "", repos: [], tags: [], pinned: false, modified: 2 }];
  const got = rows(list, { query: "webhook" });
  expect(got.map((r) => [r.entry.name, r.found ?? null])).toEqual([["b.excalidraw", null], ["a.excalidraw", "retry the webhook"]]);
  expect(got.map(size)).toEqual([28, 44]);
});
