// Two choices drawn as what they change: Background as a picture of each pattern, and a strength as a slider. The keys
// (←/→) and what's saved are main.js's, as for every other choice.

import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { backdrop } from "./backdrop.js"; // shared/backdrop.js: the patterns themselves

const TILE = { w: 128, h: 80 }, CARD = { x: 40, y: 26, w: 48, h: 28 }; // the card some patterns gather round, not drawn
const INK = 0.35, STEP = 28;
const paths = new Map(); // pattern -> its layers' paths, built once

const alpha = (c, a) => c.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
function pathsOf(style) {
  if (!paths.has(style)) paths.set(style, backdrop(style, TILE.w, TILE.h, 0.61, 21, 15, [CARD], undefined, false, true).layers.map((l) => {
    let p = l.stroke ? PathBuilder.stroke(l.stroke) : PathBuilder.fill();
    for (const [x1, y1, x2, y2] of l.segs ?? []) p = p.move_to(x1, y1).line_to(x2, y2);
    for (const q of l.polys ?? []) p = p.add_polygon(q, true);
    return { path: p.build(), alpha: l.alpha, off: l.off ?? [0, 0], any: Boolean(l.segs?.length || l.polys?.length) };
  }));
  return paths.get(style);
}

// pick(option, cx): a click on one.
export function swatches(t, r, pick) {
  return h_flex().w_full().flex_wrap().gap(12).px(8).pt(6).pb(8).children(r.options.map((o) => {
    const on = o.value === r.value;
    return v_flex().id(`es-c-${r.id}-${o.value}`).gap(6).flex_none().cursor_pointer().role("button").accessibility_label(o.label).on_click((_e, cx) => pick(o, cx))
      .child(div().w(TILE.w).h(TILE.h).relative().overflow_hidden().rounded(8).bg(t.background).border(1).border_color(on ? t.accent : t.input).hover((s) => s.border_color(on ? t.accent : t.muted))
        .children(pathsOf(o.value).filter((l) => l.any).map((l) => div().absolute().left(l.off[0]).top(l.off[1]).w(TILE.w + 400).h(TILE.h + 400)
          .child(window.paint_path(l.path, alpha(t.foreground, INK * l.alpha))))))
      .child(div().text_size(12).text_color(on ? t.foreground : t.muted).child(o.label));
  }));
}

export function slider(t, r, pick) {
  const at = r.options.findIndex((o) => o.value === r.value), n = r.options.length, x = STEP / 2 + Math.max(0, at) * STEP;
  return h_flex().flex_none().gap(12).items_center()
    .child(div().relative().w(n * STEP).h(24)
      .child(div().absolute().left(STEP / 2).top(10).w((n - 1) * STEP).h(4).rounded(2).bg(t.input))
      .child(div().absolute().left(STEP / 2).top(10).w(x - STEP / 2).h(4).rounded(2).bg(t.accent))
      .child(div().absolute().left(x - 7).top(5).w(14).h(14).rounded(7).bg(t.accent))
      .child(h_flex().absolute().left(0).top(0).children(r.options.map((o) => div().id(`es-c-${r.id}-${o.value}`).w(STEP).h(24).cursor_pointer()
        .tooltip(o.label).on_click((_e, cx) => pick(o, cx))))))
    .child(div().w(34).text_right().text_size(12).text_color(t.foreground).child(r.options[at]?.label ?? ""));
}
