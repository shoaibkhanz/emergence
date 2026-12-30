// A button that opens a menu right under it, over what's there: pick one of a few.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, Popover } from "gpui-base";

const WIDTH = 240, TALL = 300; // px
const MOST = 60; // rows drawn of a long list: typing finds the rest

/** The choices that have every word typed, each with its place in the list (i). */
export function matching(choices, typed) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return choices.map(([name, note, id], i) => ({ name, note, i, text: `${name} ${note} ${id ?? ""}`.toLowerCase() })).filter((c) => words.every((w) => c.text.includes(w)));
}

/** choices: [[name, note beside it, what else finds it]]; search: an InputState, for a long list; says: a line under them;
 *  onOpen(on, cx); chosen: the index of the one that's on; label: "" when there's only room for the arrow. */
export function menu(t, { id, label, tip, open, onOpen, choices, chosen, pick, boxed = false, search = null, says = null, anchor = "top_left" }) {
  const button = h_flex().id(id).h(boxed ? 28 : 26).max_w(280).px(10).gap(6).items_center().rounded(7).text_size(12).cursor_pointer().tooltip(tip).role("button").accessibility_label(tip)
    .text_color(open || boxed ? t.foreground : t.muted).when(boxed, (el) => el.bg(t.raised).border_1().border_color(t.input)).when(open, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .when(Boolean(label), (el) => el.child(div().min_w(0).truncate().child(label))).child(svg("mods/pr-review/chevron-down.svg").size(12).flex_none().text_color(t.dim));
  const row = ({ name, note, i }) => h_flex().id(`${id}-${i}`).h(28).px(8).gap(10).flex_none().items_center().rounded(6).cursor_pointer().role("button").text_color(i === chosen ? t.foreground : t.muted)
    .when(i === chosen, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { pick(i, cx); onOpen(false, cx); cx.notify(); })
    .child(div().flex_1().min_w(0).truncate().child(name)).child(div().flex_none().max_w(130).truncate().text_color(t.dim).child(note));
  const found = matching(choices, search?.value() ?? ""), hint = says ?? (!found.length ? "Nothing matches." : found.length > MOST ? `${found.length - MOST} more. Type to find one.` : null);
  const rows = v_flex().id(`${id}-list`).max_h(TALL).gap(1).overflow_y_scrollbar().children(found.slice(0, MOST).map(row));
  const list = v_flex().mt(4).w(WIDTH).p(4).rounded(10).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(12)
    .when(Boolean(search), (el) => el.child(h_flex().h(30).mb(4).px(8).flex_none().items_center().border_b(1).border_color(t.border).child(Input.new(search).id(`${id}-search`).flex_1().text_size(12))))
    .child(rows).when(Boolean(hint), (el) => el.child(div().px(8).py(6).text_color(t.dim).child(hint)));
  return div().flex_none().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(Popover.new(`${id}-menu`).anchor(anchor).open(open).on_open_change((on, cx) => { onOpen(on, cx); cx.notify(); }).trigger(button).content(list));
}
