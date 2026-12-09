// Sizing a popup or window to Herdr's window. GPUI's viewport is in screen pixels, a mod's sizes are zoomed by Herdr
// (settings().zoom), so the window in a mod's own pixels is the viewport over the zoom. Used by Jump (⌘E's popup).
import { settings } from "herdr";

// Herdr's window in a mod's own pixels; unbounded where there is no window (herdr-app check, tests).
export const windowSize = () => {
  const v = globalThis.window?.viewport_size?.(), z = settings()?.zoom ?? 1;
  return v ? { width: v.width / z, height: v.height / z } : { width: Infinity, height: Infinity };
};

// At most `most` px and at most `share` (0–1) of the window, on each side: { width, height } in px.
export const fitWindow = (most, share, size = windowSize()) => ({
  width: Math.round(Math.min(most.width, size.width * share.width)),
  height: Math.round(Math.min(most.height, size.height * share.height)),
});
