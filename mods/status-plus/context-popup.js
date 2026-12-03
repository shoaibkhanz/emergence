// The context popup: the focused agent's window as a grid of dots, where it compacts and which setting put it there.
// The bar (bar.js) opens this mod with its last answer from context.py (props { popup: "context", answer }); it reads
// and writes nothing itself. Esc closes it and gives the keyboard back (dialog.js).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, theme } from "herdr";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { ctxDetail, CTX_GRID } from "./lib.js";
import { meter } from "./bar.js";

const LABEL_W = 116;

export class ContextPopup {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    const a = props()?.answer;
    this.detail = a && !a.error && Number.isFinite(a.used) ? ctxDetail(a) : null;
  }

  async close() { this.dialog.closed(); } // status-plus/main.js forwards Herdr's close hook

  key(e, cx) {
    if (e.key !== "escape") return;
    this.dialog.dismiss();
    cx.stop_propagation();
  }

  copy(command, cx) {
    cx.write_to_clipboard(command);
    this.copied = command;
    cx.notify();
  }

  // Claude Code's row of stops: each copies its /autocompact command, to paste into Claude Code (nothing is typed).
  stops(t, d) {
    const stop = ({ label, command }) => h_flex().id(`ctx-stop-${label}`).h(24).px(10).items_center().rounded(5)
      .when(!command, (el) => el.text_color(t.dim).opacity(0.5).tooltip("Below Claude Code's lowest, 100k"))
      .when(!!command, (el) => el.cursor_pointer().text_color(this.copied === command ? t.foreground : t.muted)
        .when(this.copied === command, (x) => x.bg(t.background)).hover((x) => x.text_color(t.foreground))
        .tooltip(`Copy ${command}`).on_click((_e, cx) => this.copy(command, cx)))
      .child(label);
    return v_flex().flex_none().gap(8).pt(12).border_t_1().border_color(t.border)
      .child(h_flex().gap(12).items_center().child(div().text_color(t.foreground).child("Compact at")).child(div().flex_1())
        .child(h_flex().p(2).gap(2).rounded(7).bg(t.raised).children(d.stops.map(stop))))
      .child(div().text_color(t.dim).child(this.copied ? "Copied: paste it into Claude Code" : "A stop copies its /autocompact command; nothing is changed here"));
  }

  render() {
    const t = theme(), d = this.detail;
    const ink = { ok: t.muted, warn: t.working, crit: t.blocked };
    const pair = ([k, v]) => h_flex().gap(16).items_start().child(div().w(LABEL_W).flex_none().text_color(t.dim).child(k))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(v));
    return v_flex().id("context-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(12)
      .child(h_flex().h(DIALOG.title).flex_none().gap(10).items_center()
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Context"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(d ? `${d.title}, ${d.model}` : ""))
        .child(this.dialog.escChip(t)))
      .children(d ? [
        h_flex().flex_none().gap(24).items_start()
          .child(meter(t, d, ink[d.level], { ...CTX_GRID, size: 6, gap: 4 }))
          .child(v_flex().flex_1().min_w(0).gap(6).children(d.rows.slice(0, 4).map(pair))),
        pair(d.rows[4]),
        ...(d.stops.length ? [this.stops(t, d)] : []),
      ] : [div().text_color(t.dim).child("Nothing read for this pane")]);
  }
}
