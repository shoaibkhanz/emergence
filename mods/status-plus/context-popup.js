// The context popup: the focused agent's tokens used, large, over one thin bar of the model's window cut where it
// compacts, then which setting put it there. The bar (bar.js) opens this mod with its last answer from context.py
// (props { popup: "context", answer }); it reads and writes nothing itself. Esc closes it and gives the keyboard back
// (dialog.js).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, theme } from "herdr";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { ctxDetail, ctxBar, CTX_BAR_GAP } from "./lib.js";
import { levelInk, CTX_POPUP } from "./bar.js";

const BAR = { width: CTX_POPUP.width - 2 * DIALOG.pad, height: 6, tick: 14 };

export class ContextPopup {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    const a = props()?.answer;
    this.detail = a ? ctxDetail(a) : null;
    this.bar = a ? ctxBar(a, BAR.width) : null;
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

  // Used in the level's ink, the rest of the window in `input`, fainter past the point; a `foreground` tick at it.
  windowBar(t, ink) {
    const { parts, tick } = this.bar, fill = { used: ink, left: t.input, past: t.input };
    return div().relative().flex_none().w(BAR.width).h(BAR.height)
      .child(h_flex().gap(CTX_BAR_GAP).children(parts.map((p) => div().id(`ctx-${p.kind}`).w(p.w).h(BAR.height)
        .rounded(BAR.height / 2).bg(fill[p.kind]).when(p.kind === "past", (el) => el.opacity(0.5)))))
      .children(tick == null ? [] : [div().id("ctx-tick").absolute().left(tick - 0.75).top((BAR.height - BAR.tick) / 2)
        .w(1.5).h(BAR.tick).rounded(1).bg(t.foreground)]);
  }

  // Claude Code's stops, one segmented control: each copies its /autocompact command, to paste into Claude Code
  // (nothing is typed). The one that gives the current point is chosen, else none; a copy changes nothing until it's
  // pasted, so it doesn't move.
  stops(t, d) {
    const chosen = d.current;
    const stop = ({ label, command }) => h_flex().id(`ctx-stop-${label}`).h(24).px(10).items_center().rounded(6)
      .when(!command, (el) => el.text_color(t.dim).opacity(0.5).tooltip("Below Claude Code's lowest, 100k"))
      .when(!!command, (el) => el.cursor_pointer().text_color(chosen === command ? t.foreground : t.muted)
        .when(chosen === command, (x) => x.bg(t.background)).hover((x) => x.text_color(t.foreground))
        .tooltip(`Copy ${command}`).on_click((_e, cx) => this.copy(command, cx)))
      .child(label);
    return v_flex().flex_none().gap(8)
      .child(h_flex().gap(10).items_center().child(div().text_color(t.muted).child("Compact at")).child(div().flex_1())
        .child(h_flex().p(2).gap(2).rounded(8).bg(t.raised).children(d.stops.map(stop))))
      .child(div().text_color(t.dim).child(this.copied ? "Copied: paste it into Claude Code" : "A stop copies its /autocompact command; nothing is changed here"));
  }

  body(t, d) {
    const ink = levelInk(t)[d.level];
    return [
      h_flex().flex_none().gap(8).items_baseline()
        .child(div().text_size(30).font_weight(500).text_color(t.foreground).child(d.used))
        .child(div().text_color(t.muted).child(d.of)).child(div().flex_1())
        .children(d.share ? [div().text_color(ink).child(d.share)] : []),
      v_flex().flex_none().gap(10).children(this.bar ? [this.windowBar(t, ink)] : [])
        .child(h_flex().justify_between().text_color(t.dim).child(div().child(d.left ?? "")).child(div().child(d.window))),
      v_flex().flex_none().gap(4).pt(14).border_t_1().border_color(t.border)
        .child(div().text_size(11).text_color(t.dim).child("Set by")).child(div().text_color(t.muted).child(d.setBy)),
      ...(d.stops.length ? [this.stops(t, d)] : []),
    ];
  }

  render() {
    const t = theme(), d = this.detail;
    return v_flex().id("context-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(12)
      .child(h_flex().h(DIALOG.title).flex_none().gap(10).items_center()
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Context"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(d ? `${d.title}, ${d.model}` : ""))
        .child(this.dialog.escChip(t)))
      .children(d ? this.body(t, d) : [div().text_color(t.dim).child("Nothing read for this pane")]);
  }
}
