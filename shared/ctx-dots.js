// The context meter drawn (ctx-meter.js says what): 2 rows of `cols` columns of 3 px dots, filled column by column from
// the left; a 1 px line before column s.line, where it compacts. Lit dots take the level's ink, as the status bar's CPU
// does; unlit ones are `input`, at 60% past the line.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

export function ctxDots(t, s, cols) {
  const ink = { ok: t.muted, warn: t.working, near: t.accent, crit: t.blocked, off: t.dim }[s.level];
  const dot = (i, past) => div().size(3).rounded(1.5).bg(i < s.lit ? ink : t.input).when(past && i >= s.lit, (el) => el.opacity(0.6));
  return h_flex().gap(2).items_center().children(Array.from({ length: cols }, (_, col) => [
    ...(col === s.line ? [div().w(1).h(12).mx(2).bg(t.foreground)] : []),
    v_flex().gap(2).children([0, 1].map((row) => dot(col * 2 + row, s.line != null && col >= s.line)))]).flat());
}
