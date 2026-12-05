// The context meter drawn (ctx-meter.js says what): `rows` rows (2) of `cols` columns of dots (3 px, 2 apart), filled
// column by column from the left; a 1 px line before column s.line, where it compacts. Lit dots take the level's ink,
// as the status bar's CPU does; unlit ones are `input`, at 60% past the line.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

export function ctxDots(t, s, cols, { rows = 2, size = 3, gap = 2 } = {}) {
  const ink = { ok: t.muted, warn: t.working, near: t.accent, crit: t.blocked, off: t.dim }[s.level];
  const dot = (i, past) => div().size(size).rounded(size / 2).bg(i < s.lit ? ink : t.input).when(past && i >= s.lit, (el) => el.opacity(0.6));
  return h_flex().gap(gap).items_center().children(Array.from({ length: cols }, (_, col) => [
    ...(col === s.line ? [div().flex_none().w(1).h(rows * (size + gap) + 2).mx(2).bg(t.foreground)] : []),
    v_flex().gap(gap).children(Array.from({ length: rows }, (_, row) => dot(col * rows + row, s.line != null && col >= s.line)))]).flat());
}
