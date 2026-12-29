// Emergence settings: every switch the mods keep, grouped by mod, written the moment it changes (as Herdr's own
// Settings, no Save). ⌘⌥, or the tab bar's sliders button. ↑/↓ move, ↵ or space flips (a choice goes round), ←/→
// step a choice, Esc closes. lib.js decides. The sections are listed at the left; their rows are parted by lines.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, shared, setShared, knownAgents, run } from "herdr";
import { sections, toggles, choose } from "./lib.js";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { fitWindow } from "./window-fit.js";

const ROW = 46; // the least a row takes; an about wraps and makes it taller
const WINDOW = { width: 820, height: 620 }, SHARE = { width: 0.94, height: 0.9 }, NAV_W = 172;
const NAV_FROM = 720; // a narrower window drops the sections list: the rows need its width
export default class EmergenceSettings extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus()); // the keyboard goes back where it was when this closes
    this.scroll = ScrollHandle.new();
    this.cursor = null; // a row id; the first row until ↑/↓ moves it
    this.known = null;
    cx.spawn(async (cx) => {
      this.known = Object.fromEntries((await knownAgents().catch(() => [])).map((a) => [a.key, a.installed]));
      cx.notify();
    });
  }

  async close() { this.dialog.closed(); }

  key(e, secs, list, cx) {
    const i = list.findIndex((r) => r.id === this.cursor), r = list[i];
    if (e.key === "escape") return this.dialog.dismiss();
    if (e.key === "down" || e.key === "up") this.cursor = list[Math.max(0, Math.min(list.length - 1, i + (e.key === "down" ? 1 : -1)))]?.id ?? null;
    else if ((e.key === "left" || e.key === "right") && r?.options) this.apply(choose(r, e.key === "left" ? -1 : 1));
    else if ((e.key === "enter" || e.key === "space" || e.key_char === " ") && r?.open) return this.open(r);
    else if ((e.key === "enter" || e.key === "space" || e.key_char === " ") && r) this.apply(choose(r, 0));
    else return;
    const at = secs.findIndex((s) => s.rows.some((x) => x.id === this.cursor));
    if (at >= 0) this.scroll.scroll_to_item(at);
    cx.stop_propagation();
    cx.notify();
  }

  apply(writes) { for (const [k, v] of writes) setShared(k, v); }

  open(r) { this.dialog.dismiss(true); run(...r.open); } // an action row: settings steps aside for what it opens

  // Herdr's Settings switch: accent when on; off, a raised track with the input border.
  toggle(t, r) {
    return div().id(`es-t-${r.id}`).w(36).h(20).rounded(10).p(2).flex().flex_none().cursor_pointer().border_1()
      .map((el) => r.on ? el.bg(t.accent).border_color(t.accent).justify_end() : el.bg(t.raised).border_color(t.input))
      .on_click((_e, cx) => { this.cursor = r.id; this.apply(r.writes); cx.notify(); })
      .child(div().w(14).h(14).rounded(7).bg(r.on ? t.accent_foreground : t.muted));
  }

  // A choice: segments, the chosen one lifted. Past five options, a stepper: ‹ the chosen one ›, stopping at the
  // ends like ←/→.
  choice(t, r) {
    if (r.options.length > 5) {
      const at = r.options.findIndex((o) => o.value === r.value);
      // One control, arrows included; the count says where you are in the list.
      const step = (dir, glyph, on) => div().id(`es-s-${r.id}-${dir}`).w(26).h(24).flex().items_center().justify_center().rounded(6).text_size(14)
        .map((el) => on ? el.cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground).bg(t.hover)) : el.text_color(t.dim))
        .on_click((_e, cx) => { if (!on) return; this.cursor = r.id; this.apply(choose(r, dir)); cx.notify(); }).child(glyph);
      return h_flex().flex_none().p(2).items_center().rounded(8).bg(t.background).border_1().border_color(t.input)
        .child(step(-1, "‹", at > 0))
        .child(h_flex().w(132).h(24).gap(6).items_center().justify_center().text_size(12)
          .child(div().text_color(t.foreground).child(r.options[at]?.label ?? ""))
          .child(div().text_color(t.dim).child(`${at + 1}/${r.options.length}`)))
        .child(step(1, "›", at < r.options.length - 1));
    }
    return h_flex().flex_none().p(2).rounded(8).bg(t.raised)
      .children(r.options.map((o) => div().id(`es-c-${r.id}-${o.value}`).h(24).px(10).flex().items_center().rounded(6).text_size(12.5).border_1()
        .cursor_pointer().map((el) => o.value === r.value ? el.bg(t.background).border_color(t.border).text_color(t.foreground) : el.border_color(t.raised).text_color(t.muted))
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.cursor = r.id; this.apply(o.writes); cx.notify(); }).child(o.label)));
  }

  row(t, r, last) {
    const acts = r.writes || r.options;
    return h_flex().id(`es-${r.id}`).w_full().min_h(ROW).py(7).px(8).flex_none().gap(20).items_center().rounded(8)
      .when(!last, (el) => el.border_b_1().border_color(t.border)).when(r.id === this.cursor, (el) => el.bg(t.hover))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_medium().text_color(acts ? t.foreground : t.dim).child(r.name))
        .when(Boolean(r.about), (el) => el.child(div().text_size(12).text_color(t.muted).child(r.about))))
      .child(r.options ? this.choice(t, r) : r.writes ? this.toggle(t, r) : div().flex_none().text_size(11).text_color(t.dim).child(r.note));
  }

  section(t, s) {
    return v_flex().flex_none().pb(28)
      .child(div().px(8).pb(4).text_size(15).font_semibold().text_color(t.foreground).child(s.title))
      .when(Boolean(s.about), (el) => el.child(div().px(8).pb(4).text_size(12).text_color(t.muted).child(s.about)))
      .children(s.rows.length ? s.rows.map((r, i) => this.row(t, r, i === s.rows.length - 1))
        : [div().px(8).py(10).text_size(12).text_color(t.dim).child(s.empty)]);
  }

  // The sections, to jump down to one (the keyboard goes on from its first row), and Welcome at the foot.
  nav(t, secs, welcome) {
    const button = (id, label, on, click) => h_flex().id(id).h(32).flex_none().px(10).items_center().rounded(8).cursor_pointer()
      .text_color(t.muted).when(on, (el) => el.bg(t.hover).text_color(t.foreground))
      .hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => { click(); cx.notify(); }).child(label);
    return v_flex().w(NAV_W).flex_none().h_full().py(12).pl(14).pr(10).gap(2)
      .children(secs.map((s, i) => button(`es-nav-${i}`, s.title, false, () => { this.cursor = s.rows.find((r) => r.writes || r.options)?.id ?? this.cursor; this.scroll.scroll_to_item(i); })))
      .child(div().flex_1())
      .child(button("es-o-welcome", "Open Welcome", this.cursor === welcome.id, () => this.open(welcome)));
  }

  render() {
    const t = theme(), secs = sections(shared, this.known), list = toggles(secs);
    if (!list.some((r) => r.id === this.cursor)) this.cursor = list[0]?.id ?? null;
    const shown = secs.filter((s) => !s.rows.some((r) => r.open)), welcome = list.find((r) => r.open);
    const box = fitWindow(WINDOW, SHARE), wide = box.width >= NAV_FROM;
    return v_flex().id("emergence-settings").track_focus(this.handle).on_key_down((e, cx) => this.key(e, secs, list, cx))
      .w(box.width).h(box.height).rounded(14).bg(t.popover).text_size(13)
      .child(h_flex().h(56).flex_none().pl(24).pr(20).items_center().justify_between().border_b_1().border_color(t.border)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Emergence settings"))
        .child(this.dialog.escChip(t)))
      .child(h_flex().flex_1().min_h(0).items_start()
        .when(wide, (el) => el.child(this.nav(t, shown, welcome)))
        .child(v_flex().id("es-list").flex_1().min_w(0).h_full().overflow_y_scrollbar().track_scroll(this.scroll).pt(18).pl(10).pr(20)
          .children(shown.map((s) => this.section(t, s)))
          .when(!wide, (el) => el.child(this.row(t, { ...welcome, options: null, writes: null, note: "↵ opens it" }, true).on_click(() => this.open(welcome))))))
      .child(div().flex_none().px(24).py(10).text_size(12).text_color(t.muted)
        .child(`↑↓ moves, ↵ flips${list.some((r) => r.options) ? ", ←→ chooses" : ""}. Saved as you change it.`));
  }
}
