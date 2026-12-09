import { test, expect, afterEach } from "bun:test";
import { stand } from "../mods/stand-ins.js";
const { windowSize, fitWindow } = await import("./window-fit.js"); // after the stand-ins: they are Herdr

const real = globalThis.window;
afterEach(() => { globalThis.window = real; });

test("windowSize: Herdr's window in a mod's own pixels (GPUI's viewport over Herdr's zoom); with no window, unbounded", () => {
  globalThis.window = { viewport_size: () => ({ width: 1200, height: 900 }) };
  stand.herdr.settings = () => ({ zoom: 1.2 });
  expect(windowSize()).toEqual({ width: 1000, height: 750 });
  stand.herdr.settings = () => ({});
  expect(windowSize()).toEqual({ width: 1200, height: 900 }); // no zoom set: 1
  globalThis.window = undefined;
  expect(windowSize()).toEqual({ width: Infinity, height: Infinity }); // herdr-app check, tests
});

test("fitWindow: at most `most` px and at most `share` of the window, each side", () => {
  const most = { width: 880, height: 580 }, share = { width: 0.92, height: 0.88 };
  expect(fitWindow(most, share, { width: 2400, height: 1500 })).toEqual({ width: 880, height: 580 });
  expect(fitWindow(most, share, { width: 700, height: 500 })).toEqual({ width: 644, height: 440 });
  expect(fitWindow(most, share, { width: Infinity, height: Infinity })).toEqual(most);
});
