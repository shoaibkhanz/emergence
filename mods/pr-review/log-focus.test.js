// The log's search box: `searching` follows the box's own focus and blur, not clicks near it. A menu that opens takes
// the keyboard from the box, and Esc on a menu gives it back to the view. Stand-in Git.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { view, cx, begin, end } from "./changes-setup.js";
import { byId, calls } from "../sidebar-setup.js";
import { draw, key } from "./tabs-setup.js";
import { goLog, pick, press } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

let focused;
async function open() {
  await goLog();
  await pick("log");
  focused = 0;
  view.handle = { ...view.handle, focus: () => { focused++; }, is_focused: () => false };
}
// A left press on that element, if it has a handler for one.
const down = (id) => calls(byId(draw(), id), "on_mouse_down").forEach((call) => call.at(-1)({ position: { x: 0, y: 0 }, modifiers: {} }, Object.assign(Object.create(cx), { stop_propagation() {} })));

test("a press on the search box's edge or the list leaves searching as the box's focus says", async () => {
  await open();
  down("log-search");
  expect(view.logUi.searching).toBe(false);
  view.logUi.query.emit("focus");
  expect(view.logUi.searching).toBe(true);
  down("log");
  expect(view.logUi.searching).toBe(true);
  view.logUi.query.emit("blur");
  expect(view.logUi.searching).toBe(false);
});

test("the box taking the keyboard closes a menu", async () => {
  await open();
  await press("log-filter-author");
  view.logUi.query.emit("focus");
  expect([view.logUi.menu, view.logUi.searching]).toEqual([null, true]);
});

test("the Date menu takes the keyboard from the search box, and Esc gives it to the view", async () => {
  await open();
  key("/");
  await press("log-filter-date");
  expect([view.logUi.menu, view.logUi.searching, focused]).toEqual(["date", false, 1]);
  expect([key("escape"), view.logUi.menu, focused]).toEqual([true, null, 2]);
});

test("Esc on a menu with its own box gives the keyboard to the view", async () => {
  await open();
  await press("log-filter-author");
  expect(view.logUi.menuQ.log.at(-1)).toEqual(["focus"]);
  expect([key("escape"), view.logUi.menu, focused]).toEqual([true, null, 1]);
});
