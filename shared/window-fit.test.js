import { test, expect, afterEach } from "bun:test";
import { stand } from "../mods/stand-ins.js";
const { windowSize, fitWindow, centerAt, zoom } = await import("./window-fit.js"); // after the stand-ins: they are Herdr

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

test("windowSize: a zoom that isn't a positive number counts as 1", () => {
  globalThis.window = { viewport_size: () => ({ width: 1200, height: 900 }) };
  for (const zoom of [0, -1, "x", null]) { stand.herdr.settings = () => ({ zoom }); expect(windowSize()).toEqual({ width: 1200, height: 900 }); }
  stand.herdr.settings = () => undefined;
  expect(windowSize()).toEqual({ width: 1200, height: 900 });
});

test("centerAt: where a window of this size (a mod's px) sits centred, in window pixels; never off the left or top", () => {
  globalThis.window = { viewport_size: () => ({ width: 1200, height: 900 }) };
  stand.herdr.settings = () => ({ zoom: 1.5 });
  expect(centerAt({ width: 600, height: 400 })).toEqual({ x: 150, y: 150 });
  expect(centerAt({ width: 1000, height: 400 })).toEqual({ x: 0, y: 150 }); // wider than the window
  globalThis.window = undefined;
  expect(centerAt({ width: 600, height: 400 })).toBeUndefined(); // no window: Herdr centres it
});

test("zoom: Herdr's zoom for turning window pixels (pointer moves, measured sizes) into a mod's; 1 unless a positive number", () => {
  stand.herdr.settings = () => ({ zoom: 1.2 });
  expect(zoom()).toBe(1.2);
  for (const z of [undefined, 0, -2, "big"]) { stand.herdr.settings = () => ({ zoom: z }); expect(zoom()).toBe(1); }
});
