// herdr-mods: the drawings window's list, as flat rows (headers are rows, so a virtual list can take them as they are).
// Tabs filter: All, This repo (filed under the focused pane's repo), Unfiled, Pinned. Rows are grouped by when the
// file changed: Today, This week, This month, Older; Older starts folded to one row. Typing searches every drawing as
// one flat list. The selection is a drawing's name, never a row number, so a re-sort can't move it onto another one.

import { search, foundIn, when, seenTarget } from "./library.js";

const DAY = 86400000;
const GROUPS = [["today", "Today"], ["week", "This week"], ["month", "This month"], ["older", "Older"]];

// Which group a time falls in, seen from now (today: the same calendar day here).
export function dateGroup(t, now) {
  if (new Date(t).toDateString() === new Date(now).toDateString()) return "today";
  const age = now - t;
  return age < 7 * DAY ? "week" : age < 30 * DAY ? "month" : "older";
}

const TABS = {
  all: () => true,
  repo: (e, current) => e.repos.some((r) => r.key === current),
  unfiled: (e) => !e.repos.length,
  pinned: (e) => e.pinned,
};
export const tabCounts = (entries, trashed, current) => ({
  all: entries.length, repo: entries.filter((e) => TABS.repo(e, current)).length, unfiled: entries.filter(TABS.unfiled).length,
  pinned: entries.filter(TABS.pinned).length, trash: trashed.length,
});

// Drawings as rows, each with the words around a match inside it (found), when that's where it matched.
export const drawingRows = (entries, query) => entries.map((entry) => { const found = foundIn(entry, query); return found ? { kind: "drawing", entry, found } : { kind: "drawing", entry }; });

// -> [{ kind: "header", key, label, count, folded } | { kind: "drawing", entry }]
export function listRows(entries, { tab = "all", current = null, query = "", olderOpen = false, now = Date.now() } = {}) {
  const list = entries.filter((e) => (TABS[tab] ?? TABS.all)(e, current));
  if (query.trim()) return drawingRows(search(list, query), query);
  const sorted = [...list].sort((a, b) => when(b) - when(a));
  return GROUPS.flatMap(([key, label]) => {
    const rows = sorted.filter((e) => dateGroup(when(e), now) === key);
    if (!rows.length) return [];
    const folded = key === "older" && !olderOpen;
    return [{ kind: "header", key, label, count: rows.length, folded }, ...(folded ? [] : rows.map((entry) => ({ kind: "drawing", entry })))];
  });
}

const names = (rows) => rows.filter((r) => r.kind === "drawing").map((r) => r.entry.name);
// The selected drawing if it's still listed, else the first one (null: none listed).
export const keep = (rows, name) => { const all = names(rows); return all.includes(name) ? name : all[0] ?? null; };
// The drawing delta rows (±1) from the selected one, stopping at either end.
export function step(rows, name, delta) {
  const all = names(rows), i = all.indexOf(keep(rows, name));
  return i < 0 ? null : all[Math.max(0, Math.min(all.length - 1, i + delta))];
}

// The drawing the Excalidraw panel has open (open.json, handoff.js), by name, when it's one of the folder's.
export function openName(text, dir) {
  try { return seenTarget(JSON.parse(text ?? "")?.file, dir); } catch { return null; }
}

// The drawing the window acts on: the first one until you choose, then the one you chose, or none once it's gone (an
// agent deleted it, a search hid it), so Trash or Export never land on whatever slid into its place.
export const chosen = (rows, name) => (name == null ? keep(rows, null) : names(rows).includes(name) ? name : null);
// Where the selection goes when this drawing leaves the list (trashed, restored): the next one, else the one before.
export function nextAfter(rows, name) {
  const all = names(rows), i = all.indexOf(name);
  return i < 0 ? null : all[i + 1] ?? all[i - 1] ?? null;
}

// For the virtual list: each row's key (a drawing's is its name), its height, and where a drawing sits.
export const rowKey = (r) => (r.kind === "header" ? `h:${r.key}` : `d:${r.entry.name}`);
export const rowSize = (r) => (r.found ? 44 : r.kind === "header" && !r.folded && r.key !== "older" ? 24 : 28); // found: its words under the title
export const rowIndex = (rows, name) => rows.findIndex((r) => r.kind === "drawing" && r.entry.name === name);
