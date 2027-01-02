// What the context and model cards share: the dialog they're drawn in, their rows, and the read of the agent's session
// log (cards.py), made once: by the bar before it opens the card, or here when that was too slow.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, appHome, props } from "herdr";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { windowSize } from "./window-fit.js";
import { showing } from "./window-toggle.js";

const READ = { timeout: 8000 };
const CARD = { width: 480, height: 640, share: 0.85 };

export async function readCard(card, request) {
  const r = await exec("python3", ["-B", `${appHome()}/mods/status-plus/cards.py`, "--card", card, "--json", JSON.stringify(request)], READ).catch(() => null);
  try {
    return r?.code === 0 ? JSON.parse(r.stdout) : { error: "Its log couldn't be read." };
  } catch {
    return { error: "Its log couldn't be read." };
  }
}

export class Card {
  // card: what cards.py is asked for; with no request (nothing to read), it reads nothing.
  constructor(card, cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    this.shown = showing("status-card", props()?.shows);
    this.read = props()?.read ?? null; // the bar's, made before it opened this
    const request = props()?.request;
    if (request && !this.read) cx.spawn(async (cx) => { this.read = await readCard(card, request); cx.notify(); });
  }

  async close() { this.shown.gone(); this.dialog.closed(); } // status-plus/main.js forwards Herdr's close hook

  key(e, cx) {
    if (e.key !== "escape") return;
    this.dialog.dismiss();
    cx.stop_propagation();
  }

  // The dialog: its title row (title, extra, a quiet word, Esc), then `body`, which scrolls.
  // As tall as what's in it, up to CARD.height: it opens with no height (Herdr then measures its root).
  frame(t, id, { title, about, extra }, body) {
    return v_flex().id(id).track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w(CARD.width).max_h(Math.min(CARD.height, Math.round(windowSize().height * CARD.share))).p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(h_flex().h(DIALOG.title).flex_none().gap(10).items_center()
        .child(title)
        .when(Boolean(extra), (el) => el.child(extra))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(about ?? ""))
        .child(this.dialog.escChip(t)))
      .child(v_flex().id(`${id}-body`).min_h(0).overflow_y_scrollbar().children(body));
  }
}

export const heading = (t, text) => div().flex_none().pt(16).pb(6).text_size(12).font_semibold().text_color(t.foreground).child(text);
export const line = (t, text, color) => div().flex_none().text_size(12).text_color(color ?? t.muted).child(text);
// A name, a bar (share 0-1), and its figure.
export const amount = (t, name, share, figure, color) => h_flex().flex_none().py(4).gap(12).items_center().text_size(12)
  .child(div().w(150).flex_none().truncate().text_color(t.foreground).child(name))
  .child(div().flex_1().min_w(30).h(8).child(div().h_full().rounded(3).bg(color ?? t.foreground).w(`${Math.max(0, Math.min(100, share * 100))}%`)))
  .child(div().w(52).flex_none().text_right().text_color(t.foreground).child(figure));
// The facts: what on the left, the answer beside it.
export const facts = (t, rows) => v_flex().flex_none().pt(16).gap(7).text_size(12).children(rows.filter(Boolean).map(([name, value]) =>
  h_flex().gap(8).child(div().w(110).flex_none().text_color(t.muted).child(name)).child(div().flex_1().min_w(0).text_color(t.foreground).child(value))));
