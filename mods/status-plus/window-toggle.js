// A bar item opens its window and closes it too: pressed again while the window shows what it would open, it does what
// Esc does (the window's close hook runs, so the keyboard goes back). The window says what it shows; the bar asks.
// (A window opened by mod.open needs none of this: Herdr closes it on a second one.)
import { closeOverlay, props, setShared, shared } from "herdr";

const name = (key) => `window.${key}`;

// In the window's init. key: the overlay's; what: which of its things it shows; now(what) when it turns to another;
// gone() in its close hook, which leaves one that took its place alone.
export function showing(key, what) {
  const overlay = props()?.overlay, now = (what) => setShared(name(key), { overlay, what });
  now(what);
  return { now, gone: () => { if (shared(name(key))?.overlay === overlay) setShared(name(key), null); } };
}

export function toggleWindow(key, what, open) {
  const up = shared(name(key));
  if (up?.what === what) closeOverlay(up.overlay);
  else open();
}

// In the bar's init: a restart or a layout switch closes windows, and not every one gets to say so.
export const forgetWindows = (...keys) => keys.forEach((key) => { if (shared(name(key))) setShared(name(key), null); });
