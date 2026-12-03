// Side by side only where the diff has room: in a panel, 800 px measured (44 characters a side), the panel not narrow
// and the setting on. Unmeasured, on the first draw, counts as wide. A window has room at any width, as in v0.3.0. Through the real init() and render() (tabs-setup.js says how).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { all, byId, val } from "../sidebar-setup.js";
import { ONE_COMMIT, go, draw, show, press, key } from "./tabs-setup.js";

beforeEach(begin);
afterEach(end);

const SPLIT = { "pr-review.split": true };
// PR 7 at that width, its list held open (⌘\ twice) and its first file shown.
async function opened(width, saved = SPLIT) {
  await go({ width, saved, gh: ONE_COMMIT });
  await press("rail-1");
  for (let i = 0; i < 2; i++) key("\\", { platform: true });
  view.diffH = 2000;
  await show();
}
// The diff measured at that width, as Herdr's layout tells it.
const measure = async (width) => { val(byId(draw(), "diff"), "on_size_change")({ width, height: 2000 }, cx); await show(); };
// Side by side draws pairs (p-…), unified draws rows (r-…); and whether the toggle shows.
const looks = () => {
  const ids = all(draw()).map((el) => val(el, "id")).filter((id) => typeof id === "string");
  return { pairs: ids.some((id) => /^p-0-/.test(id)), toggle: ids.includes("split") };
};

test.each([[undefined, true], [799, false], [800, true], [1200, true]])("the setting on, the diff at %p px: side by side %p", async (width, on) => {
  await opened(1400);
  if (width !== undefined) await measure(width);
  expect([view.diffW, view.splitOn(), looks()]).toEqual([width, on, { pairs: on, toggle: on }]);
});

test("the setting off: unified at any width, and the toggle shows where there's room", async () => {
  await opened(1400, {});
  await measure(1200);
  expect([view.splitOn(), looks()]).toEqual([false, { pairs: false, toggle: true }]);
  await measure(799);
  expect(looks()).toEqual({ pairs: false, toggle: false });
});

test("a PR at 860 with the setting on and its list open draws single rows, with no toggle", async () => {
  await opened(860);
  await measure(578); // 860, less the list's 281 and the border
  expect([byId(draw(), "r-0-1") !== undefined, looks()]).toEqual([true, { pairs: false, toggle: false }]);
});

test("a window keeps v0.3.0's rule: a 546 px diff stays side by side with the setting on, and has the toggle", async () => {
  await go({ window: true, saved: { ...SPLIT, "pr-review.wsize": [1354, 800] }, gh: ONE_COMMIT });
  await press("rail-1");
  view.diffH = 2000;
  await measure(546);
  expect([view.diffW, view.splitOn(), looks()]).toEqual([546, true, { pairs: true, toggle: true }]);
});

test("a resize across 800 lays the diff out again; a Viewed tick and lines selected with a comment stay", async () => {
  await opened(1400);
  await measure(900);
  await press("file-viewed");
  view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
  view.composer.focus(); // as a selection made with the pointer does (mouseUp)
  view.composer.type("half a comment");
  await show();
  const kept = () => structuredClone([view.cur.entry, view.cur.sel, view.composer.value(), w.saved["pr-review.viewed"] ?? null]);
  const was = kept(), drawn = () => [Boolean(byId(draw(), "composer")), val(byId(draw(), "file-viewed"), "tooltip").startsWith("Viewed:")];
  expect([looks().pairs, was[3] !== null, drawn()]).toEqual([true, true, [true, true]]);
  for (const [width, pairs] of [[799, false], [900, true], [700, false]]) {
    await measure(width);
    expect([width, looks().pairs, kept(), drawn()]).toEqual([width, pairs, was, [true, true]]);
  }
});
