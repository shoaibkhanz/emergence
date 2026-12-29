// How the Git log draws one row: its part of the tree, its subject, labels, author and age. It's given everything it
// draws, and calls nothing of Herdr's: a virtual list's rows mustn't. log-view.js puts the rows in the list.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { icon, mark, shown, tint } from "./ui.js";
import { ago } from "./lib.js";

export { shown, writtenOut } from "./ui.js";
// A row's height. Under TALL px of width a message has a line to itself, and the rest goes under it.
const TALL = 480;
export const rowHeight = (rowWidth) => (rowWidth < TALL ? 52 : 34);
const FIRST = 11, GAP = 14; // the first lane's middle, and the space between lanes
const LINE = 1.5, DOT = 3.5, DASH = [2, 2];
const SHOWN = 8; // places drawn: the last can stand for several lanes, so it's dimmed
const DARK = ["#d6d6da", "#92b4ff", "#c3a5cc", "#8dc0b6"];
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
function tree(row, lane, above, colors, width, height) {
  const paths = new Map(), MID = height / 2;
  const add = (color, dashed, draw) => {
    const key = `${color}${dashed ? " dashed" : ""}`;
    paths.set(key, { color, path: draw(paths.get(key)?.path ?? (dashed ? PathBuilder.stroke(LINE).dash_array(DASH) : PathBuilder.stroke(LINE))) });
  };
  const fromWip = (place) => above?.row.uncommitted && above.lane.at === place;
  for (const [kind, from, to] of lane.pieces) {
    if (kind === "top") add(colorAt(colors, from), fromWip(from), (b) => b.move_to(x(from), 0).line_to(x(to), MID));
    else if (kind === "bottom") add(colorAt(colors, to), row.uncommitted, (b) => b.move_to(x(from), MID).line_to(x(to), height));
    else add(colorAt(colors, from), fromWip(from), (b) => b.move_to(x(from), 0).line_to(x(from), height));
  }
  const color = colorAt(colors, lane.more ? SHOWN - 1 : lane.at), ring = row.uncommitted || row.parents.length > 1;
  const dot = ring ? circle(row.uncommitted ? PathBuilder.stroke(LINE).dash_array(DASH) : PathBuilder.stroke(LINE), x(lane.at), MID, DOT)
    : circle(PathBuilder.fill(), x(lane.at), MID, DOT);
  const layer = ({ color: c, path }) => div().absolute().left(0).top(0).w(width).h(height).child(window.paint_path(path.build(), c));
  return div().relative().w(width).h(height).flex_none().children([...paths.values(), { color, path: dot }].map(layer));
}

// A tooltip: one line, or a list of them, each as shown() draws it, so a newline inside one is written out.
export const tip = (lines) => [lines].flat().map(shown).join("\n");
const TEXT_MAX = 160, TEXT_MIN = 40; // a label's text at most, and at least when it shrinks to fit
const chip = (t, { icon: name, text, strong, state, title, cap = TEXT_MAX }) => h_flex().h(20).px(6).gap(4).flex_none().items_center().rounded(6).bg(t.raised)
  .text_size(11).text_color(name === "arrow-up" ? t.working : strong ? t.foreground : t.muted).tooltip(tip(title))
  .when(Boolean(name), (el) => el.child(icon(name).size(12).flex_none()))
  .child(div().max_w(cap).truncate().child(shown(text)))
  .when(Boolean(state), (el) => el.child(mark(t, state)));

// A chip's width, from its padding, icon and mark, and a guess at its text's: 0.6em of 11 px a character.
// ponytail: wide (CJK) glyphs run past the guess. Where labels are fitted, their text is cut by its max_w; where all
// fit as they are, the last chip can run past the row's room, and the labels' box cuts it.
const textW = (text) => Math.min(TEXT_MAX, Math.ceil(shown(text).length * 6.6));
const frameW = ({ icon: name, state }) => 12 + (name ? 16 : 0) + (state ? 4 + (state === "blocked" ? 7 : 12) : 0);
const plus = (texts) => ({ icon: null, text: `+${texts.length}`, strong: false, state: null, title: texts, cap: textW(`+${texts.length}`) });
const chipW = (l) => frameW(l) + (l.cap ?? textW(l.text));
const allW = (labels) => labels.reduce((n, l) => n + chipW(l), 0) + 4 * Math.max(0, labels.length - 1); // 4 px apart

// The labels that fit in `room` px, whole, in order: when they don't all fit, as many as do (the last can shrink to
// TEXT_MIN), then "+N" with the rest, after any labelsOf already put there. Each is then given its text's width as its
// cap, so none is wider than counted.
export function fitLabels(labels, room) {
  if (allW(labels) <= room) return labels;
  const more = labels.at(-1)?.icon === null ? [labels.at(-1).title].flat() : [];
  const own = more.length ? labels.slice(0, -1) : labels, out = [];
  const tail = (from) => { const rest = [...own.slice(from).map(({ text }) => text), ...more]; return rest.length ? [plus(rest)] : []; };
  for (const [i, l] of own.entries()) {
    const free = room - allW([...out, { ...l, cap: 0 }, ...tail(i + 1)]);
    if (free < Math.min(TEXT_MIN, textW(l.text))) break;
    out.push({ ...l, cap: Math.min(textW(l.text), free) });
    if (free < textW(l.text)) break; // it shrank: the rest go in "+N"
  }
  const drawn = [...out, ...tail(out.length)];
  return allW(drawn) <= room ? drawn : out;
}

// What's left of a row's width for its subject and labels: less the tree, 12 px at the right, four 8 px gaps, the
// author's 62 and the age's 28. The subject keeps half of it, and never under 120 px while there's that much.
const FIXED = 12 + 4 * 8 + 62 + 28;
const subjectFloor = (room) => Math.min(room, Math.max(room / 2, 120));
const UNDER = 12 + 2 * 8 + 106; // a tall row's second line has the labels, then the bot and author: 106 px at most

// One row, with no handlers (the list has on_item_click). at: { colors, width (the tree's), rowWidth, now, picked,
// away: the keys are in its files, so a picked row has the hover colour; above: the row above and its lane, labels: this row's }.
export function logRow(t, row, lane, { colors, width, rowWidth, now, picked, away, above, labels: all }) {
  const merge = !row.uncommitted && row.parents.length > 1, height = rowHeight(rowWidth), tall = rowWidth < TALL;
  const subject = row.uncommitted ? `Uncommitted changes, ${row.files} file${row.files === 1 ? "" : "s"}` : shown(row.subject);
  const room = Math.max(0, rowWidth - width - FIXED), floor = tall ? 0 : subjectFloor(room), labels = fitLabels(all, tall ? Math.max(0, rowWidth - width - UNDER) : room - floor);
  const message = div().flex_1().min_w(floor).truncate().text_color(merge || row.uncommitted ? t.muted : t.foreground).child(subject);
  const chips = h_flex().flex_shrink(1).min_w(0).gap(4).overflow_hidden().children(labels.map((l) => chip(t, l)));
  const by = h_flex().flex_none().gap(4).items_center().text_size(12).text_color(t.muted)
    .when(Boolean(row.agents?.length), (el) => el.child(icon("bot").size(12).flex_none().text_color(t.dim)))
    .child(div().min_w(0).truncate().child(row.uncommitted ? "" : shown(row.author)));
  const old = div().flex_none().text_size(12).text_color(t.dim).child(row.uncommitted ? "" : age(row.at, now));
  const box = h_flex().w_full().h(height).flex_none().pr(12).gap(8).items_center().when(!row.elsewhere, (el) => el.cursor_pointer())
    .when(picked, (el) => el.bg(away ? t.hover : t.selected)).hover((el) => el.bg(picked ? t.selected : t.hover))
    .tooltip(row.uncommitted ? tip([subject, row.path]) : tip([row.subject, `${row.author}, ${row.at}`, row.oid]))
    .child(tree(row, lane, above, colors, width, height));
  if (!tall) return box.children([...(labels.length ? [chips] : []), message, by.w(62), old.w(28)]); // no labels, no gap for them
  return box.child(v_flex().flex_1().min_w(0).gap(4)
    .child(h_flex().gap(8).items_center().child(message).child(old))
    .child(h_flex().h(20).gap(8).items_center().when(labels.length > 0, (el) => el.child(chips)).child(by.max_w(106))));
}
