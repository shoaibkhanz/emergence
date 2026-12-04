// The Git log's ↑ ↓ follow where the keys are: the commit list, or the picked commit's files once one of them is
// clicked (ruling 152) or Enter is pressed on the commit. Through the real init() and render(), with stand-in Git
// (log-live-setup.js).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, hold, begin, end } from "./changes-setup.js";
import { byId, calls, inside, val } from "../sidebar-setup.js";
import { draw, key } from "./tabs-setup.js";
import { ID, commits, patch, goLog, show, press, pick } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

// ID(2)'s changes: a.js, b.js and c.js, in that tree order.
const THREE = patch("x") + patch("y").replaceAll("a.js", "b.js") + patch("z").replaceAll("a.js", "c.js");
async function open(more) {
  await goLog(more);
  w.logGit = { diff: THREE };
  await pick("log");
}
const panel = (width) => open({ saved: {}, width });
const win = (width) => open({ window: true, saved: { "pr-review.wsize": [width, 800] } });
const click = async (oid) => { val(byId(draw(), "log-rows"), "on_item_click")(oid, cx); await show(); };
const file = () => view.logDiff.cur?.diffs.get("log").fi;
const at = () => [view.log.picked, file()];
const keys = (...ks) => ks.map((k) => [k, key(k), ...at()]);

test.each([[1147, "beside"], [860, "over"], [1300, "three"], [1000, "two"]])("at %i (%s): with a file clicked, ↓ ↑ move the file and never the commit; ↑ at the first stays; Esc, then ↓ moves the commit", async (width, layout) => {
  await (layout === "beside" || layout === "over" ? panel(width) : win(width));
  await click(ID(2));
  await press("tree-0");
  expect([view.logLayout(), ...at()]).toEqual([layout, ID(2), 0]);
  expect(keys("down", "down", "down", "up", "up", "up")).toEqual([["down", true, ID(2), 1], ["down", true, ID(2), 2], ["down", true, ID(2), 2],
    ["up", true, ID(2), 1], ["up", true, ID(2), 0], ["up", true, ID(2), 0]]);
  expect(keys("left", "right")).toEqual([["left", false, ID(2), 0], ["right", false, ID(2), 0]]);
  expect([key("escape"), key("down"), view.log.picked]).toEqual([true, true, ID(3)]);
});

test.each([[1147, "beside"], [860, "over"], [1300, "three"], [1000, "two"]])("at %i (%s): Enter on a commit gives its files the keys: ↓ ↑ move the file and never the commit; Esc, then ↓ moves the commit", async (width, layout) => {
  await (layout === "beside" || layout === "over" ? panel(width) : win(width));
  expect([key("down"), view.log.picked]).toEqual([true, ID(2)]);
  await show();
  expect([key("enter"), view.logLayout(), ...at()]).toEqual([true, layout, ID(2), 0]);
  expect(keys("down", "down", "up", "left", "right")).toEqual([["down", true, ID(2), 1], ["down", true, ID(2), 2], ["up", true, ID(2), 1],
    ["left", false, ID(2), 1], ["right", false, ID(2), 1]]);
  expect(keys("enter")).toEqual([["enter", false, ID(2), 1]]); // the diff already shows
  expect([key("escape"), key("down"), view.log.picked]).toEqual([true, true, ID(3)]);
});

test("Enter on the commit the log picked by itself opens its details and gives its files the keys, in one press", async () => {
  await panel(1147);
  expect([view.log.picked, view.detailWanted()]).toEqual([ID(1), null]);
  expect(key("enter")).toBe(true);
  await show();
  expect([view.detailWanted()?.row.oid, ...keys("down")]).toEqual([ID(1), ["down", true, ID(1), 1]]);
});

test("Enter while the commit's details load takes the keys: its files have them once they arrive", async () => {
  await panel(1147);
  const gate = hold();
  w.logHold = (name) => (name === "holding" ? gate : undefined);
  key("down");
  await show();
  expect([view.logDiff.cur, key("enter"), view.logInFiles()]).toEqual([null, true, true]);
  w.logHold = null;
  gate.answer();
  await show();
  expect(keys("down")).toEqual([["down", true, ID(2), 1]]);
});

test("Enter while the commit's details load, and they say no files: the keys go back to the list, ↓ moves the commit", async () => {
  await goLog({ saved: {}, width: 1147 });
  w.logGit = { diff: "" };
  await pick("log");
  const gate = hold();
  w.logHold = (name) => (name === "holding" ? gate : undefined);
  key("down");
  await show();
  expect([view.logDiff.cur, key("enter"), view.logInFiles()]).toEqual([null, true, true]);
  w.logHold = null;
  gate.answer();
  await show();
  expect([view.detailShown()?.got, view.logInFiles(), key("down"), view.log.picked]).toEqual([{ say: "No changes" }, false, true, ID(3)]);
});

test("Enter on a commit whose details have no files isn't used: ↓ still moves the commit", async () => {
  await goLog({ saved: {}, width: 1147 });
  w.logGit = { diff: "" };
  await pick("log");
  key("down");
  await show();
  expect(view.detailShown()?.got).toEqual({ say: "No changes" });
  expect([key("enter"), key("down"), view.log.picked]).toEqual([false, true, ID(3)]);
});

test("Enter on a commit the log picked by itself, whose details have already said no files: they open, and ↓ still moves the commit", async () => {
  await goLog({ saved: {}, width: 1147 });
  w.logGit = { diff: "" };
  await pick("log");
  key("down");
  await show();
  view.logGoTo(ID(9), cx); // not listed: ID(2) stays picked, but no longer by a person
  await show();
  expect([view.log.picked, view.detailWanted()]).toEqual([ID(2), null]);
  expect([key("enter"), view.detailShown()?.got, key("down"), view.log.picked]).toEqual([true, { say: "No changes" }, true, ID(3)]);
});

test("with the keys in a commit's files, a Refresh that drops it gives them back to the list: ↓ ↓ move two commits", async () => {
  await panel(1147);
  await click(ID(2));
  await press("tree-0");
  w.logGit = { ...w.logGit, log: commits(3, 4) };
  view.refreshLog(cx);
  await show();
  expect(view.log.picked).toBe(ID(4));
  key("down");
  await show();
  expect([key("down"), view.log.picked]).toEqual([true, ID(6)]);
});

test("Enter swaps which of the commit row and its file shows the keys", async () => {
  await panel(1147);
  await click(ID(2));
  expect([rowBg(), fileBg(0)]).toEqual(["SELECTED", "HOVER"]);
  key("enter");
  await show();
  expect([rowBg(), fileBg(0)]).toEqual(["HOVER", "SELECTED"]);
});

test("a click on a commit row gives the keys back to the list: ↓ then moves the commit", async () => {
  await win(1300);
  await click(ID(2));
  await press("tree-1");
  expect(keys("down")).toEqual([["down", true, ID(2), 2]]);
  await click(ID(1));
  expect([key("down"), view.log.picked]).toEqual([true, ID(2)]);
});

test("a click on a line of the file's diff gives the keys to the files too", async () => {
  await panel(1147);
  await click(ID(2));
  calls(byId(byId(draw(), "log-file"), "r-0-1"), "on_mouse_down").at(-1)[2]({ modifiers: {} }, cx);
  await show();
  expect(keys("down")).toEqual([["down", true, ID(2), 1]]);
});

test("/ still opens the search box while the files have the keys", async () => {
  await panel(1147);
  await click(ID(2));
  await press("tree-0");
  expect([key("/"), view.logUi.searching]).toEqual([true, true]);
});

test.each([["panel", () => panel(470)], ["window", () => win(700)]])("under 760 (%s): a commit's files have the keys at its levels: ↓ highlights, Enter opens, ↓ moves the file; Esc twice, then ↓ moves the commit", async (_where, opening) => {
  await opening();
  await click(ID(2));
  expect([view.logLayout(), ...keys("down")]).toEqual(["commit", ["down", true, ID(2), 1]]);
  expect([key("enter"), view.logLayout(), ...at()]).toEqual([true, "file", ID(2), 1]);
  expect(keys("down", "down", "up")).toEqual([["down", true, ID(2), 2], ["down", true, ID(2), 2], ["up", true, ID(2), 1]]);
  expect([key("escape"), view.logLayout(), key("escape"), view.logLayout()]).toEqual([true, "commit", true, "list"]);
  expect([key("down"), view.log.picked]).toEqual([true, ID(3)]);
});

// The part with the keys has the selected colour; the other's pick has the hover colour, as the PR list's cursor does.
const T = new Proxy({ selected: "SELECTED", hover: "HOVER" }, { get: (o, k) => o[k] ?? "#808080" });
const rowBg = () => {
  const row = inside(byId(view.logList(T, view.log, new Map()), "log-rows"))[1]; // ID(2)'s
  return calls(row, "bg").map(([, c]) => c).at(-1);
};
const fileBg = (fi) => {
  const s = view.logDiff.cur, el = byId(view.logDiff.treeColumn(T, s, s.diffs.get("log"), true), `tree-${fi}`);
  return calls(el, "bg").map(([, c]) => c).at(-1);
};

test("the picked commit row and the picked file show which has the keys", async () => {
  await panel(1147);
  await click(ID(2));
  expect([rowBg(), fileBg(0)]).toEqual(["SELECTED", "HOVER"]);
  await press("tree-1");
  expect([rowBg(), fileBg(1)]).toEqual(["HOVER", "SELECTED"]);
  key("escape");
  await show();
  expect([rowBg(), fileBg(1)]).toEqual(["SELECTED", "HOVER"]);
});
