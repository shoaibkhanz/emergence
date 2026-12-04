// Long lines wrap in every diff (Pull requests, Changes, the Git log's file view), through the one layout and row
// drawing in diff-view.js, on by default and shared ("pr-review.wrap"); off, a line is one row and scrolls sideways.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { colors } from "../stand-ins.js";
import { all, byId, calls, val, words } from "../sidebar-setup.js";
import { w, view, cx, ok, patch, begin, end, open, settle, c, d, picked, click, pick, draw as drawChanges } from "./changes-setup.js";
import { go, draw, show, press } from "./tabs-setup.js";
import { wrapped } from "./lib.js";
const { H, WRAP_LINES } = await import("./ui.js");

beforeEach(begin);
afterEach(end);

// At the diff's unmeasured 800 px, unified: 680 px of code, 93 columns.
const COLS = 93;
const A200 = "a".repeat(200);
const topOf = (root, id) => val(byId(root, id), "top");
const heightOf = (root, id) => val(byId(root, id), "h");
// The matches drawn in an element: their text and whether each is the current one (solid).
const marks = (el) => all(el).filter((e) => calls(e, "rounded").length && calls(e, "bg").length && words(e).length)
  .map((e) => [words(e).join(""), val(e, "bg") === colors.accent]);

describe("wrapped(): a line's pieces", () => {
  test("cut every `cols` columns, not at spaces; an empty line is one piece", () => {
    expect(wrapped("ab cd efg", 4, WRAP_LINES)).toEqual([{ start: 0, end: 4 }, { start: 4, end: 8 }, { start: 8, end: 9 }]);
    expect(wrapped("", 4, WRAP_LINES)).toEqual([{ start: 0, end: 0 }]);
    expect(wrapped("abcd", 4, WRAP_LINES)).toEqual([{ start: 0, end: 4 }]);
  });
  test("a unit at or above U+1100 takes two columns, and a surrogate pair is never cut", () => {
    expect(wrapped("a漢字b", 4, WRAP_LINES)).toEqual([{ start: 0, end: 2 }, { start: 2, end: 4 }]);
    expect(wrapped("ab😀c", 3, WRAP_LINES)).toEqual([{ start: 0, end: 2 }, { start: 2, end: 5 }]);
  });
  test("at most `most` pieces: the last ends where the text was cut", () => {
    expect(wrapped("x".repeat(400000), 10, WRAP_LINES)).toHaveLength(WRAP_LINES);
    expect(wrapped("x".repeat(400000), 10, WRAP_LINES).at(-1)).toEqual({ start: 490, end: 500 });
  });
});

describe("in Changes, drawn", () => {
  async function opened(lines, saved = {}) {
    await open({ saved, git: { diff: ({ args }) => ok(patch(args.at(-1), ...lines)) } });
    await pick("a.js");
  }

  test("a long line is a taller row, and the next row's top moves down by it", async () => {
    await opened([A200, "short"]);
    const root = drawChanges();
    expect([heightOf(root, "r-0-1"), topOf(root, "r-0-2") - topOf(root, "r-0-1"), heightOf(root, "r-0-2")]).toEqual([3 * H.row, 3 * H.row, H.row]);
    expect(words(byId(root, "r-0-1")).slice(-3)).toEqual(["a".repeat(COLS), "a".repeat(COLS), "a".repeat(200 - 2 * COLS)]);
  });

  test("a line that fits draws as one line, wrap on or off", async () => {
    await opened(["short"]);
    const on = words(byId(drawChanges(), "r-0-1"));
    w.saved["pr-review.wrap"] = false;
    expect([on, words(byId(drawChanges(), "r-0-1"))]).toEqual([["", "1", "+", "short"], ["", "1", "+", "short"]]);
  });

  test("side by side, a pair is as tall as its taller side", async () => {
    await opened([A200, "x".repeat(60)], { "pr-review.split": true });
    c().diffW = 1000; // 423 px a side: 57 columns
    const root = drawChanges();
    expect([heightOf(root, "p-0-null-1"), heightOf(root, "p-0-null-2")]).toEqual([4 * H.row, 2 * H.row]);
  });

  test("wrap off: every row is one line and scrolls sideways; on, nothing scrolls sideways and f.hx is kept", async () => {
    await opened([A200, "short"], { "pr-review.wrap": false });
    let root = drawChanges();
    expect([heightOf(root, "r-0-1"), byId(root, "diff-hbar") !== undefined]).toEqual([H.row, true]);
    val(byId(root, "diff"), "on_scroll_wheel")({ modifiers: {}, delta: { x: -40, y: 0 } }, cx);
    expect(picked().hx).toBe(40);
    w.saved["pr-review.wrap"] = true;
    root = drawChanges();
    val(byId(root, "diff"), "on_scroll_wheel")({ modifiers: {}, delta: { x: -40, y: 0 } }, cx);
    expect([c().hx, picked().hx, byId(root, "diff-hbar"), heightOf(root, "r-0-1")]).toEqual([0, 40, undefined, 3 * H.row]);
  });

  test("a match on the second line is marked there; one across a break is marked in both pieces", async () => {
    await opened([`${"a".repeat(COLS + 5)}FIND${"a".repeat(20)}`, `${"b".repeat(COLS - 2)}CROSS`]);
    await click("find-open");
    c().findQ.type("FIND");
    let row = byId(drawChanges(), "r-0-1");
    expect(marks(row)).toEqual([["FIND", true]]);
    expect(words(row).slice(-4)).toEqual(["a".repeat(COLS), "a".repeat(5), "FIND", "a".repeat(20)]);
    c().findQ.type("CROSS");
    row = byId(drawChanges(), "r-0-2");
    expect(marks(row)).toEqual([["CR", true], ["OSS", true]]);
  });

  test("find scrolls to the hit's own line of a tall row", async () => {
    await opened([...Array.from({ length: 60 }, (_, i) => `line ${i}`), `${"a".repeat(2 * COLS + 3)}HERE`, ...Array.from({ length: 60 }, () => "after")]);
    c().diffH = 300;
    await click("find-open");
    c().findQ.type("HERE");
    const L = c().layout(c().cur, d()), at = L.items.findIndex((x) => x.ri === 61);
    expect(c().cur.scroll.changes).toBe(L.tops[at] + 2 * H.row - 100);
  });

  test("a mixed line's height is its drawn pieces × H.row", async () => {
    const mixed = `${"漢".repeat(50)}${"a".repeat(30)}${"字".repeat(40)}`;
    await opened([mixed]);
    const root = drawChanges(), drawn = words(byId(root, "r-0-1")).slice(3); // after its two numbers and sign
    expect([heightOf(root, "r-0-1"), drawn.join("")]).toEqual([drawn.length * H.row, mixed]);
    expect(drawn.length).toBe(wrapped(mixed, COLS, WRAP_LINES).length);
    c().diffW = 500; // narrower: counted again at its columns
    const narrow = drawChanges();
    expect(heightOf(narrow, "r-0-1")).toBe(words(byId(narrow, "r-0-1")).slice(3).length * H.row);
    expect(heightOf(narrow, "r-0-1")).toBeGreaterThan(drawn.length * H.row);
  });

  test("a 300,000-character line is WRAP_LINES lines, its last cut short with …", async () => {
    await opened(["y".repeat(300000)]); // Changes reads up to 400,000 characters a file
    const root = drawChanges(), drawn = words(byId(root, "r-0-1"));
    expect([heightOf(root, "r-0-1"), drawn.at(-1)]).toEqual([WRAP_LINES * H.row, `${"y".repeat(COLS)}…`]);
  });

  test("turning wrap off or on, or the columns changing, keeps the row at the top there", async () => {
    await opened(Array.from({ length: 100 }, (_, i) => `${i} ${"z".repeat(i % 2 ? 200 : 10)}`));
    c().diffH = 300;
    const topOf40 = () => { const L = c().layout(c().cur, d()); return L.tops[L.items.findIndex((x) => x.ri === 41)]; };
    c().cur.scroll.changes = topOf40() + 5;
    drawChanges();
    await click("wrap");
    expect(c().cur.scroll.changes).toBe(topOf40());
    await click("wrap");
    expect(c().cur.scroll.changes).toBe(topOf40());
    val(byId(drawChanges(), "diff"), "on_size_change")({ width: 500, height: 300 }, cx);
    drawChanges();
    expect([c().wrapCols(), c().cur.scroll.changes]).toEqual([Math.floor((500 - 120) / 7.2) - 1, topOf40()]);
  });

  test("the header's button turns it off and on, for every copy", async () => {
    await opened([A200]);
    expect(byId(drawChanges(), "wrap") !== undefined).toBe(true);
    await click("wrap");
    expect([w.saved["pr-review.wrap"], heightOf(drawChanges(), "r-0-1")]).toEqual([false, H.row]);
    await click("wrap");
    expect([w.saved["pr-review.wrap"], heightOf(drawChanges(), "r-0-1")]).toEqual([true, 3 * H.row]);
  });
});

describe("one switch for Pull requests, Changes and the Git log", () => {
  const LONG = `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -0,0 +1,2 @@\n+${A200}\n+short\n`;
  // The Git log's file view: its own diff state, drawn by diff-view.js through its own line().
  const logRows = () => {
    const pane = view.logDiff, s = { entry: "log", scroll: {}, sel: null };
    const dd = { fi: 0, order: [0], commit: "c1", files: [{ path: "a.js", status: "added", binary: false, additions: 2, deletions: 0,
      rows: [{ kind: "hunk", text: "@@ -0,0 +1,2 @@", hunk: 0 }, { kind: "add", new: 1, text: A200, hunk: 0 }, { kind: "add", new: 2, text: "short", hunk: 0 }] }] };
    return pane.diff(colors, s, dd, pane.layout(s, dd));
  };

  test("the setting, from any tab's button, sets every tab's rows", async () => {
    await go({ gh: { "pr diff": LONG } });
    await press("rail-1");
    await show();
    w.git.diff = () => ok(LONG);
    view.showChanges(true, cx);
    drawChanges();
    await settle();
    await pick("a.js");
    const heights = () => {
      view.showChanges(false, cx);
      const pr = heightOf(draw(), "r-0-1");
      view.showChanges(true, cx);
      return [pr, heightOf(drawChanges(), "r-0-1"), heightOf(logRows(), "r-0-1")];
    };
    expect(heights()).toEqual([3 * H.row, 3 * H.row, 3 * H.row]);
    expect(calls(byId(logRows(), "r-0-1"), "cursor_default")).toHaveLength(1); // the Git log's readOnly pane drew it
    await click("wrap");
    expect([w.saved["pr-review.wrap"], ...heights()]).toEqual([false, H.row, H.row, H.row]);
  });
});
