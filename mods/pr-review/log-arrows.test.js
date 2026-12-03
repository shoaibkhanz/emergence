// The Git log's ↑ ↓ follow where the keys are: the commit list, or the picked commit's files once one of them is
// clicked (ruling 152). Through the real init() and render(), with stand-in Git (log-live-setup.js).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, calls, inside, val } from "../sidebar-setup.js";
import { draw, key } from "./tabs-setup.js";
import { ID, patch, goLog, show, press, pick } from "./log-live-setup.js";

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

test.each([["panel", () => panel(700)], ["window", () => win(700)]])("under 760 (%s): a commit's files have the keys at its levels: ↓ highlights, Enter opens, ↓ moves the file; Esc twice, then ↓ moves the commit", async (_where, opening) => {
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
