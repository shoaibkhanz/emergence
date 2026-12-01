// The card beside a row: when it opens and closes, its reads, and whose agent it shows (card.js draws it). Methods of
// Spaces (main.js adds them), as tools.js's are. Herdr can repeat an arrival, miss a departure, and say nothing more once
// the pointer leaves the window, so each thing that closes the card does so without the others.
// Their own state: hovered (the row whose card is waiting or open, else null: replaced, never changed, so `turn` tells
// one hover from the next), turns (how many there have been), hoverTimer (its only timer), ending (the turn a draw has
// booked the end of), loaded (when this began), and answers, conflicts and reading (see startRead).
import { div, svg, image } from "gpui-kit";
import { h_flex, Popup } from "gpui-base";
import { agents, exec, panes, shared, spaces } from "herdr";
import { READ } from "./git-read.js";
import { cardParts, readHover } from "./git-hover.js";
import { sidebarHidden } from "./keyboard.js";
import { OVER } from "./keyboard-lib.js";
import { card } from "./card.js";
import { hoverKey, isOutside, agentIn, agentTask } from "./lib.js";

const READ_AFTER = 150, OPEN_AFTER = 400; // how long the pointer has been on the row (ms)
const KEEP = 10000; // how long an answer is used, a failed one too (ms)
const LIMIT = 12000; // the longest wait for an answer, from the arrival, and the longest a card stays open (ms)
const MOST = 50; // answers kept, and repos' conflict checks
const CARD_GAP = 16, ICON = 14;

// Adds it as the newest, and drops the oldest past MOST.
const keep = (map, key, value) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > MOST) map.delete(map.keys().next().value);
  return value;
};

// An agent's icon as the Inbox draws it (mods/inbox/main.js mark). With none it's card()'s own.
function logo(p, t) {
  if (!p?.icon) return null;
  if (p.tint && p.tile) return h_flex().size(ICON).flex_none().rounded(5).bg(p.tile).items_center().justify_center()
    .child(svg(p.icon).size(Math.round(ICON * 0.66)).text_color(p.color ?? t.foreground));
  return p.tint ? svg(p.icon).size(ICON).flex_none().text_color(t.foreground) : image(p.icon).w(ICON).h(ICON).flex_none().rounded(5);
}

export const hover = {
  initHover() {
    this.hovered = this.hoverTimer = this.ending = null;
    this.turns = 0;
    this.loaded = Date.now();
    this.answers = new Map(); // hoverKey -> { at, facts }, or { at, failed: true }
    this.conflicts = new Map(); // repo (with its machine) -> readHover's cache
    this.reading = new Set(); // true: a read on this computer; false: one on any other machine
  },

  // A row as drawn, with what's for the pointer: its card if it's the hovered row, and its tooltip only if its place
  // couldn't be read.
  withHover(el, r, t) {
    const key = hoverKey(r), h = this.hovered, mine = h?.row === r.key && this.mayShow(h);
    const name = r.kind === "wt" ? r.label : r.g?.linked ? r.g.branch ?? r.w.name : null;
    const tip = name && !(mine && h.answer) && (!key || this.answers.get(key)?.failed);
    el = el.on_hover((on, cx) => this.hoverRow(on, r, cx)).when(Boolean(tip), (row) => row.tooltip(`${name}. Right-click to archive or delete`));
    return mine ? this.withCard(el, h, t) : el;
  },

  // Three plain elements, while the card waits or is open. The first covers the row (and its ring's 1 px border) and only
  // watches the pointer move. The second is just left of the row, so a press on any row is outside it, and Herdr reports
  // that before anything can stop the press. The third is where the card goes: it's there first, to be measured.
  withCard(el, h, t) {
    const edge = this.ring(h.row) ? -1 : 0, end = (cx) => { if (this.hovered?.turn === h.turn) this.endHover(cx); };
    return el.relative()
      .child(div().absolute().top(edge).bottom(edge).left(edge).right(edge).on_window_mouse_move((e, cx) => { if (isOutside(e)) end(cx); }))
      .child(div().absolute().top(0).left(-1).size(1).on_mouse_down_out((_e, cx) => end(cx)))
      .child(div().absolute().top(0).right(0).child(Popup.new("spaces-card", div().size(1)).anchor("top_left")
        .when(Boolean(h.answer), (popup) => popup.content(div().pl(CARD_GAP).child(this.drawCard(h, t))))));
  },

  // The agent and its task are read at each draw; Git's facts are the answer's.
  drawCard(h, t) {
    const worktrees = [...Object.entries(this.trees).flatMap(([repo, { list }]) => list.map((wt) => [JSON.parse(repo)[0], wt.path])),
      ...Object.values(this.git).filter(Boolean).map((g) => [JSON.parse(g.repo)[0], g.top])];
    const sp = spaces(), a = agentIn(h.key, worktrees, { agents: agents(), panes: panes(), spaces: sp });
    const agent = a && { task: agentTask(a, sp.flatMap((s) => s.tabs ?? []).find((tab) => tab.id === a.tab), shared("tabs.auto")) };
    return card(cardParts({ ...h.answer.facts, agent }, Date.now()), t, logo(a?.program, t));
  },

  // Whether this hover's card may show, or wait to: decided only here, for draws too. Its row must be listed and still be
  // the same place. One of our dialogs, or our row menu, says it's open in shared OVER. If that's from before this loaded,
  // Herdr stopped before it could say it had closed. Herdr's own menu says nothing: the press that opens it ends the hover.
  mayShow({ row, key }) {
    const over = shared(OVER);
    if (this.filtering || this.pressed !== null || this.sectionFolded() || sidebarHidden() || (over?.open && over.at >= this.loaded)) return false;
    return (this.rows ?? []).some((r) => r.key === row && hoverKey(r) === key);
  },

  // And whether the list is where it was. Not asked in a draw: Herdr gives the scroll to handlers and tasks.
  mayStay() { return this.mayShow(this.hovered) && this.list.offset().y === this.hovered.top; },

  // The pointer reached or left a row. Once its hover has ended, only another arrival starts one, even on the same row.
  hoverRow(on, r, cx) {
    const h = this.hovered, key = hoverKey(r), row = r.key;
    if (!on) {
      if (h?.row === row) this.endHover(cx);
      return;
    }
    if (h?.row === row && this.mayStay()) return; // Herdr said it again
    this.endHover(cx);
    if (!key || this.freshAnswer(key)?.failed || !this.mayShow({ row, key })) return;
    // A worktree with no space is in the repo of the row it's under.
    const repo = r.g?.repo ?? this.rows.find((p) => p.key === r.parent)?.g?.repo ?? key;
    this.hovered = { turn: ++this.turns, row, key, repo, at: Date.now(), top: this.list.offset().y, phase: "arrived", answer: null };
    this.bookHover(READ_AFTER, (cx) => {
      this.hoverTo({ phase: "reading" });
      this.startRead(cx);
      this.bookHover(OPEN_AFTER - READ_AFTER, (cx) => {
        this.hoverTo({ phase: "due" });
        this.bookHover(LIMIT - OPEN_AFTER, (cx) => this.endHover(cx), cx);
        this.openCard(cx);
        this.startRead(cx); // its answer may have got too old since
      }, cx);
    }, cx);
    cx.notify();
  },

  hoverTo(to) { this.hovered = { ...this.hovered, ...to }; },

  // Books the hover's one timer, in place of any other. Only the latest does anything, even if cancelling one comes too
  // late. The waits are counted by timers, not the clock, which can be set back.
  bookHover(ms, then, cx) {
    this.hoverTimer?.cancel();
    const timer = cx.timer.after(ms, (cx) => {
      if (this.hoverTimer !== timer) return;
      this.hoverTimer = null;
      if (this.mayStay()) then(cx);
      else this.endHover(cx);
    });
    this.hoverTimer = timer;
  },

  // The only end of a hover. With no cx (openBox), the caller asks for the redraw. Hidden, nothing is drawn to change.
  endHover(cx) {
    if (!this.hovered) return;
    this.hovered = null;
    this.hoverTimer?.cancel();
    this.hoverTimer = null;
    if (cx && !sidebarHidden()) cx.notify();
  },

  // Every 250 ms (checkNew): what isn't drawn, like a hidden sidebar, or can't be asked in a draw, like the scroll.
  checkHover(cx) { if (this.hovered && !this.mayStay()) this.endHover(cx); },

  // Every draw, once its rows are worked out. One that had to leave the card out books the one timer that ends its hover.
  afterHover(cx) {
    const h = this.hovered;
    if (!h || this.ending === h.turn || this.mayShow(h)) return;
    cx.timer.after(0, (cx) => { if (this.hovered?.turn === h.turn) this.endHover(cx); });
    this.ending = h.turn; // after it's booked, as Herdr can cut a draw short
  },

  // The place's answer, if it's under KEEP old (abs: the clock can be set back).
  freshAnswer(key) {
    const answer = this.answers.get(key);
    return answer && Math.abs(Date.now() - answer.at) < KEEP ? answer : null;
  },

  // Opens the card, if its 400 ms are up and its answer is in. Whoever calls it has just checked mayStay(). When the
  // answer is KEEP old, it's read once more.
  openCard(cx) {
    const h = this.hovered, answer = this.freshAnswer(h.key);
    if (h.phase !== "due" || !answer?.facts) return;
    if (Date.now() - h.at >= LIMIT) return this.endHover(cx);
    this.hoverTo({ phase: "open", answer });
    const left = Math.min(KEEP, Math.max(0, answer.at + KEEP - Date.now()));
    this.bookHover(left, (cx) => {
      this.hoverTo({ phase: "again" });
      this.bookHover(LIMIT - left, (cx) => this.endHover(cx), cx);
      this.startRead(cx);
    }, cx);
    cx.notify();
  },

  needsRead() {
    const { phase, key, answer } = this.hovered ?? {};
    if (phase === "again") return this.answers.get(key) === answer;
    return (phase === "reading" || phase === "due") && !this.freshAnswer(key);
  },

  // Reads the hovered place, if it needs it. This computer reads one place at a time, and so do the other machines
  // between them, so a slow one never holds this one up and no place is read twice at once. If that's busy, the hover
  // there is when it's free reads then: there's only ever one, so nothing is queued. A read isn't over until all its
  // commands are: status and the conflict check can outlast its answer.
  // Conflict checks are kept for each repo on each machine. One set isn't safe for them all: a Git too old to check
  // counts as no conflict, and a slow machine's check would keep the others waiting.
  startRead(cx) {
    if (!this.needsRead()) return;
    const { key, repo } = this.hovered, [on, cwd] = JSON.parse(key), here = on === null;
    if (this.reading.has(here)) return;
    this.reading.add(here);
    const cache = keep(this.conflicts, repo, this.conflicts.get(repo) ?? new Map()), commands = [];
    const git = (args) => {
      const command = exec("git", [...READ, ...args], { cwd, on });
      commands.push(command.catch(() => {})); // only to know it's over: readHover deals with its failure
      return command;
    };
    cx.spawn(async (cx) => {
      try {
        // It rejects only if the branch can't be read (the machine is away, the folder has gone): then there's no card,
        // and the row's tooltip comes back.
        const answer = await readHover(git, { cache, sleep: (ms) => cx.sleep(ms) }).then((facts) => ({ facts }), () => ({ failed: true }));
        keep(this.answers, key, { ...answer, at: Date.now() });
        this.answered(key, cx);
        for (const command of commands) await command; // more can be added while it waits
      } finally { this.reading.delete(here); }
      if (this.hovered && this.mayStay()) this.startRead(cx);
    });
  },

  // An answer is in. Only a hover at the same place uses it; with none there's nothing to redraw. An open card keeps its
  // old facts if the new read failed.
  answered(key, cx) {
    const h = this.hovered, answer = this.answers.get(key);
    if (h?.key !== key) return;
    if (!this.mayStay()) return this.endHover(cx);
    if (!h.answer) return answer.failed ? this.endHover(cx) : this.openCard(cx);
    if (answer.failed) return;
    this.hoverTo({ phase: "open", answer });
    if (JSON.stringify(answer.facts) !== JSON.stringify(h.answer.facts)) cx.notify();
  },
};
