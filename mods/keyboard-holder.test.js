// shared/keyboard.js's real holder, with stand-ins for Herdr's modules (mods/stand-ins.js) and a timer we run by hand:
// a sidebar list given the keyboard by a fresh `opened` (tabs-plus showed the sidebar) must not take it from a dialog.
import { test, expect, beforeEach } from "bun:test";
import { stand } from "./stand-ins.js";
import { OVER } from "../shared/keyboard-lib.js";
const { holder } = await import("../shared/keyboard.js");

let saved, timers, focused;
const cx = { timer: { after: (ms, fn) => timers.push({ ms, fn }) } };
const cx2 = { notify() {} };
const fire = () => timers.splice(0).forEach((t) => t.fn(cx2));
const open = (id) => { saved["emergence.opened"] = { id, at: Date.now() }; };
const dialog = (isOpen) => { saved[OVER] = { at: (saved[OVER]?.at ?? 0) + 1, open: isOpen, ...(isOpen ? {} : { went: false }) }; };
const make = (panel) => holder({ id: "spaces-plus", panel, focus: () => { focused++; }, held: () => false });

beforeEach(() => {
  saved = {}; timers = []; focused = 0;
  stand.herdr = { shared: (k) => saved[k] };
});

test("a list's fresh opened asks after 50 ms, and with a dialog open then it doesn't take the keyboard", () => {
  const kb = make(false);
  open("spaces-plus"); kb.tick(cx);
  expect(timers.map((t) => t.ms)).toEqual([50]);
  dialog(true);
  fire();
  expect(focused).toBe(0);
});
test("and still doesn't when that dialog closes, with no new opened", () => {
  const kb = make(false);
  open("spaces-plus"); kb.tick(cx);
  dialog(true); fire();
  dialog(false); kb.tick(cx); fire();
  expect(focused).toBe(0);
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
