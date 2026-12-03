// Herdr's top row of the sidebar (cloned from workspace-chrome 0.1.15), open size only. Ours because Herdr's sidebar
// button only narrows the sidebar, and a mod of Herdr's can't be edited. Left out: its footer (still Herdr's, in the
// layout) and its narrow drawing.
import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, window, keys } from "herdr";
import { glyphs } from "./glyphs.js";

// The traffic lights fill the left of the row on a Mac, except in full screen.
export const leftPad = (w) => (w?.platform === "macos" && !w?.fullscreen ? 76 : 14);

export default class Brand extends View {
  // name: what it does, for a screen reader and its tooltip, which adds its key if bound (an action in keys()) has one.
  button(id, label, action, name, bound) {
    const t = theme(), key = keys().find((b) => b.action === bound)?.keys;
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label)
      .tooltip(key ? `${name} (${glyphs(key)})` : name).role("button").accessibility_label(name);
  }
  render() {
    const t = theme();
    return h_flex().size_full().bg(t.chrome).pl(leftPad(window())).pr(10).gap(4).items_center().text_size(13.5)
      .child(h_flex().flex_1().gap(8).items_center().child(image("frame/welcome/herdr.png").size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("Herdr")))
      .child(this.button("search", svg("mods/workspace-chrome/search.svg").size(15), () => run("mod.open", { name: "picker" }), "Go to a tab, space or agent", "mod.open:picker"))
      .child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), () => run("tabs-plus.rail"), "Hide the sidebar", "tabs-plus.rail"));
  }
}
