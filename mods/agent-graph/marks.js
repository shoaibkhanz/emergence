// The signs a state is told by, the same in Trails, the Map and the details, so none is told by its colour alone:
// a filled pill needs you, a ring works, a tick finished, a hollow dot ended.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { BREATH } from "./lib.js";

export const alpha = (c, a) => c.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
export const glyph = (name, size = 14) => svg(`mods/pr-review/${name}.svg`).size(size).flex_none();

export const ring = (t, z = 1) => div().size(9 * z).flex_none().rounded(5 * z).border(2 * z).border_color(t.working).loop("opacity", BREATH);
export const tick = (t, z = 1) => glyph("check", 13 * z).text_color(t.done);
export const hollow = (t, z = 1) => div().size(8 * z).flex_none().rounded(4 * z).border(z).border_color(t.dim);
export const needsYou = (t, text, z = 1) => h_flex().h(20 * z).px(8 * z).flex_none().items_center().rounded(10 * z).bg(t.blocked).text_size(11.5 * z)
  .font_medium().text_color(t.background).child(text);

// A small round-cornered button with a picture alone: its tooltip says what it does. on: false greys it out.
export function iconButton(t, id, tip, art, press, on = true) {
  const el = h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(6).text_color(t.muted)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a window drags on any press it isn't told to leave
    .child(art);
  return on ? el.cursor_pointer().tooltip(tip).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { press(cx); cx.notify(); }) : el.opacity(0.35);
}
