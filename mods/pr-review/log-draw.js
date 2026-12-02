// How the Git log draws one row: its part of the tree, its subject, labels, author and age. It's given everything it
// draws, and calls nothing of Herdr's: a virtual list's rows mustn't. log-view.js puts the rows in the list.
import { div, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { icon, mark, tint } from "./ui.js";
import { ago } from "./lib.js";

export const ROW_H = 28;
const FIRST = 11, GAP = 14, MID = ROW_H / 2; // the first lane's middle, the space between lanes, and a row's middle
const LINE = 1.5, DOT = 3.5, DASH = [2, 2];
const SHOWN = 8; // places drawn: the last can stand for several lanes, so it's dimmed
const CUT = 300; // characters drawn of a subject, name or path; the rest is cut off first
const DARK = ["#d6d6da", "#92b4ff", "#c3a5cc", "#8dc0b6"];

// One line of text as it's drawn: cut first, so a huge one costs no more than a short one, then every control
// character, the two Unicode line and paragraph separators, and the bidi controls, written out as an escape.
const ch = (...codes) => String.fromCharCode(...codes);
const UNSEEN = new RegExp(`[\\x00-\\x1f\\x7f-\\x9f${ch(0x2028, 0x2029, 0x200e, 0x200f)}${ch(0x202a)}-${ch(0x202e)}${ch(0x2066)}-${ch(0x2069)}]`, "g");
const escape = (ch) => { const json = JSON.stringify(ch).slice(1, -1); return json !== ch ? json : `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`; };
export const writtenOut = (text) => String(text ?? "").replace(UNSEEN, escape); // the same, with nothing cut
export function shown(text) {
  const s = String(text ?? "");
  if (s.length <= CUT) return writtenOut(s);
  const end = /[\ud800-\udbff]/.test(s[CUT - 1]) ? CUT - 1 : CUT; // never half a character
  return `${writtenOut(s.slice(0, end))}…`;
}
const age = (at, now) => (Number.isFinite(Date.parse(at)) ? ago(at, now) : ""); // an invalid date has none

// The lanes' colours: the design's on a dark background (as Excalidraw tells), else the theme's own.
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0) / 255;
export const laneColors = (t) => (/^#[0-9a-f]{6}/i.test(t.background ?? "") && lum(t.background) < 0.5 ? DARK
  : [t.foreground, t.ansi4, t.ansi5, t.ansi6].map((c, i) => (/^#[0-9a-f]{6}/i.test(c ?? "") ? c : DARK[i])));
const colorAt = (colors, place) => {
  const c = place === 0 ? colors[0] : colors[1 + ((place - 1) % 3)];
  return place >= SHOWN - 1 ? tint(c, "73") : c;
};
const x = (place) => FIRST + GAP * place;

// The tree's width for these lanes, worked out once for each read.
const widths = new WeakMap();
export function treeWidth(lanes) {
  if (!widths.has(lanes)) {
    let most = 0;
    for (const { at, pieces } of lanes) most = Math.max(most, at, ...pieces.flatMap(([, from, to]) => [from, to]));
    widths.set(lanes, 2 * FIRST + GAP * most);
  }
  return widths.get(lanes);
}

const circle = (b, cx, cy, r) => {
  const k = 0.5523 * r;
  return b.move_to(cx + r, cy).cubic_bezier_to(cx, cy + r, cx + r, cy + k, cx + k, cy + r).cubic_bezier_to(cx - r, cy, cx - k, cy + r, cx - r, cy + k)
    .cubic_bezier_to(cx, cy - r, cx - r, cy - k, cx - k, cy - r).cubic_bezier_to(cx + r, cy, cx + k, cy - r, cx + r, cy - k).close();
};

// A row's part of the tree: one path for each colour (and its dashes), in logical px. An uncommitted row's own lines are
// dashed, and so are those coming down from one just above it. A merge is a ring.
function tree(row, lane, above, colors, width) {
  const paths = new Map();
  const add = (color, dashed, draw) => {
    const key = `${color}${dashed ? " dashed" : ""}`;
    paths.set(key, { color, path: draw(paths.get(key)?.path ?? (dashed ? PathBuilder.stroke(LINE).dash_array(DASH) : PathBuilder.stroke(LINE))) });
  };
  const fromWip = (place) => above?.row.uncommitted && above.lane.at === place;
  for (const [kind, from, to] of lane.pieces) {
    if (kind === "top") add(colorAt(colors, from), fromWip(from), (b) => b.move_to(x(from), 0).line_to(x(to), MID));
    else if (kind === "bottom") add(colorAt(colors, to), row.uncommitted, (b) => b.move_to(x(from), MID).line_to(x(to), ROW_H));
    else add(colorAt(colors, from), fromWip(from), (b) => b.move_to(x(from), 0).line_to(x(from), ROW_H));
  }
  const color = colorAt(colors, lane.more ? SHOWN - 1 : lane.at), ring = row.uncommitted || row.parents.length > 1;
  const dot = ring ? circle(row.uncommitted ? PathBuilder.stroke(LINE).dash_array(DASH) : PathBuilder.stroke(LINE), x(lane.at), MID, DOT)
    : circle(PathBuilder.fill(), x(lane.at), MID, DOT);
  const layer = ({ color: c, path }) => div().absolute().left(0).top(0).w(width).h(ROW_H).child(window.paint_path(path.build(), c));
  return div().relative().w(width).h(ROW_H).flex_none().children([...paths.values(), { color, path: dot }].map(layer));
}

// A tooltip: one line, or a list of them, each as shown() draws it, so a newline inside one is written out.
export const tip = (lines) => [lines].flat().map(shown).join("\n");
const chip = (t, { icon: name, text, strong, state, title }) => h_flex().h(20).px(6).gap(4).flex_none().items_center().rounded(6).bg(t.raised)
  .text_size(11).text_color(strong ? t.foreground : t.muted).tooltip(tip(title))
  .when(Boolean(name), (el) => el.child(icon(name).size(12).flex_none()))
  .child(div().max_w(160).truncate().child(shown(text)))
  .when(Boolean(state), (el) => el.child(mark(t, state)));

// One row, with no handlers (the list has on_item_click). at: { colors, width, now, picked, above: the row above and its
// lane, labels: this row's }.
export function logRow(t, row, lane, { colors, width, now, picked, above, labels }) {
  const merge = !row.uncommitted && row.parents.length > 1;
  const subject = row.uncommitted ? `Uncommitted changes, ${row.files} file${row.files === 1 ? "" : "s"}` : shown(row.subject);
  return h_flex().w_full().h(ROW_H).flex_none().pr(12).gap(8).items_center().when(!row.elsewhere, (el) => el.cursor_pointer())
    .when(picked, (el) => el.bg(t.selected)).hover((el) => el.bg(picked ? t.selected : t.hover))
    .tooltip(row.uncommitted ? tip([subject, row.path]) : tip([row.subject, `${row.author} · ${row.at}`, row.oid]))
    .child(tree(row, lane, above, colors, width))
    .child(div().flex_1().min_w(48).truncate().text_color(merge || row.uncommitted ? t.muted : t.foreground).child(subject))
    .child(h_flex().flex_shrink().min_w(0).gap(4).overflow_hidden().children(labels.map((l) => chip(t, l))))
    .child(h_flex().w(62).flex_none().gap(4).items_center().text_size(12).text_color(t.muted)
      .when(Boolean(row.agents?.length), (el) => el.child(icon("bot").size(12).flex_none().text_color(t.dim)))
      .child(div().min_w(0).truncate().child(row.uncommitted ? "" : shown(row.author))))
    .child(div().w(28).flex_none().text_size(12).text_color(t.dim).child(row.uncommitted ? "" : age(row.at, now)));
}
