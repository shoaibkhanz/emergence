// Every Emergence shortcut in plain words: a keyboard that lights the keys used with what you hold (lib.js layers),
// and the whole list, grouped, under "All keys" or as you type (as Herdr's keys dialog, ⌘/, which shows keys.json
// alone and not the keys the mods handle themselves). ⌘⇧/ or the tab bar's keyboard button. Esc closes.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { keys, theme, run, shared } from "herdr";
import { rows, layers, BOARD } from "./lib.js";
import { holdKeyboard } from "./dialog.js";
import { fitWindow } from "./window-fit.js";

const WINDOW = { width: 1000, height: 720 }, SHARE = { width: 0.94, height: 0.9 }, PAD = 24, GAP = 6, KEY_H = 56;
const BOARD_FROM = 760; // a narrower window lists the layer's keys without the picture
const WIDE = { "⇥": 1.5, "⇪": 1.75, "⇧": 2.25, "↵": 1.75, Space: 4.4, "⌃": 1.4, "⌘": 1.35, "⌥": 1.2 };

export default class EmergenceKeys extends View {
  init(_props, cx) {
    this.filter = "";
    this.layer = null; // a layer's id or "all"; the first layer until one is picked
    this.input = InputState.new({ placeholder: "What do you want to do?" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); cx.notify(); });
    this.dialog = holdKeyboard(cx, () => this.input.focus()); // the keyboard goes back where it was when this closes
  }

  async close() { this.dialog.closed(); }

  // Esc closes; ← → pick the layer while nothing is typed (typed, they move in the box).
  key(e, ids, cx) {
    if (e.key === "escape") return this.dialog.dismiss();
    if (this.filter || (e.key !== "left" && e.key !== "right")) return;
    const i = Math.max(0, ids.indexOf(this.layer));
    this.layer = ids[(i + (e.key === "right" ? 1 : -1) + ids.length) % ids.length];
    cx.notify();
  }

  // A key as a raised chip; "↑ ↓ · ↵" is two.
  chips(t, k) {
    return h_flex().w(150).flex_none().gap(4).items_center().children(k.split(" · ").map((c) =>
      div().h(20).px(6).flex().items_center().rounded(5).bg(t.raised).border_1().border_color(t.input).text_size(11).text_color(t.foreground).child(c)));
  }

  line(t, id, k, what, where) {
    return h_flex().id(id).min_h(32).flex_none().px(8).gap(12).rounded(8).items_center()
      .hover((s) => s.bg(t.hover))
      .child(this.chips(t, k))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(what))
      .when(Boolean(where), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(where)));
  }

  // One row of the picture, its keys sharing the width by their own.
  boardRow(t, layer, keycaps, r, width) {
    const unit = (width - GAP * (keycaps.length - 1)) / keycaps.reduce((n, k) => n + (WIDE[k] ?? 1), 0);
    return h_flex().flex_none().gap(GAP).children(keycaps.map((k, i) => {
      const hit = layer.keys[k], held = layer.mods.includes(k), action = hit?.action;
      return v_flex().id(`ek-key-${r}-${i}`).w(Math.floor(unit * (WIDE[k] ?? 1))).h(KEY_H).flex_none().p(5).justify_between().rounded(8).border_1().overflow_hidden()
        .text_size(12).border_color(held ? t.accent : hit ? t.input : t.border)
        .when(Boolean(hit), (el) => el.bg(t.raised))
        .when(held, (el) => el.bg(t.accent))
        .text_color(held ? t.accent_foreground : hit ? t.accent : t.dim)
        .when(Boolean(action), (el) => el.cursor_pointer().hover((s) => s.bg(t.selected)).on_click(() => this.try(action)))
        .child(k)
        .when(Boolean(hit), (el) => el.child(div().text_size(11).line_height("13px").text_color(held ? t.accent_foreground : t.foreground).child(hit.label)));
    }));
  }

  // A lit key clicked: the window steps aside for what it opens.
  try(action) {
    const [name, arg] = action.split(":");
    this.dialog.dismiss(true);
    run(name, ...(arg ? [{ name: arg }] : []));
  }

  layerView(t, layer, width) {
    return [
      ...(width + PAD * 2 >= BOARD_FROM ? [v_flex().flex_none().gap(GAP).children(BOARD.map((r, i) => this.boardRow(t, layer, r, i, width)))] : []),
      div().flex_none().text_color(t.muted).child(layer.mods.length
        ? `Keys held with ${layer.mods.join(" and ")}. A lit key that opens something can be clicked.` : "These work while the keyboard is there."),
      v_flex().flex_none().children(layer.rows.map(([k, what, group], i) => this.line(t, `ek-layer-${i}`, k, what, group))),
    ];
  }

  list(t) {
    const groups = rows(keys(), this.filter, shared("tickets.enabled") === true);
    if (!groups.length) return [div().text_color(t.dim).child("No key matches.")];
    return groups.map(([name, list]) => v_flex().flex_none().gap(4)
      .child(div().px(8).text_size(11.5).font_medium().text_color(t.dim).child(name))
      .children(list.map(([k, what], i) => this.line(t, `ek-${name}-${i}`, k, what))));
  }

  render() {
    const t = theme(), box = fitWindow(WINDOW, SHARE), width = box.width - PAD * 2;
    const all = layers(keys(), shared("tickets.enabled") === true), ids = [...all.map((l) => l.id), "all"];
    if (!ids.includes(this.layer)) this.layer = ids[0];
    const layer = this.filter.trim() ? null : all.find((l) => l.id === this.layer);
    return v_flex().id("emergence-keys").on_key_down((e, cx) => this.key(e, ids, cx))
      .w(box.width).h(box.height).p(PAD).gap(16).rounded(14).bg(t.popover).text_size(12)
      .child(h_flex().flex_none().gap(12).items_center()
        .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Emergence keys"))
        .child(Input.new(this.input).w(240).h(32).flex_none().px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground))
        .child(div().flex_1())
        .child(this.dialog.escChip(t)))
      .child(h_flex().flex_none().flex_wrap().p(2).rounded(8).bg(t.raised).children([...all, { id: "all", name: "All keys" }].map((l) => {
        const on = this.filter.trim() ? l.id === "all" : l.id === this.layer;
        return div().id(`ek-seg-${l.id}`).h(24).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(12).border_1()
          .border_color(on ? t.border : t.raised).when(on, (el) => el.bg(t.background)).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.layer = l.id; this.filter = ""; this.input.set_value(""); cx.notify(); }).child(l.name);
      })))
      .child(v_flex().id("ek-list").flex_1().min_h(0).overflow_y_scrollbar().gap(14)
        .children(layer ? this.layerView(t, layer, width) : this.list(t)));
  }
}
