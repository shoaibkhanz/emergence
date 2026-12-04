// The Git log in a panel drills down only under 480 px (LOG_NARROW), not under Pull requests' and Changes' 760; and a
// panel made 480 or wider again undoes the drill-down. Through the real init() and render(), with stand-in Git.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, val } from "../sidebar-setup.js";
import { draw, key } from "./tabs-setup.js";
import { ID, patch, goLog, show, press, pick } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

// ID(2)'s changes: a.js, b.js and c.js, in that tree order.
const THREE = patch("x") + patch("y").replaceAll("a.js", "b.js") + patch("z").replaceAll("a.js", "c.js");
async function panel(width) {
  await goLog({ saved: {}, width });
  w.logGit = { diff: THREE };
  await pick("log");
}
const click = async (oid) => { val(byId(draw(), "log-rows"), "on_item_click")(oid, cx); await show(); };
const resize = async (width) => { val(byId(draw(), "pr-review"), "on_size_change")({ width }, cx); await show(); };
const file = () => view.logDiff.cur?.diffs.get("log").fi;
// The layout, the picked commit, whether the log's list and the back arrow are drawn, and whether the files have the keys.
const state = () => [view.logLayout(), view.log.picked, Boolean(byId(draw(), "log-rows")), Boolean(byId(draw(), "log-back")), view.logInFiles()];

test.each([[1100, "beside"], [1099, "over"], [760, "over"], [600, "over"], [480, "over"], [479, "commit"], [470, "commit"]])(
  "the panel at %i with a commit picked: %s", async (width, layout) => {
    await panel(width);
    await click(ID(2));
    expect(view.logLayout()).toBe(layout);
  });

test("at 600 the log is over the commit with its tree, with no back arrow; Pull requests and Changes still read it as narrow", async () => {
  await panel(600);
  await click(ID(2));
  expect([...state(), Boolean(byId(draw(), "log-detail")), Boolean(byId(draw(), "files")), view.narrow]).toEqual(["over", ID(2), true, false, false, true, true, true]);
});

test("at 600 a commit with several files draws its file list beside the diff; at 470 the drill-down shows them alone, then the file alone", async () => {
  await panel(600);
  await click(ID(2));
  const detail = byId(draw(), "log-detail");
  expect([Boolean(byId(detail, "files")), Boolean(byId(detail, "diff"))]).toEqual([true, true]);
  await resize(470);
  expect([Boolean(byId(draw(), "files")), Boolean(byId(draw(), "diff"))]).toEqual([true, false]);
  await press("tree-1");
  expect([Boolean(byId(draw(), "files")), Boolean(byId(draw(), "diff"))]).toEqual([false, true]);
});

test("a drag across 760 (900, 700, 900) never drills down: the commit stays picked and the log on screen", async () => {
  await panel(900);
  await click(ID(2));
  const seen = [state()];
  await resize(700);
  seen.push(state());
  await resize(900);
  seen.push(state());
  expect(seen).toEqual([["over", ID(2), true, false, false], ["over", ID(2), true, false, false], ["over", ID(2), true, false, false]]);
});

test("across 480 (600, 470, 600): it drills down to the commit, then wider shows the log over it again with the list's keys; narrower drills back", async () => {
  await panel(600);
  await click(ID(2));
  await resize(470);
  expect(state()).toEqual(["commit", ID(2), false, true, true]);
  await resize(600);
  expect(state()).toEqual(["over", ID(2), true, false, false]);
  await resize(470);
  expect(state()).toEqual(["commit", ID(2), false, true, true]); // straight back to it
  await resize(600);
  expect([key("down"), view.log.picked]).toEqual([true, ID(3)]); // the list has the keys
});

test("across 480 after drilling into a file: wider shows the log over the commit, the list has the keys; narrower drills back to the commit", async () => {
  await panel(600);
  await click(ID(2));
  await resize(470);
  await press("tree-1");
  expect([...state(), file()]).toEqual(["file", ID(2), false, true, true, 1]);
  await resize(600);
  expect([...state(), file()]).toEqual(["over", ID(2), true, false, false, 1]);
  await resize(470);
  expect(state()).toEqual(["commit", ID(2), false, true, true]); // the commit, not the file
  await resize(600);
  expect([key("down"), view.log.picked, file()]).toEqual([true, ID(3), undefined]);
});

test("a file picked in the stacked view keeps the keys through a drill-down and back: ↑ ↓ still move the files", async () => {
  await panel(600);
  await click(ID(2));
  await press("tree-0");
  expect(state()).toEqual(["over", ID(2), true, false, true]);
  await resize(470);
  expect(state()).toEqual(["file", ID(2), false, true, true]);
  await resize(600);
  expect([...state(), key("down"), view.log.picked, file()]).toEqual(["over", ID(2), true, false, true, true, ID(2), 1]);
});

test("a stacked-view file left by Back under 480, then another opened there: wider gives the keys to the list", async () => {
  await panel(600);
  await click(ID(2));
  await press("tree-0");
  await resize(470);
  view.key({ key: "escape", modifiers: {} }, cx); // back to the commit
  await show();
  await press("tree-2");
  expect(state()).toEqual(["file", ID(2), false, true, true]);
  await resize(600);
  expect(state()).toEqual(["over", ID(2), true, false, false]);
});

test("backed out to the list under 480, wider keeps the commit picked and the list's keys; narrower shows the list", async () => {
  await panel(470);
  await click(ID(2));
  view.key({ key: "escape", modifiers: {} }, cx);
  await show();
  await resize(600);
  expect(state()).toEqual(["over", ID(2), true, false, false]);
  await resize(470);
  expect(state()).toEqual(["list", ID(2), true, false, false]);
});
