// Tickets: you write down what you want, an agent takes it from Spec to Merge, and each piece of it moves across the board
// as its work, its checks, its review or you say so. Nothing is dragged. props().panel: the emergence layout's side panel
// (block "tickets"). props().resident: a 0px block that runs the agents (worker.js), whether or not the board is open.
// Otherwise the New ticket window (new-ticket.js).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, TextareaState } from "gpui-base";
import { checking, layout, nextCommand, openOverlay, props, run, theme, watchFolder } from "herdr";
import { holder } from "./keyboard.js";
import { fitWindow, zoom } from "./window-fit.js";
import { COLUMNS, SEVEN, cardSays, cell, columns, folded, isOpen, redOf, stops, track } from "./board.js";
import { besideBoard, details } from "./details.js";
import { folderName, HARNESS, mark, segments } from "./marks.js";
import { NewTicket } from "./new-ticket.js";
import { dir, makeFolder, readTickets } from "./store.js";
import { agentOf, asksYou, lostAgent, Worker } from "./worker.js";

const SHORT = 24; // characters a narrow card shows beside its name
const WIDE = 800, WHERE = 620; // px of panel the five columns, and a ticket's folder on its line, each need
const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
const kept = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };

export default class Tickets extends View {
  init(_props, cx) {
    if (props()?.resident) { this.resident = true; if (!checking()) new Worker(cx); return; }
    if (!props()?.panel) { this.form = new NewTicket(cx); return; }
    this.handle = cx.focus_handle();
    this.kb = holder({ id: "tickets", panel: true, handle: this.handle, shown: () => this.shown() }, cx);
    cx.spawn(async () => { for (;;) { const c = await nextCommand(); if (c === "new") this.create(); else this.kb.command(c); } });
    this.scroll = ScrollHandle.new();
    this.tickets = null; // not read yet
    this.error = null;
    this.on = null; // the ticket ("T1") or sub-ticket ("T1.2") you're on
    this.open = false; // its details show (details.js)
    this.back = null; // you're writing what should change: the ticket or sub-ticket it's about
    this.words = TextareaState.new({ placeholder: "Say it in your own words", rows: 2 });
    this.words.on("change", (_e, cx) => cx.notify());
    this.words.on("submit", (e, cx) => { if (e.secondary) this.sendBack(cx); });
    this.trouble = null; // why the last decision wasn't kept
    this.deciding = false;
    this.all = false;
    this.repo = null; // only this repository's
    this.choosing = false; // its menu is open
    this.folds = kept("folds");
    this.more = kept("more");
    this.width = 760;
    cx.timer.every(30000, (cx) => { if (this.shown()) cx.notify(); }); // how long ago things were
    cx.spawn((cx) => this.follow(cx));
  }

  shown() { const root = layout(); return !find(root, "panel")?.hidden && find(root, "panel-body")?.active === "tickets"; }

  // Reads the tickets whenever their folder changes. Watching starts before the read, so nothing falls between the two.
  async follow(cx) {
    await makeFolder();
    for (;;) {
      const watch = watchFolder(dir()).catch(() => null);
      await this.load(cx);
      if ((await watch) === null) await cx.sleep(30000); // it can't be watched: looked at now and then
    }
  }

  async load(cx) {
    try { this.tickets = await readTickets(); this.error = null; this.stillWriting(); } catch (e) { this.error = e.message; }
    cx.notify();
  }

  create() { openOverlay({ mod: "tickets", kind: "window", key: "tickets-new", ...fitWindow({ width: 600, height: 560 }, { width: 0.92, height: 0.9 }) }); }

  list() { return (this.tickets ?? []).filter((t) => (this.all || isOpen(t)) && (!this.repo || t.repo === this.repo)); }
  keep() { localStorage.setItem("folds", JSON.stringify(this.folds)); localStorage.setItem("more", JSON.stringify(this.more)); }
  fold(t, shut) { this.folds = { ...this.folds, [t.id]: shut }; if (shut && this.on?.startsWith(`${t.id}.`)) this.on = t.id; this.keep(); }
  // Every ticket down to its line, or every one open with every sub-ticket in it.
  foldAll() {
    const list = this.list(), shut = list.some((t) => !folded(t, this.folds));
    this.folds = { ...this.folds, ...Object.fromEntries(list.map((t) => [t.id, shut])) };
    this.more = { ...this.more, ...Object.fromEntries(list.flatMap((t) => COLUMNS.map(([c]) => [`${t.id}-${c}`, !shut]))) };
    if (shut) this.on = this.on?.split(".")[0] ?? null;
    this.keep();
  }

  key(e, cx) {
    const k = e.keystroke;
    if (this.back) { // the letters are the text box's
      if (k === "escape") this.stopWriting(); else if (k === "cmd-enter") this.sendBack(cx); else return;
      cx.stop_propagation();
      return cx.notify();
    }
    const list = this.list(), at = list.findIndex((t) => t.id === this.on?.split(".")[0]), t = list[at];
    if (k === "down" || k === "up") {
      const all = stops(list, this.folds, this.more), i = all.indexOf(this.on);
      this.on = all[i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + (k === "down" ? 1 : -1)))] ?? null;
      this.trouble = null;
      this.reveal();
    } else if (k === "enter" && this.on) this.pick(this.on, cx);
    else if (k === "left" && t) { if (this.on.includes(".")) this.on = t.id; else this.fold(t, true); }
    else if (k === "right" && t && !this.on.includes(".")) this.fold(t, false);
    else if (k === "n") this.create();
    else if (k === "a") this.all = !this.all;
    else if (k === "c") this.foldAll();
    else if (k === "escape") { if (this.choosing) this.choosing = false; else if (this.open) this.open = false; else if (this.on) this.on = null; else run("tabs-plus.back"); }
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // A press on a ticket or a card opens it; again, closes it.
  pick(key, cx) {
    this.open = !(this.open && this.on === key); this.on = key; this.back = null; this.trouble = null;
    cx.timer.after(50, (cx) => { this.reveal(); cx.notify(); }); // once the details have taken their room
  }

  reveal() { const lane = this.list().findIndex((x) => x.id === this.on?.split(".")[0]); if (lane >= 0) this.scroll.scroll_to_item(lane); }

  render(cx) {
    if (this.resident) return div();
    if (this.form) return this.form.render(theme());
    this.kb.tick(cx);
    const t = theme(), list = this.list(), more = this.details(t), beside = more && besideBoard(this.width), wide = this.width - (beside ? 400 : 0) >= WIDE, now = Date.now(), open = list.some((x) => !folded(x, this.folds));
    return v_flex().id("tickets").track_focus(this.handle).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13).on_key_down((e, cx) => this.key(e, cx)).on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => { this.width = size.width / zoom(); this.height = size.height / zoom(); cx.notify(); })
      .child(this.header(t, list, open))
      .when(this.choosing, (el) => el.child(this.repos(t)))
      .child((beside ? h_flex().items_stretch() : v_flex()).flex_1().min_h(0).child(v_flex().flex_1().min_w(0).min_h(0).when(wide && open, (el) => el.child(this.heads(t, list)))
      .child(v_flex().id("tk-list").flex_1().min_h(0).px(14).pb(24).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(this.error ? [this.quiet(t, "Couldn't read the tickets", this.error)] : !this.tickets ? [] : list.length ? list.map((x) => this.lane(t, x, wide, now))
          : [this.quiet(t, this.repo ? `No tickets in ${folderName(this.repo)}` : "No tickets yet", "Write what you want done. An agent writes a spec and a plan, and starts when you say so.")]))).when(Boolean(more), (el) => el.child(more)));
  }

  quiet(t, title, says) {
    return v_flex().py(64).px(24).gap(4).items_center().child(div().text_size(15).font_semibold().child(title)).child(div().text_color(t.muted).child(says));
  }

  button(t, id, label, icon, tip, onClick) {
    return h_flex().id(id).h(26).px(8).gap(6).flex_none().items_center().rounded(7).text_size(12).text_color(t.muted).cursor_pointer().tooltip(tip).role("button").accessibility_label(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { onClick(); cx.notify(); })
      .child(svg(icon).size(13).flex_none()).when(Boolean(label), (el) => el.child(label));
  }

  header(t, list, open) {
    const all = (this.tickets ?? []).length, active = (this.tickets ?? []).filter(isOpen).length, repos = new Set((this.tickets ?? []).map((x) => x.repo).filter(Boolean));
    const words = this.width >= 560, tip = open ? "Collapse all (C)" : "Expand all (C)";
    return h_flex().h(46).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
      .when(this.width >= 400, (el) => el.child(div().flex_none().text_size(14).font_semibold().child("Tickets")))
      .child(segments(t, "tk-scope", [[false, "Active", active], [true, "All", all]], this.all, (v) => { this.all = v; }))
      .when(repos.size > 1, (el) => el.child(this.button(t, "tk-repo", words ? (this.repo ? folderName(this.repo) : "All repositories") : "", "mods/pr-review/chevron-down.svg", "Show one repository's tickets", () => { this.choosing = !this.choosing; })))
      .child(div().flex_1())
      .child(h_flex().id("tk-new").h(26).px(10).flex_none().items_center().rounded(7).bg(t.solid).text_color(t.solid_foreground).text_size(12).font_medium().cursor_pointer().tooltip("New ticket (N)")
        .hover((s) => s.opacity(0.88)).on_click(() => this.create()).child("New ticket"))
      .when(list.length > 0, (el) => el.child(this.button(t, "tk-fold-all", words ? tip.slice(0, -4) : "", `mods/agent-graph/${open ? "collapse" : "unfold"}.svg`, tip, () => this.foldAll())));
  }

  repos(t) {
    const row = (repo, label) => h_flex().id(`tk-repo-${repo ?? "all"}`).h(28).mx(4).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.repo = repo; this.choosing = false; cx.notify(); })
      .child(div().w(12).flex_none().text_size(12).text_color(t.accent).child(this.repo === repo ? "✓" : "")).child(div().min_w(0).truncate().child(label));
    return v_flex().id("tk-repos").flex_none().mx(12).mt(4).max_w(320).py(4).rounded(8).bg(t.popover).border_1().border_color(t.border)
      .child(row(null, "All repositories")).children([...new Set(this.tickets.map((x) => x.repo).filter(Boolean))].map((r) => row(r, folderName(r))));
  }

  heads(t, list) {
    return h_flex().h(32).flex_none().px(14).gap(8).items_center().text_size(12).text_color(t.muted).children(columns(list).map(({ id, label, n }) =>
      h_flex().flex_1().flex_basis(0).pl(10).gap(7).text_color(id === "approve" && n ? t.blocked : t.muted).child(label).child(div().text_color(t.dim).child(String(n)))));
  }

  // A dot for each stage that's finished, a bar for the one it's in, a ring for each still to come; the one it's in is named.
  track(t, x) {
    const { i, name } = track(x), last = Math.min(i, SEVEN.length - 1);
    return h_flex().gap(8).flex_none().items_center().accessibility_label(`Stage: ${name}`).children(SEVEN.flatMap((_s, k) => [
      div().h(6).w(k === i ? 14 : 6).flex_none().rounded(3).map((el) => (k > i ? el.border_1().border_color(t.dim) : el.bg(k === i ? t.foreground : t.dim))),
      ...(k === last ? [div().flex_none().text_size(12).text_color(t.foreground).child(name)] : [])]));
  }

  lane(t, x, wide, now) {
    if (x.unreadable) return h_flex().id(`tk-${x.id}`).h(42).flex_none().gap(10).items_center().text_color(t.muted).child(svg("mods/pr-review/triangle-alert.svg").size(14).text_color(t.blocked)).child(x.id).child(x.unreadable);
    const shut = folded(x, this.folds), on = this.on === x.id, done = x.parts.filter((p) => p.stage === "done").length, full = this.width >= WHERE;
    const name = h_flex().id(`tk-${x.id}`).h(28).min_w(0).px(8).gap(8).items_center().rounded(7).cursor_pointer().when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.pick(x.id, cx); cx.notify(); }).child(mark(t, x.h, 16)).child(div().min_w(0).truncate().text_size(14).font_semibold().child(x.title)).child(div().flex_none().text_size(12).text_color(t.dim).child(x.id));
    const head = h_flex().h(42).flex_none().gap(4).items_center()
      .child(h_flex().id(`tk-fold-${x.id}`).size(22).flex_none().items_center().justify_center().rounded(6).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover)).role("button")
        .accessibility_label(`${shut ? "Show" : "Hide"} the sub-tickets of ${x.title}`).on_click((_e, cx) => { this.fold(x, !shut); cx.notify(); }).child(svg(`mods/pr-review/chevron-${shut ? "right" : "down"}.svg`).size(13)))
      .child(name)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(full ? folderName(x.repo) : ""))
      .when(x.parts.length > 0 && full, (el) => el.child(div().flex_none().w(86).text_size(12).text_color(t.muted).child(`${done} of ${x.parts.length} done`)))
      .child(h_flex().flex_none().gap(12).when(full, (el) => el.min_w(112).pr(12)).text_size(12).text_color(t.blocked).children([...redOf(x, now), ...(lostAgent(x) ? ["Its agent stopped"] : asksYou(x) ? [`${HARNESS[x.h]?.name ?? "Its agent"} asks you`] : [])].map((s) => div().flex_none().child(s))))
      .when(wide, (el) => el.child(h_flex().w(196).flex_none().child(this.track(t, x))));
    return v_flex().flex_none().when(!shut, (el) => el.pb(18)).child(head)
      .when(!shut && !wide, (el) => el.child(h_flex().pl(4).pb(10).child(this.track(t, x))))
      .when(!shut, (el) => el.child(!x.parts.length ? this.soFar(t, x) : wide
        ? h_flex().gap(8).items_stretch().children(COLUMNS.map(([c]) => this.cards(t, x, c, now, v_flex().flex_1().flex_basis(0).min_w(0).p(5).gap(5).rounded(10).bg(t.popover), wide)))
        : v_flex().gap(8).children(COLUMNS.filter(([c]) => cell(x, c, this.more).show.length).map(([c, label]) => h_flex().gap(8).items_start()
          .child(div().w(92).flex_none().pl(10).pt(8).text_size(12).text_color(c === "approve" ? t.blocked : t.muted).child(label)).child(this.cards(t, x, c, now, v_flex().flex_1().min_w(0).gap(4), wide))))));
  }

  // Before there are sub-tickets: what happens next.
  soFar(t, x) {
    const h = HARNESS[x.h]?.name ?? "An agent";
    const says = x.stopped != null ? "You stopped it before it had a plan." : asksYou(x) ? `${h} has a question for you in its terminal.`
      : agentOf(x) ? `${h} is reading the code. It writes the spec and a plan, and nothing starts until you say so.` : `${lostAgent(x) ? "Its agent stopped" : x.place ? "Its agent is starting" : "No agent has started"}. ${h} writes the spec and a plan first.`;
    return div().px(10).py(14).rounded(10).bg(t.popover).text_color(t.muted).child(says);
  }

  cards(t, x, column, now, box, wide) {
    const { show, rest, open } = cell(x, column, this.more), key = `${x.id}-${column}`;
    return box.children(show.map((p) => this.card(t, x, p, now, wide)))
      .when(rest > 0, (el) => el.child(h_flex().id(`tk-more-${key}`).h(26).px(8).gap(6).items_center().rounded(7).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.more = { ...this.more, [key]: !open }; this.keep(); cx.notify(); }).child(svg(`mods/pr-review/chevron-${open ? "up" : "down"}.svg`).size(13)).child(open ? "Show fewer" : `${rest} more`)));
  }

  card(t, x, p, now, wide) {
    const key = `${x.id}.${p.n}`, on = this.on === key, c = cardSays(x, p, now), ink = c.red ? t.foreground : t.muted;
    const tall = wide || c.says.length > SHORT; // else its words share the name's line
    const line = h_flex().flex_none().gap(8).items_center().text_size(12).text_color(t.muted)
      .child(div().when(tall, (el) => el.flex_1().min_w(0)).text_color(ink).child(c.says))
      .when(c.added != null, (el) => el.child(div().text_color(t.done).child(`+${c.added}`)).when(c.deleted > 0, (el) => el.child(div().text_color(t.blocked).child(`−${c.deleted}`))))
      .when(c.ok === true, (el) => el.child(svg("mods/pr-review/check.svg").size(12).flex_none().text_color(t.done)))
      .when(Boolean(c.when), (el) => el.child(div().flex_none().text_color(c.red ? t.blocked : t.muted).child(c.when)));
    return (tall ? v_flex().gap(wide ? 7 : 3) : h_flex().gap(12)).id(`tk-${key}`).flex_none().w_full().min_w(0).when(wide, (el) => el.min_h(58)).px(10).py(8).justify_between().rounded(7).cursor_pointer().border_1()
      .border_color(on ? t.accent : t.raised).bg(on ? t.selected : t.raised).hover((s) => s.bg(t.selected)).on_click((_e, cx) => { this.pick(key, cx); cx.notify(); })
      .child(h_flex().when(!tall, (el) => el.flex_1().min_w(0)).gap(7).items_start().child(div().flex_none().text_size(12).text_color(t.dim).child(String(p.n))).child(div().flex_1().min_w(0).child(p.name))).child(line);
  }

  async close() { this.form?.closed(); }
}
Object.assign(Tickets.prototype, details);
