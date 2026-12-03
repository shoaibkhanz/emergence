// A half-written comment, reply or edit stays on screen when the panel changes width: the comment box is drawn only
// with the diff, so crossing a layout step (narrow under 760, the tree over the diff, the tree beside it) shows the diff,
// once. Through the real init() and render() (tabs-setup.js says how).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, val } from "../sidebar-setup.js";
import { ONE_COMMIT, go, draw, show, press, key, forge, says } from "./tabs-setup.js";

beforeEach(begin);
afterEach(end);

const note = { id: "c1", databaseId: 1, body: "Why?", author: { login: "ann" }, createdAt: "2026-12-01T10:00:00Z", viewerCanUpdate: true };
const THREAD = { "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: note.createdAt, author: note.author,
  comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [{ id: "t1", path: "a.js", diffSide: "RIGHT", line: 2, comments: { nodes: [note] } }] } } } } } };

// PR 7 opened at Full size (1147), so no file was ever clicked in its tree (d.view unset), then what's half-written on it.
// ⌘\ twice (hidden, shown) holds the list open at every width: with nothing pressed it hides under 1040 (pr-rail.test.js).
async function opened(write) {
  await go({ width: 1147, gh: { ...ONE_COMMIT, ...THREAD } });
  await press("rail-1");
  for (let i = 0; i < 2; i++) key("\\", { platform: true });
  view.diffH = 2000;
  write();
  await show();
  const s = view.cur, d = s.diffs.get(7);
  const kept = () => structuredClone([s.entry, s.sel, view.composer.value(), view.talkBox.value(), view.tag, view.talkTag, view.draft?.state.value() ?? null,
    view.draft?.tag ?? null, w.saved["pr-review.viewed"] ?? null]);
  return { s, d, kept, was: kept() };
}
const lines = () => {
  view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
  view.composer.focus(); // as a selection made with the pointer does (mouseUp)
  view.composer.type("half a comment");
  view.talkBox.set_value("half a note");
  Object.assign(view, { tag: "nit", talkTag: "major" });
};
const resize = async (width) => { view.width = width; await show(); };

test("lines selected at Full size, then the panel at 860 with the list open, then 700: the box is drawn with its text and keeps the keyboard", async () => {
  const { kept, was } = await opened(lines), n = w.runs.length;
  // The first draw at the new width already has the box: a box not drawn in a frame loses the keyboard in Herdr.
  const at = (width) => { view.width = width; const root = draw(); return [width, Boolean(byId(root, "composer")), Boolean(byId(root, "rail-1")), view.composer.value(), view.composer.held]; };
  expect(at(1147)).toEqual([1147, true, true, "half a comment", true]);
  expect(at(860)).toEqual([860, true, true, "half a comment", true]); // the list is open
  await show();
  expect(at(700)).toEqual([700, true, false, "half a comment", true]);
  await show();
  expect([kept(), forge(n)]).toEqual([was, []]);
});

test("under 760, Back still goes back, and stays back while the width doesn't cross a step", async () => {
  const { s, kept, was } = await opened(lines);
  await resize(860);
  await resize(700);
  await press("pr-back");
  for (const width of [700, 701, 759]) await resize(width);
  expect([s.level, Boolean(byId(draw(), "composer")), kept()]).toEqual(["pr", false, was]);
  await resize(860); // a crossing again: the diff shows
  expect([Boolean(byId(draw(), "composer")), kept()]).toEqual([true, was]);
});

test.each([["a reply", "reply-t1", "reply-send-t1"], ["an edit", "edit-1", "edit-save-1"]])("%s half-written at Full size: drawn at 860 and 700 too", async (_what, button, send) => {
  const { kept, was } = await opened(() => {});
  await press(button);
  view.draft.state.set_value("half a draft");
  await show();
  const before = kept();
  for (const width of [860, 700]) {
    view.width = width;
    expect([width, Boolean(byId(draw(), send))]).toEqual([width, true]);
    await show();
  }
  expect([kept(), was[0]]).toEqual([before, 7]);
});

test("Full size landing over several draws reads nothing and only shows the diff, whichever way it flips", async () => {
  const { s, d, kept, was } = await opened(lines), n = w.runs.length;
  for (const width of [860, 1000, 860, 1100, 1147, 860, 1147]) await resize(width);
  await resize(860);
  expect([d.view, s.level, Boolean(byId(draw(), "composer")), kept(), w.runs.length - n]).toEqual(["diff", "diff", true, was, 0]);
});

test("the list shown again with ⌘\\ at 900 is a step too: the tree goes over the diff, and the box stays", async () => {
  const { kept, was } = await opened(lines);
  await resize(900);
  key("\\", { platform: true }); // hidden: the tree beside the diff
  await show();
  key("\\", { platform: true }); // shown: no room for both
  expect([view.railOpen, Boolean(byId(draw(), "composer")), kept()]).toEqual([true, true, was]);
});

test("lines selected in one repo, a step crossed while another repo shows, then back: the box is drawn with its text", async () => {
  const { s, kept, was } = await opened(lines);
  w.cwd = "/r/other";
  await show();
  await show();
  expect(view.cur.name).toBe("other");
  await resize(700);
  w.cwd = "/r/shop";
  await show();
  expect([view.cur === s, s.level, Boolean(byId(draw(), "composer")), kept()]).toEqual([true, "diff", true, was]);
});

test("with nothing half-written, a crossing leaves the tree as it was", async () => {
  const { s, d } = await opened(() => {});
  await resize(860);
  await resize(700);
  expect([d.view ?? null, s.level]).toEqual([null, "pr"]);
});

// 30 lines changed for 30 others, a thread on the new line 20: side by side, 20 pairs sit above its card; unified, 50 rows.
const lines30 = (sign, word) => Array.from({ length: 30 }, (_, i) => `${sign}${word} ${i}\n`).join("");
const DEEP = { "pr diff": `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1,30 +1,30 @@\n${lines30("-", "old")}${lines30("+", "new")}`,
  "api graphql": structuredClone(THREAD["api graphql"]) };
DEEP["api graphql"].data.repository.pullRequest.reviewThreads.nodes[0].line = 20;

test("a reply open as side by side flips with the diff's width: the diff scrolls to its card, drawn on the first frame", async () => {
  await go({ width: 1400, saved: { "pr-review.split": true }, gh: { ...ONE_COMMIT, ...DEEP } });
  await press("rail-1");
  for (let i = 0; i < 2; i++) key("\\", { platform: true });
  const size = (width) => val(byId(draw(), "diff"), "on_size_change")({ width, height: 200 }, cx); // 10 rows on screen
  size(889);
  await show();
  const s = view.cur, d = s.diffs.get(7), L = view.layout(s, d);
  s.scroll[7] = L.tops[L.items.findIndex((x) => x.k === "thread")] - 50;
  await show();
  await press("reply-t1");
  view.draft.state.set_value("half a reply");
  for (const width of [597, 889, 700, 1200]) {
    size(width);
    expect([width, view.splitOn(), Boolean(byId(draw(), "reply-send-t1"))]).toEqual([width, width >= 800, true]);
    await show();
  }
  expect([view.draft.state.value(), s.entry]).toEqual(["half a reply", 7]);
});

test("find open at 860, then ⌘\\, then under 760: the find bar is drawn each time, and its box still takes keys", async () => {
  await go({ width: 860, gh: ONE_COMMIT });
  await press("rail-1"); // the tree beside the diff, no file clicked
  view.diffH = 2000;
  key("f", { platform: true });
  view.findQ.emit("focus"); // as Herdr can send it: typing and inFind
  view.findQ.type("long");
  await show();
  const bar = () => [Boolean(byId(draw(), "find-input")), view.findQ.held, view.typing, view.inFind];
  expect(bar()).toEqual([true, true, true, true]);
  key("\\", { platform: true }); // the list shows: the tree goes over the diff
  expect([view.side(), bar()]).toEqual([false, [true, true, true, true]]);
  await show();
  view.width = 700;
  expect(bar()).toEqual([true, true, true, true]);
  await show();
  const at = () => says().find((x) => / of \d+$/.test(x));
  const was = at();
  view.findQ.submit(); // Enter in the box: the next match
  await show();
  expect([was.startsWith("1 of"), at().startsWith("2 of")]).toEqual([true, true]);
});
