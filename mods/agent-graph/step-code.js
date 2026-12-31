// Code in an opened step: the lines a read returned or an edit changed, each with its own number in the file, in the
// code view's colours (shared/code-view.js, which can only number from 1, so not a part of a file). Rows: [sign, number, text].
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { alpha } from "./marks.js";
import { codeParts, inks } from "./code-colors.js";

export const MONO = "Geist Mono";
const LONG = 1000; // a line's characters shown: a minified file's one line is the whole file

/** One line in pieces: [[text, its kind (code-colors.js) or null]]. */
export function pieces(line, path = "") {
  const out = [];
  let at = 0;
  for (const { start, end, kind } of codeParts(line, path)) {
    if (start > at) out.push([line.slice(at, start), null]);
    out.push([line.slice(start, end), kind]);
    at = end;
  }
  return at < line.length ? [...out, [line.slice(at), null]] : out;
}

/** The rows, a long line going on below itself: a sideways scroll here would take the wheel from the list around it. */
export function codeRows(t, id, rows, path) {
  const wide = String(rows.reduce((m, r) => Math.max(m, r[1]), 0)).length * 8 + 8, signs = rows.some((r) => r[0] !== " "), ink = inks(t);
  const shown = (text) => (text.length > LONG ? `${text.slice(0, LONG)}…` : text).replace(/\t/g, "    ");
  return v_flex().id(id).w_full().py(6).rounded(6).bg(t.background).font_family(MONO).text_size(12).line_height("18px")
    .children(rows.map(([sign, n, text]) => h_flex().w_full().min_h(18).flex_none().items_start().pr(12)
      .when(sign !== " ", (el) => el.bg(alpha(sign === "+" ? t.done : t.blocked, 0.12)))
      .child(div().w(wide).flex_none().text_right().text_color(t.dim).child(String(n)))
      .child(div().w(signs ? 24 : 14).flex_none().text_center().text_color(sign === "+" ? t.done : t.blocked).child(sign === " " ? "" : sign === "-" ? "−" : sign))
      .child(h_flex().flex_1().min_w(0).flex_wrap().children(pieces(shown(text), path)
        .map(([x, tone]) => div().min_w(0).text_color(tone ? ink[tone] : t.foreground).child(x))))));
}
