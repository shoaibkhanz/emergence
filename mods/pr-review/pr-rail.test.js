// The PR list beside an open PR follows the panel's width (from 1040 there's room for the list, the files and the diff)
// until ⌘\ or its button is pressed, then the press. Through the real init() and render() (tabs-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, begin, end } from "./changes-setup.js";
import { byId } from "../sidebar-setup.js";
import { go, draw, show, press, key, forge } from "./tabs-setup.js";

beforeEach(begin);
afterEach(end);

const has = (id) => Boolean(byId(draw(), id));
// What shows: the list, the file tree, and the diff.
const parts = () => [has("rail-1"), has("files"), has("diff")];
const opened = async (width) => { await go({ width }); await press("rail-1"); };
const resize = async (width) => { view.width = width; await show(); };

describe("railOn", () => {
  test.each([[760, false], [860, false], [1039, false], [1040, true], [1147, true]])("at %i, with nothing pressed: %p", async (width, on) => {
    await go({ width });
    expect(view.railOn()).toBe(on);
  });

  test("with no width yet, the list shows", async () => {
    await go();
    view.width = undefined;
    expect(view.railOn()).toBe(true);
  });

  test("a PR at 860: the files beside the diff, the list hidden; ⌘\\ shows it, laid out as today (the tree over the diff)", async () => {
    await opened(860);
    expect([view.side(), parts()]).toEqual([true, [false, true, true]]);
    expect(key("\\", { platform: true })).toBe(true);
    await show();
    expect([view.railOn(), view.side(), has("rail-1"), has("files")]).toEqual([true, false, true, true]);
  });

  test("the button does as ⌘\\, and from then on the press holds at any width", async () => {
    await opened(860);
    await press("rail-toggle");
    expect([view.railOn(), has("rail-1")]).toEqual([true, true]);
    for (const width of [1200, 900, 800]) {
      await resize(width);
      expect([width, view.railOn(), has("rail-1")]).toEqual([width, true, true]);
    }
    await press("rail-toggle");
    await resize(1200);
    expect([view.railOn(), has("rail-1")]).toEqual([false, false]);
  });

  test("at 1147, where the width shows the list, the first ⌘\\ hides it", async () => {
    await opened(1147);
    key("\\", { platform: true });
    await show();
    expect([view.railOn(), has("rail-1"), has("files")]).toEqual([false, false, true]);
  });

  test("from 1040, list, files and diff, as before; under 760 one at a time, as before", async () => {
    await opened(1147);
    expect(parts()).toEqual([true, true, true]);
    await resize(1040);
    expect(parts()).toEqual([true, true, true]);
    await resize(700);
    expect(parts()).toEqual([false, true, false]);
  });

  test.each([640, 900])("a window of %i keeps the list beside the open PR, as before", async (width) => {
    await go({ window: true, saved: { "pr-review.wsize": [width, 800] } });
    await press("rail-1");
    expect([view.width, view.railOn(), has("rail-1")]).toEqual([width, true, true]);
  });

  test("lines selected at 1147, then 860 with nothing pressed: the list hides, and the box is drawn with its text", async () => {
    await opened(1147);
    view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
    view.composer.type("half a comment");
    await show();
    await resize(860);
    expect([has("rail-1"), has("composer"), view.composer.value()]).toEqual([false, true, "half a comment"]);
  });

  test("a press records nothing beyond railOpen", async () => {
    await opened(860);
    const saved = structuredClone(w.saved);
    key("\\", { platform: true });
    await show();
    expect([w.saved, view.railOpen]).toEqual([saved, true]);
  });
});

describe("keys at 860 with a PR open", () => {
  test("↑ and ↓ walk its files, Enter keeps the file, / does nothing while the list is hidden", async () => {
    await opened(860);
    const d = view.cur.diffs.get(7), n = w.runs.length;
    let searched = 0;
    view.search.focus = () => { searched++; };
    expect([key("down"), d.fi]).toEqual([true, 1]);
    expect([key("up"), d.fi]).toEqual([true, 0]);
    expect([key("enter"), d.fi, view.cur.entry]).toEqual([false, 0, 7]);
    expect([key("/"), searched]).toEqual([false, 0]);
    expect(forge(n)).toEqual([]);
  });

  test("Esc out of the PR shows the list, and then / searches it and ↓ walks it", async () => {
    await opened(860);
    let searched = 0;
    view.search.focus = () => { searched++; };
    expect([key("escape"), view.cur.entry]).toEqual([true, null]);
    await show();
    expect(parts()).toEqual([true, false, false]);
    const was = view.cur.cursor;
    expect([key("down"), view.cur.cursor]).toEqual([true, was + 1]);
    expect([key("/"), searched]).toEqual([true, 1]);
  });

  test("Enter on the list at 860 opens the PR with its files beside the diff", async () => {
    await go({ width: 860 });
    key("down");
    key("enter");
    await show();
    expect([view.cur.entry, parts()]).toEqual([7, [false, true, true]]);
  });
});

describe("Viewed ticks", () => {
  test.each([700, 860, 1147])("ticked at %i: saved once, and no switch of width or list writes to it", async (width) => {
    await opened(width);
    if (width < 760) { key("enter"); await show(); } // narrow: the file, from the PR's tree
    await press("file-viewed");
    const saved = structuredClone(w.saved["pr-review.viewed"]), d = view.cur.diffs.get(7);
    expect(Object.keys(Object.values(saved)[0].files)).toEqual([d.files[d.fi].path]);
    for (const at of [700, 860, 1147, 860]) await resize(at);
    key("\\", { platform: true });
    await show();
    expect([w.saved["pr-review.viewed"], view.viewedOf(view.cur, d)]).toEqual([saved, { viewed: 1, of: 2 }]);
  });
});
