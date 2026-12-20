// The ⓘ beside a figure: pressed, a card says what the figure means, how it's worked out, the same sum with the figures
// on screen now, and where they come from (RECIPE "Info cards"). Copied into each mod that has an info-dot.js by
// scripts/sync-shared.sh; the words live in each mod's metric-info.js, next to the code that does the sum.
//
//   infoDot(t, { mod: "usage", id: "cost", info: { title, means, formula, now, notes }, open: this.info === "cost",
//     onOpen: (open, cx) => { this.info = open ? "cost" : null; cx.notify(); } })
//
// means: one or two plain sentences. formula: a string, or several for several sums. now: the formula with today's
// figures (optional). notes: what can surprise, then the source, each one line of thought.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";

export const INFO_W = 320;
const list = (x) => [x].flat().filter(Boolean);

export function infoCard(t, { title, means, formula, now, notes }) {
  return v_flex().w(INFO_W).p(16).gap(10).rounded(10).bg(t.popover).border_1().border_color(t.border).shadow_lg()
    .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
    .child(div().text_size(12).text_color(t.muted).child(means))
    .child(v_flex().px(10).py(8).gap(4).rounded(6).bg(t.surface).border_1().border_color(t.border).text_size(12)
      .children(list(formula).map((line) => div().text_color(t.foreground).child(line)))
      .children(list(now).map((line) => div().text_color(t.muted).child(line))))
    .children(list(notes).map((line) => div().text_size(11).text_color(t.dim).child(line)));
}

// A 20px target around a 13px mark, so a small sign is still easy to press. The wrapper keeps the press: a window drags
// on any press it isn't told to leave.
export function infoDot(t, { mod, id, info, open, onOpen, anchor = "top_left" }) {
  const mark = h_flex().id(`info-${id}`).size(20).flex_none().items_center().justify_center().rounded(5).cursor_pointer()
    .text_color(open ? t.foreground : t.dim).when(open, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .accessibility_label(`How ${info.title} is worked out`)
    .child(svg(`mods/${mod}/info.svg`).size(13));
  return div().flex_none().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(Popover.new(`info-pop-${id}`).anchor(anchor).open(open).on_open_change(onOpen).trigger(mark).content(infoCard(t, info)));
}
