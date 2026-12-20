// The context popup: the status bar's meter as a compact grid of dots (4 rows, the line where it compacts),
// a legend that gives the numbers, then which setting put the point there. The bar (bar.js) opens this mod with its
// last answer from context.py (props { popup: "context", answer }); it reads and writes nothing itself. Esc closes it
// and gives the keyboard back (dialog.js).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, theme } from "herdr";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { ctxDetail, ctxLegend, ctxGrid, CTX_GRID } from "./lib.js";
import { levelInk } from "./bar.js";
import { ctxDots } from "./ctx-dots.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { contextInfo } from "./metric-info.js";

export class ContextPopup {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    const a = this.answer = props()?.answer;
    this.info = false; // the ⓘ card, open (i)
    this.detail = a ? ctxDetail(a) : null;
    this.legend = a ? ctxLegend(a) : [];
    this.grid = a ? ctxGrid(a) : null;
  }

  async close() { this.dialog.closed(); } // status-plus/main.js forwards Herdr's close hook

  key(e, cx) {
    if (e.key === "i" && this.detail) { this.info = !this.info; cx.notify(); }
    else if (e.key === "escape" && this.info) { this.info = false; cx.notify(); }
    else if (e.key === "escape") this.dialog.dismiss();
    else return;
    cx.stop_propagation();
  }

  // One legend row: a swatch in its part's fill (as the grid draws it), the label, the value at the right.
  row(t, ink, [kind, label, value]) {
    const fill = { used: ink, left: t.input, past: t.input }[kind];
    return h_flex().gap(10).items_center()
      .child(div().size(8).flex_none().rounded(4).bg(fill).when(kind === "past", (el) => el.opacity(0.6)))
      .child(div().text_color(t.muted).child(label)).child(div().flex_1())
      .child(div().text_color(kind === "used" ? ink : t.foreground).child(value));
  }

  body(t, d) {
    const ink = levelInk(t)[d.level];
    return [
      ...(this.grid ? [ctxDots(t, { ...this.grid, level: d.level }, CTX_GRID.cols, CTX_GRID)] : []),
      v_flex().flex_none().gap(8).children(this.legend.map((l) => this.row(t, ink, l))),
      v_flex().flex_none().gap(4).pt(14).border_t_1().border_color(t.border)
        .child(div().text_size(11).text_color(t.dim).child("Set by")).child(div().text_color(t.muted).child(d.setBy)),
    ];
  }

  render() {
    const t = theme(), d = this.detail;
    return v_flex().id("context-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(12)
      .child(h_flex().h(DIALOG.title).flex_none().gap(10).items_center()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Context"))
        .when(Boolean(d), (el) => el.child(infoDot(t, { mod: "status-plus", id: "context", info: contextInfo(this.answer), open: this.info,
          onOpen: (open, cx) => { this.info = open; cx.notify(); } })))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(d ? `${d.title}, ${d.model}` : ""))
        .child(this.dialog.escChip(t)))
      .children(d ? this.body(t, d) : [div().text_color(t.dim).child("Nothing read for this pane")]);
  }
}
