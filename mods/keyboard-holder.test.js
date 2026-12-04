// shared/keyboard.js's real holder, with stand-ins for Herdr's modules (mods/stand-ins.js) and a timer we run by hand:
// a sidebar list given the keyboard by a fresh `opened` (tabs-plus showed the sidebar) must not take it from a dialog.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand, initCx } from "./stand-ins.js";
import { OVER } from "../shared/keyboard-lib.js";
const { holder } = await import("../shared/keyboard.js");

let saved, timers, focused;
const cx = { timer: { after: (ms, fn) => timers.push({ ms, fn }) } };
const cx2 = { notify() {} };
const fire = () => timers.splice(0).forEach((t) => t.fn(cx2));
const open = (id) => { saved["emergence.opened"] = { id, at: Date.now() }; };
const dialog = (isOpen, at = (saved[OVER]?.at ?? 0) + 1) => { saved[OVER] = { at, open: isOpen, ...(isOpen ? {} : { went: false }) }; };
const make = (panel) => holder({ id: "spaces-plus", panel, focus: () => { focused++; }, held: () => false });
const START = Date.now();
const clock = (ms) => setSystemTime(START + ms); // what Date.now() answers, here and in the holder, until afterEach
// As seen live: the shortcuts list is open, ⌘B shows the sidebar (showSidebar's two writes), and the list is drawn.
const shownUnderDialog = () => {
  const kb = make(false);
  clock(1000); dialog(true, Date.now());
  clock(2000); saved["sidebar.shown"] = Date.now(); open("spaces-plus");
  clock(2016); kb.tick(cx);
  return kb;
};

beforeEach(() => {
  saved = {}; timers = []; focused = 0;
  stand.herdr = { shared: (k) => saved[k] };
});
afterEach(() => { setSystemTime(); });

test("a list shown with a dialog already open asks after 50 ms, and doesn't take the keyboard", () => {
  shownUnderDialog();
  expect(timers.map((t) => t.ms)).toEqual([50]);
  clock(2066); fire();
  expect(focused).toBe(0);
});
test("and still doesn't when that dialog closes, with no new opened", () => {
  const kb = shownUnderDialog();
  clock(2066); fire();
  clock(3000); dialog(false, Date.now()); // opened is still fresh
  clock(3016); kb.tick(cx);
  for (let ms = 3116; timers.length && ms < 4000; ms += 100) { clock(ms); fire(); } // one timer may queue another
  expect(focused).toBe(0);
  expect(timers).toEqual([]);
});
test("a dialog that opens during the 50 ms is seen too", () => {
  const kb = make(false);
  open("spaces-plus"); kb.tick(cx);
  expect(focused).toBe(0);
  dialog(true); fire();
  expect(focused).toBe(0);
});
test("with no dialog, the list takes the keyboard once", () => {
  const kb = make(false);
  open("spaces-plus"); kb.tick(cx); fire(); kb.tick(cx); fire();
  expect(focused).toBe(1);
});
test("a panel with a dialog open still gets the keyboard, as today", () => {
  const kb = make(true);
  open("spaces-plus"); kb.tick(cx);
  dialog(true); fire();
  expect(focused).toBe(1);
});

// Given its focus handle and cx, a panel's holder runs the 250 ms ring check itself: a redraw only when the keyboard
// moved since the last draw, and only while the panel shows (a hidden copy isn't drawn, so it would ask forever).
describe("a panel's ring check", () => {
  const panel = (cx, shown) => holder({ id: "graph", panel: true, handle: cx.focus_handle(), shown }, cx);
  const checks = (cx, n = 8) => { for (let i = 0; i < n; i++) cx.every(250); }; // 2 s
  test("hidden after a draw that held the keyboard, which then went: no redraw", () => {
    const cx = initCx();
    let on = true;
    const kb = panel(cx, () => on);
    cx.focus = true; kb.tick(cx);
    on = false; cx.focus = false;
    checks(cx);
    expect(cx.notified).toBe(0);
  });
  test("shown, the keyboard arriving asks for one redraw, and once drawn no more", () => {
    const cx = initCx(), kb = panel(cx, () => true);
    kb.tick(cx);
    cx.focus = true; cx.every(250);
    expect(cx.notified).toBe(1);
    kb.tick(cx);
    checks(cx);
    expect(cx.notified).toBe(1);
  });
  test("with nothing changed, it never asks whether it shows", () => {
    const cx = initCx();
    let asked = 0;
    const kb = panel(cx, () => { asked++; return true; });
    kb.tick(cx); asked = 0;
    checks(cx);
    expect([asked, cx.notified]).toEqual([0, 0]);
  });
  test("focus and held come from the handle", () => {
    let focused = 0;
    const kb = holder({ id: "graph", panel: true, handle: { is_focused: () => false, focus: () => { focused++; } } });
    kb.command("focus");
    expect(focused).toBe(1);
  });
  test("without a handle, no check starts", () => {
    const cx = initCx();
    holder({ id: "graph", panel: true, focus() {}, held: () => false }, cx);
    expect(cx.timers).toEqual([]);
  });
});
