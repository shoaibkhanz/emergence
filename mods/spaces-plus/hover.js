// The card beside a row: when it opens and closes, its reads, and whose agent it shows (card.js draws it). Methods of
// Spaces (main.js adds them), as tools.js's are. Herdr can repeat an arrival, miss a departure, and say nothing more once
// the pointer leaves the window, so each thing that closes the card does so without the others.
// A space that isn't a Git repo gets a card too (space-card.js), from what's known already: it reads nothing.
// Their own state: hovered (the row whose card is waiting or open, else null: replaced, never changed, so `turn` tells
// one hover from the next), turns (how many there have been), hoverTimer (its only timer), ending (the turn a draw has
// booked the end of), loaded (when this began), and answers, conflicts and reading (see startRead).
import { div, svg, image } from "gpui-kit";
import { h_flex, Popup } from "gpui-base";
import { agents, exec, home, layout, panes, settings, shared, spaces } from "herdr";
import { cardParts, unreadParts, readHover, readArgs } from "./git-hover.js";
import { isMergeCheck } from "./git-read.js";
import { sidebarHidden } from "./keyboard.js";
import { OVER } from "./keyboard-lib.js";
import { card } from "./card.js";
import { spaceParts, busiest } from "./space-card.js";
import { hoverKey, cardKeyOf, isOutside, hasRoom, agentIn, CARD_GAP } from "./lib.js";
import { taskOf } from "./task.js"; // shared/task.js

export const READ_AFTER = 50, OPEN_AFTER = 250; // how long the pointer has been on the row (ms): the read starts almost at once, and the card opens at OPEN_AFTER or when the answer is in, whichever is later
export const KEEP = 10000; // how long an answer is used, a failed one too (ms)
export const LIMIT = 12000; // the longest wait for an answer, from the arrival, and the longest a card stays open (ms)
const MOST = 50; // answers kept, and repos' conflict checks
// The longest a command may take (ms): a hung one would hold up every card on its side for Herdr's own 30 s.
// Not the conflict check: its answer is kept unless it's 128, so one cut short would only be started again at a later
// hover.
const COMMAND_LIMIT = 5000;
const ICON = 14;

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

// A worktree's or linked space's name, for the card when its Git can't be read, and the tooltip of a row with no place.
const nameOf = (r) => (r.kind === "wt" ? r.label : r.g?.linked ? r.g.branch ?? r.w.name : null);

const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));

// Whether the card fits beside the sidebar (hasRoom). `window` is GPUI's global, not herdr's window(). Herdr 0.1.18 gave
// the size in a command, timer, task, after cx.sleep and after exec; the types only promise a draw. It throws when Herdr
// isn't running one of these.
function roomBeside() {
  try {
    return hasRoom(globalThis.window.viewport_size().width / (settings().zoom ?? 1), find(layout(), "sidebar")?.size?.px);
  } catch { return true; } // Herdr can't say: the card mustn't go missing for that, nor a draw fail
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

  // A row as drawn, with what's for the pointer: its card if it's the hovered row, and a tooltip only if it has no place
  // to read (a place whose Git can't be read gets a card that says so).
  withHover(el, r, t) {
    const h = this.hovered, mine = h?.row === r.key && this.mayDraw(h), name = nameOf(r);
    el = el.on_hover((on, cx) => this.hoverRow(on, r, cx)).when(Boolean(name && !hoverKey(r)), (row) => row.tooltip(`${name}. Right-click to archive or delete`));
    return mine ? this.withCard(el, h, t, r) : el;
  },

  // Three plain elements, while the card waits or is open. The first covers the row (and its ring's 1 px border) and only
  // watches the pointer move. The second is just left of the row, so a press on any row is outside it, and Herdr reports
  // that before anything can stop the press. The third is where the card goes: it's there first, to be measured.
  // If drawing the card throws, only the card is left out, not the whole list, and what closes it still does. That isn't
  // reported: only a draw's own error is, which would lose the list, and a draw mustn't start anything to report it later.
  withCard(el, h, t, r) {
    const edge = this.ring(h.row) ? -1 : 0, end = (cx) => { if (this.hovered?.turn === h.turn) this.endHover(cx); };
    return el.relative()
      .child(div().absolute().top(edge).bottom(edge).left(edge).right(edge).on_window_mouse_move((e, cx) => { if (isOutside(e)) end(cx); }))
      .child(div().absolute().top(0).left(edge - 1).size(1).on_mouse_down_out((_e, cx) => end(cx)))
      .child(div().absolute().top(0).right(0).child(Popup.new("spaces-card", div().size(1)).anchor("top_left")
        .when(Boolean(h.answer), (popup) => { try { return popup.content(div().pl(CARD_GAP).child(this.drawCard(h, t, r))); } catch { return popup; } })));
  },

  // The agent and its task are read at each draw; Git's facts are the answer's.
  drawCard(h, t, r) {
    if (h.plain) return this.drawSpaceCard(r, t);
    if (h.answer.failed) return card(unreadParts(h.name), t);
    const worktrees = [...Object.entries(this.trees).flatMap(([repo, { list }]) => list.map((wt) => [JSON.parse(repo)[0], wt.path])),
      ...Object.values(this.git).filter(Boolean).map((g) => [JSON.parse(g.repo)[0], g.top])];
    const sp = spaces(), a = agentIn(h.key, worktrees, { agents: agents(), panes: panes(), spaces: sp });
    const agent = a && { task: taskOf(a, sp.flatMap((s) => s.tabs ?? []).find((tab) => tab.id === a.tab), shared("tabs.auto")) };
    return card(cardParts({ ...h.answer.facts, agent }, Date.now()), t, logo(a?.program, t));
  },

  // A space that isn't a Git repo: its folder, and its agents (the most urgent one's task), read at each draw.
  drawSpaceCard(r, t) {
    const mine = agents().filter((a) => a.space === r.w.id), a = busiest(mine);
    const task = a && taskOf(a, (r.w.tabs ?? []).find((tab) => tab.id === a.tab), shared("tabs.auto"));
    return card(spaceParts({ folder: r.w.folder, machine: r.w.machine, agents: mine, task, noGit: r.noGit, home: home() }), t, logo(a?.program, t));
  },

  // Whether this hover's card may show, or wait to: decided only here, for draws too. Its row must be listed and still be
  // the same place, with room for the card beside it. One of our dialogs, or our row menu, says it's open in shared
  // OVER. If that's from before this loaded, Herdr stopped before it could say it had closed. Herdr's own menu says
  // nothing: the press that opens it ends the hover.
  mayShow({ row, key }) {
    const over = shared(OVER);
    if (this.filtering || this.pressed !== null || this.sectionFolded() || sidebarHidden() || (over?.open && over.at >= this.loaded)) return false;
    return (this.rows ?? []).some((r) => r.key === row && cardKeyOf(r) === key) && roomBeside();
  },

  // mayShow() for a draw, which asks layout() only for this. If it throws, only the card is left out, not the whole
  // list. It isn't reported here: the 250 ms check and the hover's timers ask the same, and report theirs.
  mayDraw(h) { try { return this.mayShow(h); } catch { return false; } },

  // And whether the list is where it was. Not asked in a draw: Herdr gives the scroll to handlers and tasks.
  mayStay() { return this.mayShow(this.hovered) && this.list.offset().y === this.hovered.top; },

  // mayStay(), and the hover ends if not, or if it throws, which is still reported.
  keepHover(cx) {
    let stay = false;
    try { return (stay = this.mayStay()); } finally { if (!stay) this.endHover(cx); }
  },

  // The pointer reached or left a row. Once its hover has ended, only another arrival starts one, even on the same row.
  // A plain space's card (no hoverKey: nothing to read) opens when the open wait is up, and stays as long as a Git card.
  hoverRow(on, r, cx) {
    const h = this.hovered, key = cardKeyOf(r), row = r.key, plain = !hoverKey(r);
    if (!on) {
      if (h?.row === row) this.endHover(cx);
      return;
    }
    if (h?.row === row && this.keepHover(cx)) return; // Herdr said it again
    this.endHover(cx);
    if (!key || !this.mayShow({ row, key })) return;
    // A worktree with no space is in the repo of the row it's under.
    const repo = r.g?.repo ?? this.rows.find((p) => p.key === r.parent)?.g?.repo ?? key;
    const hovered = { turn: ++this.turns, row, key, repo, plain, at: Date.now(), top: this.list.offset().y, phase: "arrived", answer: null, name: nameOf(r) ?? r.g?.branch ?? r.w?.name };
    if (plain) this.bookHover(OPEN_AFTER, (cx) => {
      this.bookHover(LIMIT, (cx) => this.endHover(cx), cx);
      this.hoverTo({ phase: "open", answer: { plain } });
      cx.notify();
    }, cx);
    else this.bookHover(READ_AFTER, (cx) => {
      this.hoverTo({ phase: "reading" });
      this.bookHover(OPEN_AFTER - READ_AFTER, (cx) => {
        this.hoverTo({ phase: "due" });
        this.bookHover(LIMIT - OPEN_AFTER, (cx) => this.endHover(cx), cx);
        this.openCard(cx);
        this.startRead(cx); // its answer may have got too old since
      }, cx);
      this.startRead(cx);
    }, cx);
    this.hovered = hovered; // after it's booked, so there's never one with no timer
    cx.notify();
  },

  hoverTo(to) { this.hovered = { ...this.hovered, ...to }; },

  // Books the hover's one timer, in place of any other. Only the latest does anything, even if cancelling one comes too
  // late. The waits are counted by timers, not the clock, which can be set back.
  // So that no error leaves a hover with no timer: it's booked before the other is cancelled, each step books its next
  // before anything else that can throw, and a step that has booked none, whatever happened, ends the hover.
  bookHover(ms, then, cx) {
    const old = this.hoverTimer;
    const timer = cx.timer.after(ms, (cx) => {
      if (this.hoverTimer !== timer) return;
      this.hoverTimer = null;
      try { if (this.mayStay()) then(cx); } finally { if (!this.hoverTimer) this.endHover(cx); }
    });
    this.hoverTimer = timer;
    old?.cancel();
  },

  // The only end of a hover. With no cx (openBox), the caller asks for the redraw. With a cx it's asked for once, even if
  // the sidebar seems to be hidden (layout() can be behind) or cancelling throws: the old card can't close itself. With no
  // cx and a throwing cancel, the error reaches the caller first, which then doesn't get to ask.
  endHover(cx) {
    if (!this.hovered) return;
    const timer = this.hoverTimer;
    this.hovered = this.hoverTimer = null;
    try { timer?.cancel(); } finally { cx?.notify(); }
  },

  // Every 250 ms (checkNew): what isn't drawn, like a hidden sidebar, or can't be asked in a draw, like the scroll.
  checkHover(cx) { if (this.hovered) this.keepHover(cx); },

  // Every draw, once its rows are worked out. One that had to leave the card out books the one timer that ends its hover.
  afterHover(cx) {
    const h = this.hovered;
    if (!h || this.ending === h.turn || this.mayDraw(h)) return;
    cx.timer.after(0, (cx) => { if (this.hovered?.turn === h.turn) this.endHover(cx); });
    this.ending = h.turn; // after it's booked, as Herdr can cut a draw short
  },

  // The place's answer, if it's under KEEP old (abs: the clock can be set back).
  freshAnswer(key) {
    const answer = this.answers.get(key);
    return answer && Math.abs(Date.now() - answer.at) < KEEP ? answer : null;
  },

  // Opens the card, if the open wait (OPEN_AFTER) is up and its answer is in. Whoever calls it has just checked mayStay(). When the
  // answer is KEEP old, it's read once more.
  openCard(cx) {
    const h = this.hovered, answer = this.freshAnswer(h.key);
    if (h.phase !== "due" || !answer) return;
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
    const { phase, key, answer, plain } = this.hovered ?? {};
    if (plain) return false; // a plain space has no Git: never read
    if (phase === "again") return this.answers.get(key) === answer;
    return (phase === "reading" || phase === "due") && !this.freshAnswer(key);
  },

  // Reads the hovered place, if it needs it. This computer reads one place at a time, and so do the other machines
  // between them, so a slow one never holds this one up and no place is read twice at once. If that's busy, the hover
  // there is when it's free reads then: there's only ever one, so nothing is queued. A read isn't over until all its
  // commands are, whatever fails: status and the conflict check can outlast its answer. A failed read starts no new
  // commands, except the merge-tree calls of a conflict check already running (only a check that began before the
  // failure can ask for them), so the cache gets its answer and number of files.
  // Conflict checks are kept for each repo on each machine. One set isn't safe for them all: a Git too old to check
  // counts as no conflict, and a slow machine's check would keep the others waiting.
  startRead(cx) {
    if (!this.needsRead()) return;
    const { key, repo } = this.hovered, [on, cwd] = JSON.parse(key), here = on === null;
    if (this.reading.has(here)) return;
    const cache = keep(this.conflicts, repo, this.conflicts.get(repo) ?? new Map()), commands = [];
    let failed = false;
    const git = (args) => {
      const merge = isMergeCheck(args);
      if (failed && !merge) throw new Error("this read has failed");
      const command = exec("git", readArgs(args), { cwd, on, ...(!merge && { timeout: COMMAND_LIMIT }) });
      commands.push(command.catch(() => {})); // only to know it's over: readHover deals with its failure
      return command;
    };
    cx.spawn(async (cx) => {
      if (this.reading.has(here)) return; // Herdr may start this body late: another task has taken the place meanwhile
      this.reading.add(here); // in the task, so that it's only taken if the task starts
      try {
        // It rejects only if the branch can't be read (the machine is away, the folder has gone): then the card says so.
        const answer = await readHover(git, { cache, sleep: (ms) => cx.sleep(ms) }).then((facts) => ({ facts }), () => ({ failed: true }));
        failed = Boolean(answer.failed);
        keep(this.answers, key, { ...answer, at: Date.now() });
        this.answered(key, cx);
      } finally {
        for (const command of commands) await command; // a conflict check that finds one adds a second while it waits
        this.reading.delete(here);
        if (this.hovered && this.keepHover(cx)) this.startRead(cx);
      }
    });
  },

  // An answer is in. Only a hover at the same place uses it; with none there's nothing to redraw. An open card keeps its
  // old facts if the new read failed.
  answered(key, cx) {
    const h = this.hovered, answer = this.answers.get(key);
    if (h?.key !== key) return;
    if (!this.keepHover(cx)) return;
    if (!h.answer) return this.openCard(cx);
    if (answer.failed) return;
    this.hoverTo({ phase: "open", answer });
    if (JSON.stringify(answer.facts) !== JSON.stringify(h.answer.facts)) cx.notify();
  },
};
