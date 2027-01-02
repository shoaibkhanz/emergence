// The horizontal bars in cards and panels, thin as the context's line (ctx-bar.js): an amount is a 2px line; one split
// into parts is 4px, so their colours can be told apart. Give it its width: .flex_1() or .w(px).
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { div } from "gpui-kit";

const LINE = 2;
export const PARTS = 4;

// share: 0-1, never drawn past the end, and an amount above none is always seen. track: the rest of the line, drawn too.
export const thinBar = (t, share, ink, { track = false } = {}) => div().h(LINE).rounded(LINE / 2).when(track, (el) => el.bg(t.input))
  .child(div().h(LINE).rounded(LINE / 2).bg(ink).min_w(share > 0 ? LINE : 0).w(`${Math.max(0, Math.min(1, share)) * 100}%`));
