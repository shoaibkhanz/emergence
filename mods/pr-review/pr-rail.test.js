// The PR list beside an open PR follows the panel's width (from 1040 there's room for the list, the files and the diff)
// until ⌘\ or its button is pressed, then the press. Through the real init() and render() (tabs-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, val } from "../sidebar-setup.js";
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

  test("a PR at 860: the files beside the diff, the list hidden; ⌘\\ shows it, the files above the diff once there's no room beside it", async () => {
    await opened(860);
    expect([view.side(), parts()]).toEqual([true, [false, true, true]]);
    expect(key("\\", { platform: true })).toBe(true);
    await show();
    expect([view.railOn(), view.side(), parts()]).toEqual([true, true, [true, true, true]]);
    await resize(800);
    expect([view.side(), parts()]).toEqual([false, [true, true, true]]);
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

  test("from 1040, list, files and diff, as before; under 760 the files and the diff; under 380 one at a time", async () => {
    await opened(1147);
    expect(parts()).toEqual([true, true, true]);
    await resize(1040);
    expect(parts()).toEqual([true, true, true]);
    await resize(700);
    expect(parts()).toEqual([false, true, true]);
    await resize(340);
    expect(parts()).toEqual([false, true, false]);
  });

  test("Browse pull requests: a column where there's room, else the list alone, where Esc goes back to the PR", async () => {
    await opened(860);
    await press("rail-toggle");
    expect(parts()).toEqual([true, true, true]);
    await resize(700);
    await press("pr-back");
    expect([view.cur.entry, parts()]).toEqual([null, [true, false, false]]);
    expect([key("escape"), view.cur.entry, parts()]).toEqual([true, 7, [false, true, true]]);
    key("escape"); // out of the PR, not from Browse: Esc doesn't go back in
    expect([view.cur.entry, key("escape"), view.cur.entry]).toEqual([null, false, null]);
  });

  test("Esc on the list alone goes back to the PR, with what you had written and selected there", async () => {
    await opened(700);
    view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
    view.composer.type("half a comment");
    await show();
    await press("pr-back");
    key("escape");
    await show();
    expect([view.cur.entry, view.cur.sel, view.composer.value()]).toEqual([7, { fi: 0, anchor: 1, focus: 2 }, "half a comment"]);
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

  test.each([["under 760 with a PR open", 700, true], ["at 860 with no PR open", 860, false]])("⌘\\ %s does nothing, and the list still follows the width", async (_where, width, pr) => {
    await (pr ? opened(width) : go({ width }));
    expect([key("\\", { platform: true }), view.railOpen]).toEqual([false, null]);
    if (!pr) await press("rail-1");
    for (const [at, on] of [[860, false], [1147, true], [860, false]]) {
      await resize(at);
      expect([at, view.railOn(), has("rail-1")]).toEqual([at, on, on]);
    }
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

  test.each([["Esc, Esc at 860", 860], ["Back under 760", 700]])("%s to the list, then the same PR: what's unsent stays; another PR drops it", async (_how, width) => {
    await opened(width);
    await press("talk-toggle");
    view.talkBox.set_value("half a note");
    view.composer.set_value("half a comment");
    view.tag = "nit";
    const leave = async () => { if (width < 760) await press("pr-back"); else { key("escape"); key("escape"); await show(); } };
    const unsent = () => [view.cur.entry, view.talkBox.value(), view.composer.value(), view.tag];
    await leave();
    expect(unsent()).toEqual([null, "half a note", "half a comment", "nit"]);
    await press("rail-1");
    expect(unsent()).toEqual([7, "half a note", "half a comment", "nit"]);
    await leave();
    await press("rail-2");
    expect(unsent()).toEqual([8, "", "", null]);
    await leave();
    await press("rail-1"); // the PR left was 8
    expect(unsent()).toEqual([7, "", "", null]);
  });

  test("Enter on the list at 860 opens the PR with its files beside the diff", async () => {
    await go({ width: 860 });
    key("down");
    key("enter");
    await show();
    expect([view.cur.entry, parts()]).toEqual([7, [false, true, true]]);
  });
});

describe("the search box when the list stops showing", () => {
  // The panel's size, as Herdr's layout tells it; and the caret in the search box, as Herdr can say (inSearch).
  const sized = (width) => val(byId(draw(), "pr-review"), "on_size_change")({ width, height: 900 }, cx);
  const searching = () => {
    const gave = { n: 0 };
    view.handle.focus = () => { gave.n++; };
    view.search.focus();
    view.search.emit("focus");
    return gave;
  };

  test("a PR open at Full size, the caret in the search box: under 1040 the view takes the keyboard back", async () => {
    await opened(1147);
    const gave = searching();
    sized(1100);
    expect([has("pr-search"), view.inSearch, gave.n]).toEqual([true, true, 0]);
    sized(1000);
    expect([view.width, has("pr-search"), view.inSearch, gave.n]).toEqual([1000, false, false, 1]);
  });

  test("no PR open: the list shows at any width, and the search box keeps the keyboard", async () => {
    await go({ width: 1147 });
    const gave = searching();
    for (const width of [1000, 700]) sized(width);
    expect([has("pr-search"), view.inSearch, gave.n]).toEqual([true, true, 0]);
  });

  test.each([[860, false, 1], [700, false, 1], [1147, true, 0]])("Enter in the search box at %i opens the PR: the search box keeps the keyboard %p", async (width, kept, n) => {
    await go({ width });
    const gave = searching();
    key("down");
    key("enter");
    await show();
    expect([view.cur.entry, has("pr-search"), view.inSearch, gave.n]).toEqual([7, kept, kept, n]);
  });
});

describe("Viewed ticks", () => {
  test.each([340, 700, 860, 1147])("ticked at %i: saved once, and no switch of width or list writes to it", async (width) => {
    await opened(width);
    if (width < 380) { key("enter"); await show(); } // narrow: the file, from the PR's list
    await press("file-viewed");
    const saved = structuredClone(w.saved["pr-review.viewed"]), d = view.cur.diffs.get(7);
    expect(Object.keys(Object.values(saved)[0].files)).toEqual([d.files[d.fi].path]);
    for (const at of [340, 700, 860, 1147, 860]) await resize(at);
    key("\\", { platform: true });
    await show();
    expect([w.saved["pr-review.viewed"], view.viewedOf(view.cur, d)]).toEqual([saved, { viewed: 1, of: 2 }]);
  });
});
