// The small signs the board and the New ticket window draw alike.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { HARNESS } from "./programs.js";

// Colour says what's happening now, and nothing else: green is being worked on, red waits for you (board.js partTone, ticketTone).
export const toneInk = (t, tone) => ({ now: t.done, you: t.blocked, done: t.foreground })[tone] ?? t.muted;

export const dot = (t, tone) => div().size(6).flex_none().rounded_full().bg(toneInk(t, tone));
/** Something with its dot before it, level with its first line. */
export const dotted = (t, tone, el) => h_flex().gap(8).items_start().child(dot(t, tone).mt(6)).child(div().flex_1().min_w(0).child(el));
/** How far a ticket is: a piece for each sub-ticket, by its tone. What's yours is thicker, so it's found without its colour too. */
export const bar = (t, tones) => h_flex().h(5).gap(3).items_center().children(tones.map((tone) => div().flex_1().min_w(2).max_w(28).h(tone === "you" ? 5 : 3).rounded(3).bg(tone === "next" ? t.input : toneInk(t, tone))));

export const folderName = (path) => path.split("/").filter(Boolean).at(-1) ?? path;

export function mark(t, h, size) {
  const { icon, tint } = HARNESS[h] ?? {};
  return tint ? svg(icon).size(size).flex_none().text_color(t.foreground) : icon ? image(icon).w(size).h(size).flex_none().rounded(4) : h_flex().size(size).flex_none();
}

/** One choice of a few, side by side: options are [value, label, count?]. */
export const segments = (t, id, options, value, pick) => h_flex().id(id).h(26).p(2).gap(2).flex_none().items_center().rounded(7).bg(t.raised)
  .children(options.map(([v, label, n]) => h_flex().id(`${id}-${v}`).h(22).px(8).gap(6).flex_none().items_center().rounded(5).text_size(12).cursor_pointer()
    .text_color(v === value ? t.foreground : t.muted).when(v === value, (el) => el.bg(t.background)).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => { pick(v); cx.notify(); }).child(label)
    .when(n != null, (el) => el.child(h_flex().text_size(11).text_color(t.dim).child(String(n))))));

export const MONO = "Geist Mono";
/** An agent's or your words, with what's in `backticks` as code. */
export function said(text) {
  const piece = (s, mono) => div().when(mono, (el) => el.font_family(MONO).text_size(12)).child(s);
  // A word at a time, so it wraps; what follows the code without a space stays with it.
  return v_flex().children(text.split("\n").map((line) => {
    if (!/`[^`]+`/.test(line)) return div().child(line || " ");
    let mono = false;
    return h_flex().flex_wrap().children(line.split(/\s+/).filter(Boolean).map((word) => h_flex().max_w_full().pr(4)
      .children(word.split("`").flatMap((s, i) => { if (i) mono = !mono; return s ? [piece(s, mono)] : []; }))));
  }));
}
