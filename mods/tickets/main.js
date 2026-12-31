// Tickets: you write down what you want, an agent takes it from Spec to Merge, and it moves across the board as its
// work, its checks or you say so. Nothing is dragged. What its agent has started (sub-agents) is listed under it. props().panel: the emergence layout's side panel
// (block "tickets"). props().resident: a 0px block that runs the agents (worker.js), whether or not the board is open.
// props().full: the same board in a window over all of Herdr's. Otherwise the New ticket window (new-ticket.js).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, TextareaState } from "gpui-base";
import { checking, closeOverlay, nextCommand, openOverlay, props, run, shared, theme, watchFolder } from "herdr";
import { holdKeyboard } from "./dialog.js";
import { holder } from "./keyboard.js";
import { fitWindow, zoom } from "./window-fit.js";
import { askView } from "./ask-view.js";
import { approvedFoot } from "./approved.js";
import { COLUMNS, ago, cardSays, columns, folded, isOpen, kidsOn, many, partTone, stageAside, stepNow, stops, ticketTone } from "./board.js";
import { comments } from "./comments.js";
import { details } from "./details.js";
import { readKids, readSent } from "./kids.js";
import { isOver } from "./lib.js";
import { menu } from "./menu.js";
import { nameOf } from "./programs.js";
import { bar, dotted, folderName, mark, segments } from "./marks.js";
import { NewTicket } from "./new-ticket.js";
import { lastLook } from "./last-look.js";
import { ownWords } from "./own-words.js";
import { Page } from "./page.js";
import { panelShows } from "./panel.js";
import { reviewView } from "./review-view.js";
import { dir, makeFolder, readTickets } from "./store.js";
import { work } from "./work.js";
import { pullSaid } from "./pull.js";
import { EVERY, Worker, agentOf, enabled, heldBy, yoursNow } from "./worker.js";

const WIDE = 800; // px of panel the five columns need; narrower, they're under each other
const ASK_MS = 10_000; // a press on a ticket's number older than this was for a board that never showed
const KIDS_EVERY = 5000; // ms between looks at what the agents started
const kept = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };

export default class Tickets extends View {
  init(_props, cx) {
    if (!props()?.panel && !props()?.resident && !enabled()) { this.off = true; cx.timer.after(0, () => { closeOverlay(props()?.overlay); run("mod.open", { name: "emergence-settings" }); }); return; } // its switch is there
    if (props()?.resident) { this.resident = true; if (!checking()) new Worker(cx); return; }
    this.full = Boolean(props()?.full);
    if (!props()?.panel && !this.full) { this.form = new NewTicket(cx); return; }
    this.handle = cx.focus_handle();
    this.kb = holder({ id: "tickets", panel: !this.full, handle: this.handle, shown: () => this.shown() }, cx);
    cx.spawn(async () => { for (;;) { const c = await nextCommand(); if (c === "new") this.create(); else this.kb.command(c); } });
    if (this.full) this.dialog = holdKeyboard(cx, () => this.handle.focus());
    this.scrolls = Object.fromEntries(["list", ...COLUMNS.map(([c]) => c)].map((c) => [c, ScrollHandle.new()]));
    this.kids = {}; // ticket -> its agent's sub-agents
    this.sent = {}; // sub-agent -> what it was told (kids.js), once its ticket has been open
    this.stands = {}; // approved ticket -> where the branch it goes into stands (approved.js)
    this.merging = null; // the ticket you're having the last look at before it goes in
    this.tickets = null; // not read yet
    this.error = null;
    this.on = props()?.on ?? null; // the ticket ("T1") or its sub-ticket ("T1.2") you're on
    this.open = Boolean(this.on); // its page shows (details.js)
    this.back = null; // you're writing what should change: the ticket or sub-ticket it's about
    this.words = TextareaState.new({ placeholder: "Say it in your own words", rows: 2 });
    this.words.on("change", (_e, cx) => cx.notify());
    this.words.on("submit", (e, cx) => { if (e.secondary) this.sendBack(cx); });
    this.noting = null; // the line of a plan you're commenting on: { id, plan, line } (comments.js)
    this.note = TextareaState.new({ placeholder: "What should change here", rows: 2 });
    this.note.on("change", (_e, cx) => cx.notify());
    this.writing = null; // what you're putting in your own words (own-words.js)
    this.picks = kept("picks");
    this.trouble = null; // why the last decision wasn't kept
    this.deciding = false;
    this.all = false;
    this.repo = null; // only this repository's
    this.choosing = false; // its menu is open
    this.folds = kept("folds");
    this.more = kept("more");
    this.width = 760;
    this.page = new Page(() => ({ width: this.width, height: this.height ?? 800 }), () => this.handle.focus());
    cx.timer.every(30000, (cx) => { if (this.shown()) cx.notify(); }); // how long ago things were
    cx.timer.every(KIDS_EVERY, (cx) => { if (this.shown()) this.look(cx); });
    cx.spawn((cx) => this.follow(cx));
  }

  shown() { return this.full || panelShows("tickets"); }

  // Reads the tickets whenever their folder changes. Watching starts before the read, so nothing falls between the two.
  async follow(cx) {
    while (!enabled()) await cx.sleep(EVERY);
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
    this.look(cx);
  }

  // What the agents have started, and whether approved work can go in. One look at a time; one that fails keeps what the last one found.
  look(cx) {
    if (this.looking) return;
    this.looking = true;
    cx.spawn(async (cx) => {
      try {
        const kids = await readKids(this.tickets ?? []);
        if (kids && JSON.stringify(kids) !== JSON.stringify(this.kids)) { this.kids = kids; cx.notify(); }
        const told = this.open ? await readSent(this.kids[this.on?.split(".")[0]] ?? [], this.sent) : {};
        if (Object.keys(told).length) { this.sent = { ...this.sent, ...told }; cx.notify(); }
        if (await this.readCode()) cx.notify();
        const stands = await this.stand();
        if (JSON.stringify(stands) !== JSON.stringify(this.stands)) { this.stands = stands; cx.notify(); }
      } catch (e) { console.error("tickets: looking around:", e); } finally { this.looking = false; }
    });
  }

  create() { openOverlay({ mod: "tickets", kind: "window", key: "tickets-new", ...fitWindow({ width: 600, height: 800 }, { width: 0.92, height: 0.9 }) }); }

  // The whole of Herdr's window, or back to the panel.
  resize() { this.keepNote(); if (this.full) this.dialog.dismiss(); else openOverlay({ mod: "tickets", kind: "window", key: "tickets-full", props: { full: true, on: this.open ? this.on : null }, ...fitWindow({ width: Infinity, height: Infinity }, { width: 0.97, height: 0.95 }) }); }

  list() { return (this.tickets ?? []).filter((t) => (this.all || isOpen(t, Date.now())) && (!this.repo || t.repo === this.repo)); }
  keep() { localStorage.setItem("folds", JSON.stringify(this.folds)); localStorage.setItem("more", JSON.stringify(this.more)); }
  fold(t, shut) { this.folds = { ...this.folds, [t.id]: shut }; this.keep(); }
  // Every card down to its name and how far it is, or every one open, and on their pages every sub-agent.
  foldAll() {
    const list = this.list(), shut = list.some((t) => !folded(t, this.folds));
    this.folds = { ...this.folds, ...Object.fromEntries(list.map((t) => [t.id, shut])) };
    this.more = { ...this.more, ...Object.fromEntries(list.flatMap((t) => [t.id, ...(t.parts ?? []).map((p) => `${t.id}.${p.n}`)]).map((key) => [key, !shut])) };
    this.keep();
  }

  key(e, cx) {
    const k = e.keystroke;
    if (this.back) { // the letters are the text box's
      if (k === "escape") this.stopWriting(); else if (k === "cmd-enter") this.sendBack(cx); else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (this.writingNote() || this.writing) {
      if (k === "escape") { if (this.writing) this.stopWords(); else this.stopNote(); } else if (k === "cmd-enter") { if (this.writing) this.keepWords(); else { this.keepNote(); this.handle.focus(); } } else return;
      cx.stop_propagation();
      return cx.notify();
    }
    const list = this.list(), at = list.findIndex((t) => t.id === this.on?.split(".")[0]), t = list[at];
    if (k === "down" || k === "up") {
      const all = stops(list, this.open ? t?.id : null, (x) => this.mine(x).length), i = all.indexOf(this.on);
      this.on = all[i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + (k === "down" ? 1 : -1)))] ?? null;
      this.trouble = null;
      this.reveal();
    } else if (k === "enter" && this.on) this.pick(this.on, cx);
    else if (k === "left" && t) { if (this.on.includes(".")) this.on = t.id; else this.fold(t, true); }
    else if (k === "right" && t && !this.on.includes(".")) this.fold(t, false);
    else if (k === "n") this.create();
    else if (k === "a") this.all = !this.all;
    else if (k === "c") this.foldAll();
    else if (k === "f") this.resize();
    else if (k === "e" && this.open) this.page.fill();
    else if (k === "escape") { if (this.choosing) this.choosing = false; else if (this.open && this.on?.includes(".")) this.on = this.on.split(".")[0]; else if (this.open) this.open = false; else if (this.on) this.on = null; else if (this.full) this.dialog.dismiss(); else run("tabs-plus.back"); }
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // A press on a ticket or a card opens it; again, closes it.
  pick(key, cx) {
    this.open = !(this.open && this.on === key); this.on = key; this.back = null; this.trouble = null; this.merging = null; this.writing = null;
    this.look(cx);
    cx.timer.after(50, (cx) => { this.reveal(); cx.notify(); }); // once the details have taken their room
  }

  // A ticket's number was pressed somewhere else (shared/ticket-chip.js): its page opens here.
  takeOpen(cx) {
    const want = shared("tickets.open");
    if (!want || want.at === this.took || Date.now() - want.at > ASK_MS || !this.tickets?.some((x) => x.id === want.id)) return;
    Object.assign(this, { took: want.at, on: want.id, open: true, back: null, trouble: null, repo: null });
    if (!this.list().some((x) => x.id === want.id)) this.all = true;
    cx.timer.after(50, (cx) => { this.reveal(); cx.notify(); });
  }

  // Scrolls to the ticket you're on, in its column, or in the one list of a narrow panel (each column's name is a row there).
  reveal() {
    const id = this.on?.split(".")[0], cols = this.columns(this.list()).filter((c) => c.tickets.length), at = cols.findIndex((c) => c.tickets.some((x) => x.id === id));
    if (at < 0) return;
    const row = cols[at].tickets.findIndex((x) => x.id === id);
    this.scrolls[cols[at].id].scroll_to_item(row);
    this.scrolls.list.scroll_to_item(cols.slice(0, at).reduce((n, c) => n + 1 + c.tickets.length, 0) + 1 + row);
  }

  render(cx) {
    if (this.resident || this.off) return div();
    if (this.form) return this.form.render(theme());
    this.kb.tick(cx);
    this.takeOpen(cx);
    const t = theme(), list = this.list(), more = this.details(t), beside = more && this.page.beside, wide = this.width - (more ? this.page.width : 0) >= WIDE, now = Date.now(), open = list.some((x) => !folded(x, this.folds));
    const filled = more && this.page.all; // the page has the whole panel
    const board = filled ? null : this.error ? this.quiet(t, "Couldn't read the tickets", this.error) : !this.tickets ? null : !list.length
      ? this.quiet(t, this.repo ? `No tickets in ${folderName(this.repo)}` : "No tickets yet", "Write what you want done. An agent writes a spec and a plan, and starts when you say so.") : wide ? this.wide(t, list, now) : this.narrow(t, list, now);
    return v_flex().id("tickets").track_focus(this.handle).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13).on_key_down((e, cx) => this.key(e, cx)).on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => { this.width = size.width / zoom(); this.height = size.height / zoom(); cx.notify(); })
      .child(this.header(t, list, open))
      .child((beside ? h_flex().items_stretch() : v_flex()).flex_1().min_h(0)
        .when(!filled, (el) => el.child(v_flex().flex_1().min_w(0).min_h(0).children(list.filter((x) => x.unreadable).map((x) => this.unread(t, x))).children([board].filter(Boolean))))
        .when(Boolean(more), (el) => el.child(more)));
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
    const all = (this.tickets ?? []).length, active = (this.tickets ?? []).filter((x) => isOpen(x, Date.now())).length, repos = new Set((this.tickets ?? []).map((x) => x.repo).filter(Boolean));
    const words = this.width >= 560, tip = open ? "Collapse all (C)" : "Expand all (C)";
    return h_flex().h(46).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
      .when(this.width >= 400, (el) => el.child(div().flex_none().text_size(14).font_semibold().child("Tickets")))
      .child(segments(t, "tk-scope", [[false, "Active", active], [true, "All", all]], this.all, (v) => { this.all = v; }))
      .when(repos.size > 1, (el) => el.child(this.repos(t, words)))
      .child(div().flex_1())
      .child(h_flex().id("tk-new").h(26).px(10).flex_none().items_center().rounded(7).bg(t.solid).text_color(t.solid_foreground).text_size(12).font_medium().cursor_pointer().tooltip("New ticket (N)")
        .hover((s) => s.opacity(0.88)).on_click(() => this.create()).child("New ticket"))
      .when(list.length > 0, (el) => el.child(this.button(t, "tk-fold-all", words ? tip.slice(0, -4) : "", `mods/agent-graph/${open ? "collapse" : "unfold"}.svg`, tip, () => this.foldAll())))
      .child(this.button(t, "tk-full", "", `mods/pr-review/${this.full ? "x" : "maximize-2"}.svg`, this.full ? "Back to the panel (F)" : "Full screen (F)", () => this.resize()));
  }

  // Which repository's tickets are shown.
  repos(t, words) {
    const all = this.tickets.filter((x) => x.repo && (this.all || isOpen(x, Date.now()))), of = [...new Set(this.tickets.map((x) => x.repo).filter(Boolean))];
    return menu(t, { id: "tk-repo", tip: "Show one repository's tickets", label: words ? (this.repo ? folderName(this.repo) : "All repositories") : "", open: this.choosing, onOpen: (on) => { this.choosing = on; },
      choices: [["All repositories", String(all.length)], ...of.map((r) => [folderName(r), String(all.filter((x) => x.repo === r).length)])], chosen: of.indexOf(this.repo) + 1, pick: (i) => { this.repo = of[i - 1] ?? null; } });
  }

  heading(t, { id, label, tickets }) {
    return h_flex().h(32).flex_none().px(10).gap(7).items_center().text_size(12).font_medium().child(label).child(div().text_color(t.dim).child(String(tickets.length)));
  }

  // The columns side by side, each scrolling on its own.
  wide(t, list, now) {
    return h_flex().flex_1().min_h(0).px(14).pt(4).pb(14).gap(8).items_stretch().children(this.columns(list).map((c) => v_flex().flex_1().flex_basis(0).min_w(0).min_h(0).child(this.heading(t, c))
      .child(v_flex().id(`tk-col-${c.id}`).flex_1().min_h(0).p(5).gap(6).rounded(10).bg(t.popover).overflow_y_scrollbar().track_scroll(this.scrolls[c.id]).children(c.tickets.map((x) => this.card(t, x, now))))));
  }
  // Too narrow for that: under each other, without the empty ones.
  narrow(t, list, now) {
    return v_flex().id("tk-list").flex_1().min_h(0).px(14).pb(24).gap(6).overflow_y_scrollbar().track_scroll(this.scrolls.list)
      .children(this.columns(list).filter((c) => c.tickets.length).flatMap((c) => [this.heading(t, c), ...c.tickets.map((x) => this.card(t, x, now))]));
  }

  unread(t, x) {
    return h_flex().id(`tk-${x.id}`).h(42).flex_none().px(14).gap(10).items_center().text_color(t.muted).child(svg("mods/pr-review/triangle-alert.svg").size(14).text_color(t.blocked)).child(x.id).child(x.unreadable);
  }

  // Its agent can't go on without you: it stopped, or it asks you something in its terminal.
  held(x) { return heldBy(x); }
  mine(x) { return yoursNow(x, Boolean(this.stands[x.id]?.server)); }
  columns(list) { return columns(list, (x) => this.mine(x).length); }

  // Before there's a plan: what its agent is doing.
  soFar(x) {
    if (x.started || x.hold != null || x.asking || x.stopped != null || this.held(x)) return null;
    return agentOf(x) ? `${nameOf(x.h, "Its agent")} is writing the ${x.stage}` : x.place ? "Its agent is starting" : "No agent has started";
  }

  // A ticket: its name, where it is, how far, what's being done now, and one line in red: what it needs from you.
  card(t, x, now) {
    const shut = folded(x, this.folds), on = this.on?.split(".")[0] === x.id, step = stepNow(x), kids = this.kids[x.id] ?? [], mine = this.mine(x), [first, ...more] = mine, held = this.held(x), tone = ticketTone(x, mine);
    const far = cardSays(x, pullSaid(x)) ?? this.soFar(x), aside = stageAside(x), small = (words) => div().text_size(12).text_color(t.muted).child(words);
    return v_flex().id(`tk-${x.id}`).flex_none().w_full().min_w(0).px(11).py(10).gap(8).rounded(8).cursor_pointer().border_1().border_color(on ? t.dim : t.raised).bg(on ? t.selected : t.raised).hover((s) => s.bg(t.selected))
      .on_click((_e, cx) => { this.pick(x.id, cx); cx.notify(); })
      .child(v_flex().gap(3).child(h_flex().gap(8).items_start().child(div().flex_1().min_w(0).font_medium().child(x.title)).child(small(x.id).flex_none().text_color(t.dim))
        .when(Boolean(step) || kids.length > 0, (el) => el.child(h_flex().id(`tk-fold-${x.id}`).size(18).flex_none().items_center().justify_center().rounded(5).text_color(t.dim).hover((s) => s.bg(t.hover)).role("button")
          .accessibility_label(`${shut ? "Show" : "Hide"} what's being done on ${x.title}`).on_click((_e, cx) => { cx.stop_propagation(); this.fold(x, !shut); cx.notify(); }).child(svg(`mods/pr-review/chevron-${shut ? "right" : "down"}.svg`).size(12)))))
        .child(h_flex().gap(7).items_center().child(mark(t, x.h, 13)).child(small(folderName(x.repo)).min_w(0).truncate()).when(Boolean(aside), (el) => el.child(small(aside).flex_none().text_color(t.foreground)))
          .child(div().flex_1()).child(small(first?.agent ? "" : ago(first?.at ?? x.since, now)).flex_none().text_color(t.dim))))
      .when(Boolean(x.started) && !isOver(x) && x.parts.length > 0, (el) => el.child(bar(t, x.parts.map((p) => partTone(x, p, held)))))
      .when(Boolean(far), (el) => el.child(x.merged ? h_flex().gap(6).items_center().child(svg("mods/pr-review/check.svg").size(12).flex_none().text_color(t.foreground)).child(small(far)) : tone === "now" && !step ? dotted(t, tone, small(far)) : small(far)))
      .when(!shut && Boolean(step), (el) => el.child(dotted(t, partTone(x, x.parts[step.n - 1], held), v_flex().child(div().text_size(12).child(`${step.n}. ${step.name}`)).when(Boolean(step.says), (el) => el.child(small(step.says))))))
      .when(!shut && kids.length > 0, (el) => el.child(this.kidsList(t, kids)))
      .when(Boolean(first), (el) => el.child(small(`${first?.says}${more.length ? `, and ${more.length} more` : ""}`).text_color(t.blocked)));
  }

  // Its sub-agents working now, by name. The rest are a count: what each did is on the ticket's page.
  kidsList(t, kids) {
    const { show, rest } = kidsOn(kids.filter((k) => k.running), false), done = kids.filter((k) => !k.running).length, note = (words) => div().text_size(12).text_color(t.muted).child(words);
    return v_flex().gap(3).pl(14).children(show.map((k) => dotted(t, "now", div().id(`tk-kid-${k.key}`).truncate().text_size(12).tooltip(`${k.title}\n${k.action || "Working"}`).child(k.title))))
      .when(rest > 0, (el) => el.child(note(`${rest} more working`))).when(done > 0, (el) => el.child(note(`${many(done, "sub-agent")} finished`)));
  }

  async close() { this.form?.closed(); this.dialog?.closed(); }
}
Object.assign(Tickets.prototype, details, work, comments, approvedFoot, ownWords, lastLook, askView, reviewView);
