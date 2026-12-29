// diffPane's two options (diff-view.js): readOnly (no hidden lines to open, no hand over a line) and afterPick (called
// once a file is picked, by any route). Over a stand-in host with only what the diff reads of a view, then the real view.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
import { byId, val } from "../sidebar-setup.js";
import { begin, end, start, view } from "./changes-setup.js";
const { diffPane, diffView } = await import("./diff-view.js");
const { fileTree } = await import("./file-list.js");

beforeEach(() => { begin(); stand.herdr = { shared: () => undefined }; });
afterEach(end);

// diffView's methods, and only the view's members the diff uses. Any other one it calls throws.
const host = () => ({ ...diffView, handle: { focus() {} }, zoom: 1, panel: false, side: () => false, viewedOf: () => null, iconBtn: () => "button", chip: () => "chip", counts: () => "counts" });
const file = (path, text) => ({ path, status: "modified", additions: 0, deletions: 0,
  rows: [{ kind: "hunk", old: null, new: null, text: "@@ -1,1 +1,1 @@", hunk: 0 }, { kind: "context", old: 1, new: 1, text, hunk: 0 }] });
// A commit's entry (no Viewed) of two files, the second renamed with a line added, the first shown in the tree, scrolled down.
const entry = () => {
  const d = { files: [file("a.js", "one"), { ...file("b.js", "needle"), status: "renamed", oldPath: "c.js", additions: 1 }], order: [0, 1], fi: 0, commit: "abc" };
  return { d, s: { entry: "log", info: {}, diffs: new Map([["log", d]]), scroll: { log: 50 }, level: "commit" } };
};
// A pane whose afterPick says what was set when it ran.
const picking = () => {
  const { s, d } = entry(), seen = [];
  const pane = diffPane(host(), { afterPick: () => seen.push([d.fi, s.level, s.scroll.log]) });
  return { s, d, seen, pane };
};
const PICKED_B = [[1, "diff", 0]];
const cursors = (el) => el.calls.map(([k]) => k).filter((k) => k.startsWith("cursor"));
const drawLine = (pane, s, d) => pane.line(colors, s, "r", 0, 1, d.files[0].rows[1], false, [1, 1]);

test("readOnly: no file can open its hidden lines, and a drawn line has the plain cursor last", () => {
  const { s, d } = entry(), plain = host(), pane = diffPane(host(), { readOnly: true });
  expect([plain.canExpand(d.files[0]), pane.canExpand(d.files[0]), cursors(drawLine(pane, s, d))]).toEqual([true, false, ["cursor_pointer", "cursor_default"]]);
});

test("afterPick: once, after the file, the level and the scroll are set, on a click in the file tree", () => {
  const { s, d, seen, pane } = picking(), row = fileTree(d.files).findIndex((r) => r.fi === 1);
  val(byId(pane.treeColumn(colors, s, d, "full"), `tree-${row}`), "on_click")({}, { notify() {} });
  expect(seen).toEqual(PICKED_B);
});

test("afterPick: once, when find jumps to a match in another file", () => {
  const { s, seen, pane } = picking();
  Object.assign(pane, { cur: s, finding: true, findEvery: true });
  pane.findQ.type("needle");
  expect(seen).toEqual(PICKED_B);
});

test("afterPick: once, when find opens over the list, which a narrow panel shows alone", () => {
  const { s, seen, pane } = picking();
  pane.narrow = true;
  pane.openFind(s);
  expect(seen).toEqual([[0, "diff", 0]]);
});

test("afterPick: once, on a direct call", () => {
  const { s, d, seen, pane } = picking();
  pane.pickFile(s, d, 1);
  expect(seen).toEqual(PICKED_B);
});

test("a pane given neither option opens hidden lines, draws lines and picks files as its host does", () => {
  const { s, d } = entry(), plain = host(), pane = diffPane(host());
  pane.pickFile(s, d, 1);
  // The file's header, find's bar and the diff (measured once) draw with only the host's members above.
  pane.fileHead(colors, s, d);
  pane.findBar(colors, d);
  val(byId(pane.diff(colors, s, d, pane.layout(s, d)), "diff"), "on_size_change")({ width: 900, height: 400 }, { notify() {} });
  expect([pane.canExpand(d.files[0]), cursors(drawLine(pane, s, d)), cursors(drawLine(plain, s, d)), d.fi, s.level, s.scroll.log, pane.diffW])
    .toEqual([plain.canExpand(d.files[0]), ["cursor_pointer"], ["cursor_pointer"], 1, "diff", 0, 900]);
});

test("the real view: Changes and the Git log pass options, with no line(), canExpand() or pickFile() of their own", async () => {
  await start();
  const own = (pane, names) => names.filter((k) => Object.hasOwn(pane, k));
  view.logDiff.afterPick();
  expect([own(view.logDiff, ["pickFile", "line", "canExpand"]), own(view.changesPane, ["line", "canExpand"]), view.logDiff.readOnly, view.changesPane.readOnly, view.logUi.level])
    .toEqual([[], [], true, true, "file"]);
});
