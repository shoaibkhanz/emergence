// A button that opens a menu right under it, over what's there: pick one of a few.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";

const WIDTH = 240, TALL = 300; // px

/** choices: [[name, note beside it]]; chosen: the index of the one that's on; label: "" when there's only room for the arrow. */
export function menu(t, { id, label, tip, open, onOpen, choices, chosen, pick, boxed = false, anchor = "top_left" }) {
  const button = h_flex().id(id).h(boxed ? 28 : 26).max_w(280).px(10).gap(6).items_center().rounded(7).text_size(12).cursor_pointer().tooltip(tip).role("button").accessibility_label(tip)
    .text_color(open || boxed ? t.foreground : t.muted).when(boxed, (el) => el.bg(t.raised).border_1().border_color(t.input)).when(open, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .when(Boolean(label), (el) => el.child(div().min_w(0).truncate().child(label))).child(svg("mods/pr-review/chevron-down.svg").size(12).flex_none().text_color(t.dim));
  const row = ([name, note], i) => h_flex().id(`${id}-${i}`).h(28).px(8).gap(10).flex_none().items_center().rounded(6).cursor_pointer().role("button").text_color(i === chosen ? t.foreground : t.muted)
    .when(i === chosen, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { pick(i); onOpen(false); cx.notify(); })
    .child(div().flex_1().min_w(0).truncate().child(name)).child(div().flex_none().max_w(130).truncate().text_color(t.dim).child(note));
  const rows = v_flex().id(`${id}-list`).max_h(TALL).gap(1).overflow_y_scrollbar().children(choices.map(row));
  const list = v_flex().mt(4).w(WIDTH).p(4).rounded(10).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(12).child(rows);
  return div().flex_none().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(Popover.new(`${id}-menu`).anchor(anchor).open(open).on_open_change((on, cx) => { onOpen(on); cx.notify(); }).trigger(button).content(list));
}
