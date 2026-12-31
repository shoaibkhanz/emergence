// Trails: a row per agent on a time axis, under its repo as on the Map, what each started in rows under it. A line is work, a
// dotted one waiting for you, a gap a time nothing is known of (history.js). Methods of AgentGraph (main.js).
//
// It scrolls by itself (this.scrollY), as the Map pans: only the rows on screen are drawn, however many there are, and
// an agent's name can stay at the top while its rows go by, which Herdr's own scrolling can't do.

import { Background, div, svg, image, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ago, ctxFigure, calls, costLabel, mix, summary, STATE_WORD } from "./lib.js";
import { stretches, ticks, pack } from "./history.js";
import { AXIS, GAP, REPO, columns, rowsIn, stickTo, scrollFor, isAgent } from "./trails-lib.js";
import { spanOf } from "./rows.js";
import { toneOf, kidStateEl, kidCost, kidName } from "./kid.js";
import { alpha, ring, tick, hollow, needsYou } from "./marks.js";
import { clock } from "./detail-head.js";
import { ESTIMATE, ICON } from "./facts.js";
import { ticketChip, ticketOn } from "./ticket-chip.js";

const HOUR = 3_600_000;
const SIGN = 20; // a fold's or a script's sign before its name: a row without one starts where their names do
const IN = 9; // an agent's row: its place in the panel and its outline, which its line is measured from
const nowLine = (t, x, top, h) => div().absolute().left(x - 1).top(top).w(1).h(h).bg(mix(t.background, t.accent, 0.35)); // opaque: its pieces overlap, or zoom leaves gaps between them

export function trails(t, P) {
  const { width: W, height: H } = this.area, now = this.now, c = columns(W), view = Math.max(0, H - AXIS), Z = this.Z;
  this.scrollY = scrollFor(P, this.want, this.scrollY ?? 0, view);
  this.want = null;
  this.placed = P;
  const span = this.range * HOUR, axis = { ...c, W, len: c.x1 - c.x0, now, from: now - span, x: (at) => c.x0 + Math.max(0, Math.min(1, (at - now + span) / span)) * (c.x1 - c.x0) };
  const y0 = this.scrollY, seen = (r) => r.y - y0 + r.h > stickTo(r.lane, y0) + r.lane.h && r.y < y0 + view; // not under its agent's name
  const kids = P.rows.filter((r) => r.d && seen(r)), heads = P.lanes.filter((l) => l.end > y0 && l.y < y0 + view);
  const move = (to, cx) => { this.scrollY = to; cx.notify(); };
  return div().id("ag-trails").flex_1().min_w(0).min_h(0).relative().overflow_hidden().bg(t.background)
    .on_scroll_wheel((e, cx) => move(this.scrollY - (e.delta_lines ? e.delta_lines.y * 40 : e.delta.y / Z), cx))
    .on_mouse_move((e, cx) => { if (this.thumb) move(this.thumb.from + ((e.position.y - this.thumb.y) / Z) * (P.height / view), cx); })
    .on_mouse_up("left", () => { this.thumb = null; })
    .on_hover((on) => { if (!on) this.thumb = null; })
    .when(!c.narrow, (el) => el.child(nowLine(t, c.x1, AXIS, view))) // narrow: it would run through the figures
    .child(div().absolute().left(0).top(AXIS).w(W).h(view).overflow_hidden()
      .children(P.lanes.filter((l) => l.lead && l.y > y0 && l.y - REPO < y0 + view).map((l) => this.repoHead(t, l, l.y - REPO - y0, W)))
      .children(kids.map((r) => this.kidRow(t, r, r.y - y0, axis)))
      .children(heads.map((l) => this.laneHead(t, l, stickTo(l, y0), axis)))
      .when(P.height > view, (el) => el.child(this.scrollThumb(t, P.height, view))))
    .child(hours(t, axis, this.range));
}

/** The rows you can read now, top to bottom: ids. */
export function rowsShown() { return this.placed && this.area ? rowsIn(this.placed, this.scrollY, this.area.height - AXIS) : []; }

// The hours along the top, and "now" at the right.
function hours(t, axis, range) {
  const label = (left, w, text) => div().absolute().left(left).top(0).w(w).h(AXIS).flex().items_center().whitespace_nowrap().text_size(11.5).child(text);
  return div().absolute().left(0).top(0).w(axis.W).h(AXIS).border_b(1).border_color(t.border).bg(t.background).text_color(t.dim)
    .children(ticks(range, axis.now, axis.len).map(([at]) => label(axis.x(at) - 24, 48, clock(at)).justify_center()))
    .child(label(axis.x1 - 40, 40, "now").justify_end().font_medium().text_color(t.accent));
}

export function scrollThumb(t, height, view) {
  const h = Math.max(28, (view * view) / height), top = (this.scrollY / (height - view)) * (view - h);
  return div().id("ag-thumb").absolute().right(2).top(top).w(8).h(h).cursor_pointer()
    .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.thumb = { y: e.position.y, from: this.scrollY }; })
    .child(div().absolute().right(1).top(0).w(4).h(h).rounded(2).bg(t.input));
}

// Hairlines, lit by time: faint where they began and full at now, so the eye runs along them to what's happening.
const HERE = 0.55, SPECK = 2.5, SURGE = 110; // a run too short to be a line is a small dot; the light that surges up to now, at its longest
const fades = new Map(), fade = (c, from, to) => { const k = `${c}${from}|${to}`; return fades.get(k) ?? fades.set(k, Background.linear_gradient(90, alpha(c, from), alpha(c, to))).get(k); };
const lit = (axis, x) => Math.round((0.35 + 0.65 * Math.max(0, Math.min(1, (x - axis.x0) / axis.len)) ** 2) * 20) / 20; // twentieths: few gradients, each made once
const streak = (paint) => window.paint_path(PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build(), paint).absolute().h(1);
/** One run from x to x + w (the panel's own x), drawn in a row that starts `off` in. */
const bar = (axis, off, x, w, mid, color) => {
  if (w > SPECK) return streak(fade(color, lit(axis, x), lit(axis, x + w))).left(x - off).top(mid - 0.5).w(w);
  return div().absolute().left(x - off).top(mid - SPECK / 2).size(SPECK).rounded(SPECK / 2).bg(alpha(color, lit(axis, x)));
};

// Which harness an agent runs in.
const markOf = (t, { program: p }, size) => (!p?.icon ? null : p.tint ? svg(p.icon).size(size).flex_none().text_color(t.foreground) : image(p.icon).w(size).h(size).flex_none());

// An agent that another agent started: a row under it, with what a lane says (its harness, how it stands, its time, its
// cost and context, whether you're on it).
export function agentRow(t, { d, h, depth }, top, axis) {
  const { narrow, W } = axis, warn = this.cardConflicts(d), mark = markOf(t, d, 14), left = 27 + (mark ? 0 : SIGN) + depth * 14;
  const known = stretches(this.changes?.[d.id], this.subs[d.id]?.active, axis.now), live = d.status === "working" || d.status === "blocked";
  const name = h_flex().flex_1().min_w(0).gap(6).items_center().when(!!mark, (el) => el.child(mark))
    .child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(d.name)).when(warn.length > 0, (el) => el.child(this.warn(t, `w-${d.id}`, warn, 1, false)));
  const state = this.laneState(t, d, axis.now), spent = this.laneSpent(t, d);
  const el = div().id(`tr-${d.id}`).absolute().left(8).top(top).w(W - 16).h(h).rounded(7).border_1().border_color(alpha(d.here ? t.accent : t.border, d.here ? HERE : 0)).cursor_pointer()
    .when(this.sel === d.id, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover)).tooltip(this.tip(d))
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.h.focus(); this.inDock = false; })
    .on_click((_e, cx) => { this.sel = d.id; this.open(d, cx); cx.notify(); })
    .children(this.laneLine(t, d, known, this.subs[d.id]?.startedAt, live, axis, narrow ? h - 7 : 14));
  if (narrow) return el.child(h_flex().absolute().left(left).top(0).w(W - 16 - left - 13).h(22).gap(8).items_center().child(name).child(state).child(spent));
  return el.child(h_flex().absolute().left(left).top(3).w(axis.x0 - 8 - left - 13).h(22).items_center().child(name))
    .child(v_flex().absolute().right(5).top(3).w(axis.right).child(h_flex().h(22).items_center().child(state)).child(spent));
}

// What an agent started: one sub-agent or script, or the row that folds the rest of its kind.
export function kidRow(t, row, top, axis) {
  if (isAgent(row.d)) return this.agentRow(t, row, top, axis);
  const { d, h, depth } = row;
  const { narrow, W } = axis, sel = this.sel === d.id, open = this.dock?.id === d.id, warn = this.cardConflicts(d), cost = kidCost(d), left = 28 + (d.group || d.shell ? 0 : SIGN) + depth * 14, mid = narrow ? 27 : 12;
  const jobs = (d.group ? d.inside : [d]).map((k) => ({ k, ...spanOf(k, axis.now) })).filter((j) => j.to != null && j.to > axis.from);
  const lines = d.group ? pack(jobs) : jobs.map((j) => [j, 0]);
  const [first, step] = !d.group ? [mid + 2, 0] : narrow ? [24, 3] : [6.5, 5];
  const doing = d.sub?.running && d.sub.action, room = jobs[0] ? axis.x(jobs[0].from) - axis.x0 - 10 : 0; // what it's doing now, in the empty part of its line
  const el = div().id(`tr-${d.id}`).absolute().left(8).top(top).w(W - 16).h(h).rounded(7).cursor_pointer()
    .when(open || sel, (el) => el.bg(open ? t.selected : t.hover)).hover((s) => s.bg(open ? t.selected : t.hover)).tooltip(this.tip(d))
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.h.focus(); this.inDock = false; })
    .on_click((_e, cx) => { this.sel = d.id; this.open(d, cx); cx.notify(); })
    .children(lines.map(([j, line]) => bar(axis, 8, axis.x(j.from), axis.x(j.to) - axis.x(j.from), first + line * step, toneOf(t, j.k))));
  const name = this.branchTag(t, kidName(t, d), d, 1).when(warn.length > 0, (el) => el.child(this.warn(t, `w-${d.id}`, warn, 1, false)));
  const state = kidStateEl(t, d, axis.now), price = cost ? [div().min_w(0).truncate().text_size(12).text_color(t.dim).child(cost)] : [];
  if (narrow) return el.child(h_flex().absolute().left(left).top(0).w(W - 16 - left - 12).h(22).gap(8).items_center().child(name).child(state).children(W < 420 ? [] : price));
  return el.child(h_flex().absolute().left(left).top(0).w(axis.x0 - 8 - left - 12).h(h).items_center().child(name))
    .when(!!doing && room > 90, (el) => el.child(h_flex().absolute().left(axis.x0 - 8).top(0).w(room).h(h).items_center().justify_end().child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(doing))))
    .child(h_flex().absolute().right(6).top(0).w(axis.right).h(h).gap(8).items_center().child(state).child(div().flex_1()).children(price));
}

// A repo's name over its agents, or "Not in git" over folders': the Map's repo card, in a line.
export function repoHead(t, { r, y }, top, W) {
  const none = r.kind === "none";
  return h_flex().id(`rp-${r.id}`).absolute().left(8).top(top).w(W - 16).h(REPO).px(6).gap(8).items_center().when(y > REPO, (el) => el.border_t_1().border_color(t.border))
    .when(!none, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(`Every worktree of ${r.name}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.worktrees(r); }))
    .child(svg(ICON(none ? "folder" : "repo")).size(14).flex_none().text_color(t.muted))
    .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(none ? t.muted : t.foreground).child(r.name))
    .when(!!r.machine, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(`on ${r.machine}`)));
}

// An agent's own row. Its time: what was seen, else the stretches its transcript shows.
export function laneHead(t, lane, top, axis) {
  const { a, w, r } = lane, { narrow, W } = axis, now = axis.now, scan = this.subs[a.id], git = w.kind === "worktree";
  const known = stretches(this.changes?.[a.id], scan?.active, now), live = a.status === "working" || a.status === "blocked";
  const line = narrow ? lane.h - 8 : 20, icon = a.program?.icon, L = icon ? 42 : 19, wide = W - 16;
  const mark = markOf(t, a, 16);
  const place = h_flex().w_full().h(18).gap(4).items_center().text_size(12).text_color(w.here ? t.accent : t.muted) // here: the sidebar's cursor is on this space or worktree
    .child(div().id(`br-of-${a.id}`).flex_1().min_w(0).truncate().tooltip(this.placeTip(w)).child(git ? w.branch ?? "detached" : w.name))
    .children([git && ticketOn(w.top, r.machine)].filter(Boolean).map((id) => ticketChip(t, id)))
    .when(!!a.folded, (el) => el.child(div().id(`in-${a.id}`).flex_none().text_color(t.dim).tooltip(summary(a.below)).child(`${a.inside.reduce((n, k) => n + (k.group ? k.inside.length : 1), 0)} inside`)));
  const name = h_flex().w_full().h(22).gap(7).items_center().child(this.chevron(t, a, 1)).when(!!mark, (el) => el.child(mark))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(a.name));
  const state = this.laneState(t, a, now), spent = this.laneSpent(t, a);
  const more = h_flex().h(20).gap(8).items_center().overflow_hidden().text_size(12).text_color(t.dim).children(this.laneMore(t, lane));
  const el = div().id(`tr-${a.id}`).absolute().left(8).top(top).w(wide).h(lane.h).rounded(7).bg(this.sel === a.id ? t.selected : t.background).border_1()
    .border_color(alpha(a.here ? t.accent : t.border, a.here ? HERE : 0)).when(!a.ended || a.foldable, (el) => el.cursor_pointer().hover((s) => s.bg(this.sel === a.id ? t.selected : t.hover))).tooltip(this.laneTip(lane))
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.h.focus(); this.inDock = false; })
    .on_click((_e, cx) => { this.sel = a.id; this.open(a, cx); cx.notify(); })
    .when(!narrow, (el) => el.child(a.here ? nowLine(t, axis.x1 - IN, 0, lane.h - 2) : nowLine(t, axis.x1 - IN, -3, lane.h + 4)))
    .children(this.laneLine(t, a, known, scan?.startedAt, live, axis, line));
  if (narrow) return el.child(v_flex().absolute().left(4).top(4).w(wide - 12)
    .child(name).child(h_flex().w_full().pl(L).gap(8).items_center().child(state).child(div().flex_1()).child(spent)) // the name has its own line
    .child(place.pl(L)).child(more.w_full().pl(L)));
  return el.child(v_flex().absolute().left(4).top(8).w(axis.x0 - 8 - 4 - 12).child(name).child(place.pl(L)))
    .child(more.absolute().left(axis.x0 - 8).top(31).w(axis.len))
    .child(v_flex().absolute().right(5).top(8).w(axis.right).child(h_flex().h(22).items_center().child(state)).child(spent));
}

// Its line: work, waits, where the session began, and how it stands now.
export function laneLine(t, a, known, began, live, axis, y) {
  const ink = live ? t.working : t.done, at = (when) => axis.x(when) - IN, end = known.at(-1), out = [];
  for (const [from, to, what] of known) {
    if (to <= axis.from) continue;
    const x = at(from), w = Math.max(3, at(to) - x);
    out.push(what === "work" ? bar(axis, IN, x + IN, w, y, ink)
      : div().absolute().left(x).top(y - 2).w(w).h(4).child(window.paint_path(PathBuilder.stroke(1).dash_array([1.5, 4]).move_to(0, 2).line_to(w, 2).build(), fade(t.blocked, lit(axis, x + IN), lit(axis, x + IN + w)))));
  }
  const dot = (x, size) => div().absolute().left(x - size / 2).top(y - size / 2).size(size).rounded(size / 2);
  if (began != null && began > axis.from) out.push(dot(at(began), 5).bg(t.background).border(1).border_color(t.muted));
  if (a.status === "blocked") out.push(dot(at(axis.now), 9).bg(t.background).border(1).border_color(t.blocked), dot(at(axis.now), SPECK).bg(t.blocked));
  else if (a.status === "working") {
    const run = end?.[2] === "work" ? Math.min(SURGE, at(end[1]) - at(end[0])) : 0;
    if (run > 24) out.push(div().absolute().right(axis.W - 16 - 2 - at(axis.now)).top(y - 0.5).h(1).w(run).overflow_hidden().loop("width", { from: run * 0.15, to: run, period: 2600 })
      .child(streak(fade(t.foreground, 0, 1)).left(0).top(0).w_full()));
    out.push(dot(at(axis.now), 9).bg(alpha(ink, 0.18)), dot(at(axis.now), 3).bg(t.foreground));
  }
  else if (end && end[1] > axis.from) out.push(dot(at(end[1]), 3).bg(ink));
  return out;
}

// "Needs you 12m", "Working 43m", "Finished 6m ago". z: the Map's zoom.
export function laneState(t, a, now, z = 1) {
  const time = a.since != null ? ago(a.since, now) : null, for_ = time && time !== "now" ? ` ${time}` : "", was = time ? (time === "now" ? " just now" : ` ${time} ago`) : "";
  if (a.status === "blocked") return needsYou(t, `${STATE_WORD.blocked}${for_}`, z);
  const [sign, words] = a.ended ? [hollow(t, z), `Ended ${ago(a.ended, now) === "now" ? "just now" : `${ago(a.ended, now)} ago`}`] : !a.agent ? [null, a.kind]
    : a.status === "working" ? [ring(t, z), `${STATE_WORD.working}${for_}`] : a.status === "done" ? [tick(t, z), `${STATE_WORD.done}${was}`] : [hollow(t, z), `${STATE_WORD.idle}${for_}`];
  return h_flex().h(20 * z).flex_none().gap(6 * z).items_center().text_size(12 * z).text_color(a.status === "working" ? t.foreground : t.muted).when(!!sign, (el) => el.child(sign)).child(words ?? "");
}

// Its cost, and how full its context is: the share of the way to compacting.
export function laneSpent(t, a, z = 1) {
  const cost = costLabel(a.m ?? a.total), read = this.ctx?.[a.id], fig = ctxFigure(read, a.program?.name ?? read?.harness);
  const ink = fig && ({ warn: t.working, near: t.working, crit: t.blocked }[fig.level] ?? t.muted);
  return h_flex().h(18 * z).flex_none().gap(7 * z).items_center().text_size(12 * z).text_color(t.dim).when(!!cost, (el) => el.child(div().flex_none().child(cost)))
    .when(!!fig, (el) => el.child(h_flex().id(`ctx-${a.id}`).flex_none().gap(5 * z).items_center()
      .child(div().w(20 * z).h(2 * z).rounded(z).overflow_hidden().bg(t.input).child(div().h(2 * z).w(Math.min(20, Math.max(1, (parseFloat(fig.short) / 100) * 20 || 0)) * z).bg(ink)))
      .child(div().text_color(fig.level === "ok" ? t.dim : ink).child(fig.short))));
}

// Beside or under its line: what two agents both edited, its pull request, ahead and behind, its tool calls, who works in its worktree.
export function laneMore(t, { a, w }) {
  const own = this.cardConflicts(a), files = [...new Set([...own, ...this.worktreeConflicts(w)])];
  const ab = [w.ahead && `↑${w.ahead}`, w.behind && `↓${w.behind}`].filter(Boolean).join(" "), n = (a.m ?? a.total).tools;
  return [...(files.length ? [this.warn(t, `w-${a.id}`, files, 1, true)] : []), ...(w.pr && w.pr.state !== "none" ? [this.chip(t, { ...w, id: a.id }, 1)] : []),
    ...(ab ? [div().flex_none().child(ab)] : []), ...(n ? [div().flex_none().child(calls(n))] : []),
    ...(this.owners.has(w.id) ? [this.workedBy(t, w, w.path, 12, a.id)] : [])];
}

export function laneTip({ a, w, r }) {
  return [a.name, r.kind === "none" ? null : `In ${r.name}`, a.agent && !a.ended ? STATE_WORD[a.status] : null, this.tip(a), a.folded && `Inside: ${summary(a.below)}`, w.agents.length > 1 && this.totalLine(w.total) && `Everything in ${w.name}: ${this.totalLine(w.total)}`].filter(Boolean).join("\n");
}
export function placeTip(w) {
  const total = this.totalLine(w.total);
  return [w.path, total && `Everything in it: ${total}`, w.total.estimate && ESTIMATE].filter(Boolean).join("\n");
}
