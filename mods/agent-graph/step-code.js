// Code in an opened step: the lines a read returned or an edit changed, each with its own number in the file, in the
// code view's colours (shared/code-view.js, which can only number from 1, so not a part of a file). Rows: [sign, number, text].
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { alpha } from "./marks.js";

export const MONO = "Geist Mono";
const WORDS = new Set(("and as async await break case catch class const continue def default del delete do elif else enum except export extends finally fn for from "
  + "func function global if impl import in instanceof interface is lambda let match mod mut new not or package pass private pub public raise return self static struct "
  + "super switch this throw trait try type typeof use var void while with yield").split(" "));
const LITERALS = new Set(["true", "false", "null", "undefined", "nil", "None", "True", "False"]);
const HASH = /\.(py|rb|sh|bash|zsh|ya?ml|toml|r|pl|ex|exs)$/i, PLAIN = /(\.(md|mdx|markdown|txt|log|csv|lock)|(^|\/)[^./]+)$/i, DASH = /\.(sql|lua|hs)$/i;
const token = (comment) => new RegExp(`(${comment}.*)|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?|\`[^\`]*\`?)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, "g");

/** One line in pieces: [[text, colour name or null]], the names being the theme's (code-view.js's). A line at a time:
 *  a comment or string that runs over several lines is coloured on its first only. */
export function pieces(line, path = "") {
  if (PLAIN.test(path)) return [[line, null]];
  const out = [], add = (text, tone) => { const last = out.at(-1); if (last && last[1] === tone) last[0] += text; else if (text) out.push([text, tone]); };
  let at = 0;
  for (const m of line.matchAll(token(HASH.test(path) ? "#" : DASH.test(path) ? "--" : "\\/\\/|\\/\\*"))) {
    add(line.slice(at, m.index), null);
    at = m.index + m[0].length;
    add(m[0], m[1] ? "dim" : m[2] ? "ansi2" : m[3] ? "ansi1" : LITERALS.has(m[4]) ? "ansi6" : WORDS.has(m[4]) ? "ansi5" : line[at] === "(" ? "ansi4" : null);
  }
  add(line.slice(at), null);
  return out;
}

/** The rows, a long line going on below itself: a sideways scroll here would take the wheel from the list around it. */
export function codeRows(t, id, rows, path) {
  const wide = String(rows.reduce((m, r) => Math.max(m, r[1]), 0)).length * 8 + 8, signs = rows.some((r) => r[0] !== " ");
  return v_flex().id(id).w_full().py(6).rounded(6).bg(t.background).font_family(MONO).text_size(12).line_height("18px")
    .children(rows.map(([sign, n, text]) => h_flex().w_full().min_h(18).flex_none().items_start().pr(12)
      .when(sign !== " ", (el) => el.bg(alpha(sign === "+" ? t.done : t.blocked, 0.12)))
      .child(div().w(wide).flex_none().text_right().text_color(t.dim).child(String(n)))
      .child(div().w(signs ? 24 : 14).flex_none().text_center().text_color(sign === "+" ? t.done : t.blocked).child(sign === " " ? "" : sign === "-" ? "−" : sign))
      .child(h_flex().flex_1().min_w(0).flex_wrap().children(pieces(text.replace(/\t/g, "    "), path)
        .map(([x, tone]) => div().min_w(0).text_color(tone ? t[tone] : t.foreground).child(x))))));
}
