// An agent's background shells in the graph (lib shellItems): a dashed "7 shells" card that folds open like the earlier
// sub-agents' card, and a dashed card per shell. Methods of AgentGraph (main.js installs them on the prototype).

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shellLine, shellsLine } from "./lib.js";

// A shell's mark: a still ring, never the breathing dot (that means an agent is working; a dev server would breathe for days).
export function shellMark(t, z) {
  return div().size(7 * z).flex_none().rounded(4 * z).border_1().border_color(t.muted);
}

// The group card: a click (or Enter) opens it into a card per shell.
export function shellsCard(t, n, x, y, z) {
  const d = n.data, sel = this.sel === d.id;
  return this.card(t, n, x, y, z).border_dashed().cursor_pointer()
    .when(sel, (el) => el.bg(t.selected))
    .hover((s) => s.bg(sel ? t.selected : t.raised).border_color(t.input))
    .on_click((_e, cx) => { if (this.drag?.moved) return; this.sel = d.id; this.toggle(d); cx.notify(); })
    .tooltip(this.tip(d))
    .child(title(t, d.name, z, t.muted))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.shellMark(t, z))
      .child(div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(shellsLine(d, this.now))));
}

// One shell: a click (or Enter) goes to its agent, whose own Background list can stop it.
export function shellCard(t, n, x, y, z) {
  const d = n.data, sel = this.sel === d.id;
  return this.card(t, n, x, y, z).border_dashed().cursor_pointer()
    .when(sel, (el) => el.bg(t.selected))
    .hover((s) => s.bg(sel ? t.selected : t.raised).border_color(t.input))
    .on_click(() => { if (this.drag?.moved) return; this.sel = d.id; this.open(d); })
    .tooltip(this.tip(d))
    .child(title(t, d.name, z, t.foreground))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.shellMark(t, z))
      .child(div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(shellLine(d.shell, this.now))));
}

const title = (t, name, z, color) => h_flex().gap(6 * z).items_center()
  .child(div().flex_none().text_size(11 * z).text_color(t.dim).child(">_"))
  .child(div().flex_1().min_w(0).truncate().text_size(13 * z).font_semibold().text_color(color).child(name));
