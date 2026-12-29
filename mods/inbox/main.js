// The sidebar's inbox, after T3 Code: a card for every agent waiting on you, under "Needs you" (blocked) or "Finished"
// (done, or idle for its next prompt), then the tabs' working agents under "Working" (mods/ports' "Working N" row, the
// sidebar's last, counts sub-agents too and opens the graph). Settle (Herdr's
// tab.settle) puts a card on the shelf below; Herdr brings it back when its agent needs you again.
// Also sizes Spaces above to its rows. Marks stay still: an endless spin redraws the window every frame.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, Scrollbar } from "gpui-base";
import { columnHeight, splitColumn, foldsShown, heightWaits, foldedPx, dragsOf, resizeTo, nextTurn, askedIn, endTurn, LANDS_MS, inboxHeight, SPACES_FOLDED, HEADER_H, ROW_H, EMPTY_H, LIST_PAD, CARD_GAP, FOOT_H, SHELF_MAX, SHELF_PAD, CARD_H, GROUP_H, pastInbox } from "./lib.js";
import { taskOf } from "./task.js"; // shared/task.js
import { askOf, answer } from "./question.js"; // shared/question.js
import { agents, terminals, panes, spaces, machines, keys, run, theme, setAgentOrder, layout, shared, setShared, nextCommand, notify, hc } from "herdr";
import { holder, listKey, sidebarHidden } from "./keyboard.js";
import { isFolded, withFold } from "./fold.js";
import { foldTitle } from "./fold-title.js";
import { subAgents, needYou, waiting, agentOrder } from "./waiting.js";
import { zoom } from "./window-fit.js";
import { back } from "./back.js";
import { tried } from "./tried.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function ago(ms) {
  const m = Math.floor(ms / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

// The groups, in the order drawn; each folds, saved beside the sections' folds (shared sidebar.folds).
const GROUPS = [["inbox-need", "Needs you", (a) => a.status === "blocked"], ["inbox-working", "Working", (a) => a.status === "working"],
  ["inbox-done", "Finished", (a) => a.status === "done" || a.status === "idle"]];
const GLYPH = { cmd: "⌘", shift: "⇧", alt: "⌥", ctrl: "⌃" };
const isOff = () => Boolean(shared("sidebar.off")?.inbox); // Emergence settings
const PORTS_FALLBACK = 32; // Ports' empty height (Working alone) until it says what it needs
const ASK_MS = 5000; // how often a waiting agent's screen is read again: it can ask a second question without a pause
const ASK_CHARS = 100, ASK_LINE = 18, ASK_LINES = 3; // a question on a card: three lines at most when open, else one
const ALLOW_CHARS = 240; // what an agent wants to run is shown whole on the open card; longer, it's answered in its terminal
const SETTLE_MS = 1000; // a card's choices take no press this long after they came or moved: it was meant for what was there before
const alpha = (c, a) => c.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
const MISMATCH_MS = 300; // a section still not drawn at its size this long after: the column can't hold it (fitSpaces)

const SAID = { sending: "Sending…", sent: "Sent", changed: "It asks something else now", failed: "Couldn't answer it here" };
const signature = (ask) => JSON.stringify(ask && [ask.text, ask.choices]); // not .at: the agent's pointer moving changes nothing
const askKey = (a) => `${a.address} ${a.since ?? ""}`; // since: waiting again is a new question

export default class Inbox extends View {
  init(_props, cx) {
    this.shelf = true; // the Settled shelf is open
    cx.timer.every(30000, (cx) => cx.notify()); // the ages
    // The keyboard (mod.json focusable), as in spaces-plus.
    this.fh = cx.focus_handle();
    this.kb = holder({ id: "inbox", panel: false, focus: () => this.takeKeys(), held: () => this.fh.is_focused() }); // dialogs give the keyboard back (shared/keyboard.js)
    this.cur = null; // the cursor's agent address
    this.list = ScrollHandle.new();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus" || c === "next") tried("inbox");
        if (c === "focus") isOff() ? run(pastInbox(shared("sidebar.keys"))) : this.takeKeys();
        else if (c === "next") this.cards?.length ? this.go(this.cards[0]) : notify({ title: "No agent needs you" }); // ⌘⇧I with the inbox off
        else if (c === "back") back(); // ctrl-l (keys.json mod:inbox: a binding beats on_key_down)
        cx.notify();
      }
    });
    this.asks = {}; // askKey -> what a waiting agent asks, or null when its screen doesn't say
    this.reading = new Set(); // the askKeys being read
    this.askH = {}; // address -> the height of its card with a question
    this.notes = {}; // askKey -> { kind (of SAID), at, sig }: what became of an answer picked here
    this.opened = null; // the address of the card a click opened
    cx.timer.every(250, (cx) => {
      if (this.fh.is_focused() !== this.ringed && !sidebarHidden()) cx.notify(); // no blur event
      this.readAsks(cx, false);
    });
    cx.timer.every(ASK_MS, (cx) => this.readAsks(cx, true));
  }

  // The questions of the agents waiting on you, off their screens: kept in memory only, and read only while the cards
  // can be seen. again: those already read too.
  readAsks(cx, again) {
    const blocked = (this.cards ?? []).filter((a) => a.status === "blocked");
    if (!blocked.length || isOff() || this.sectionFolded() || isFolded(shared("sidebar.folds"), "inbox-need") || sidebarHidden()) return;
    for (const a of blocked) if (!this.reading.has(askKey(a)) && (again || !(askKey(a) in this.asks))) cx.spawn((cx) => this.readAsk(a, cx));
  }

  async readAsk(a, cx) {
    const key = askKey(a);
    this.reading.add(key);
    let ask = null;
    try { const r = await hc(["read", a.address]); if (r.code === 0) ask = askOf(r.stdout); } catch {} // the card says "Needs you" either way
    if (ask?.allow && ask.text.length > ALLOW_CHARS) ask = { ...ask, choices: [] };
    this.reading.delete(key);
    const sig = signature(ask), changed = signature(this.asks[key] ?? null) !== sig, now = new Set((this.cards ?? []).map(askKey));
    const kept = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => now.has(k)));
    this.asks = { ...kept(this.asks), [key]: ask };
    // What a card said of an answer goes once the screen has moved on; "Sent" for a question still there, at the next slow look.
    const note = this.notes[key], stale = note && note.kind !== "sending" && (note.sig !== sig || (note.kind === "sent" && Date.now() - note.at >= ASK_MS));
    this.notes = kept(this.notes);
    if (stale) delete this.notes[key];
    if (changed && this.ringed && a.address === this.cur) this.reveal(); // it grew: keep it in view
    if (changed || stale) cx.notify();
  }

  askOf(a) { return a.status === "blocked" ? this.asks[askKey(a)] ?? null : null; }
  noteOf(a) { return a.status === "blocked" ? this.notes[askKey(a)] ?? null : null; }

  // The open card's choices, once they've stood still for SETTLE_MS: anything over them that comes, goes or grows moves
  // them. The arrows put them where you meant (chose), so those are ready at once.
  settle(now, cx) {
    const at = this.rows.findIndex((a) => a.address === this.openCard), over = this.rows.slice(0, at + 1);
    const sig = JSON.stringify([over.map((a) => [a.address, this.tall(a)]), signature(this.askOf(over.at(-1) ?? {}) ?? null)]);
    if (at >= 0 && sig !== this.stood?.sig) {
      this.stood = { sig, at: this.chose ? 0 : now };
      if (!this.chose) cx.timer.after(SETTLE_MS + 20, (cx) => cx.notify());
    }
    this.chose = false;
  }
  settling() { return Date.now() - (this.stood?.at ?? 0) < SETTLE_MS; }

  // A choice picked on a card, typed into the agent's own terminal (shared/question.js). Once at a time.
  pick(a, n, cx) {
    const key = askKey(a), ask = this.askOf(a), was = this.notes[key]?.kind;
    if (!ask?.choices.some((c) => c.n === n) || was === "sending" || was === "sent" || this.settling()) return;
    this.notes = { ...this.notes, [key]: { kind: "sending" } };
    cx.notify();
    cx.spawn(async (cx) => {
      const kind = await answer({ hc, sleep: (ms) => cx.sleep(ms) }, a.address, ask, n);
      if (kind === "changed") await this.readAsk(a, cx);
      this.notes = { ...this.notes, [key]: { kind, at: Date.now(), sig: signature(this.asks[key] ?? null) } };
      cx.notify();
    });
  }

  // Folded to its heading: saved (shared sidebar.folds, written by each section's heading), and not switched off.
  sectionFolded() { return !isOff() && isFolded(shared("sidebar.folds"), "inbox"); }

  // Its heading was clicked. Folding gives back a keyboard that was here.
  toggleSection() {
    const fold = !this.sectionFolded();
    setShared("sidebar.folds", withFold(shared("sidebar.folds"), "inbox", fold));
    if (fold && this.fh.is_focused()) back();
  }

  // Every way we take the keyboard here: folded, it opens first.
  takeKeys() {
    if (this.sectionFolded()) setShared("sidebar.folds", withFold(shared("sidebar.folds"), "inbox", false));
    this.reveal(); // the cursor's card may have scrolled out of sight
    this.fh.focus();
  }

  // The list's children are headings and cards: drawn says which is which.
  reveal() { this.list.scroll_to_item(Math.max(0, (this.order ?? []).indexOf(this.cur))); }

  key(k, cx, held = false) {
    if (/^[1-9]$/.test(k)) { // a choice on the cursor's card, by its number
      const a = this.rows.find((c) => c.address === this.cur), choice = a && !held && !this.sectionFolded() && this.askOf(a)?.choices[k - 1];
      if (choice) this.pick(a, choice.n, cx);
      return;
    }
    k = listKey(k); // h/j/k/l beside the arrows
    if (k === "ctrl-k") return run("spaces-plus.focus");
    if (k === "ctrl-l" || k === "escape") return back();
    if (["up", "down", "enter"].includes(k) && this.sectionFolded()) return this.takeKeys(); // the keys below: folded, with the keyboard still here, they only open it
    const i = this.rows.findIndex((a) => a.address === this.cur);
    if (k === "up" || k === "down") {
      const j = Math.max(0, Math.min(this.rows.length - 1, i + (k === "up" ? -1 : 1)));
      this.cur = this.rows[j]?.address ?? null;
      this.curWorking = this.rows[j]?.status === "working";
      this.chose = true;
      if (this.cur) this.reveal();
    } else if (k === "enter" && i >= 0) this.go(this.rows[i]);
    cx.notify();
  }

  // The Agents graph rings where this cursor is (agent-graph lib's ringed): shared only while this list has the
  // keyboard, and only when it changes (setShared writes to disk and redraws every mod).
  shareCursor(key, value) {
    const k = JSON.stringify(value);
    if (k === this.cursorShared) return;
    this.cursorShared = k;
    setShared(key, value && { ...value, at: Date.now() });
  }

  // To an agent: its tab (pane.focus releases our keyboard), or a sub-agent's terminal peeked over the tab (it has none).
  go(a) {
    if (a.sub) run("terminal.peek", { terminal: a.address });
    else { run("agent.focus", { terminal: a.address }); run("pane.focus", { terminal: a.address }); }
  }

  // The column is shared by Spaces, this inbox, Side chats and Ports (lib.js splitColumn): Side chats exactly what its
  // rows need (side-chats.want); Spaces the height its rows ask for (spaces.want) while the inbox's content still fits;
  // Ports what its rows need (ports.want) plus the slack under the inbox's cards, so Working stays last.
  // A folded section is asked for its want (the inbox's need) or its layout node's min, if that's more. A folded Ports
  // also fills spare room, and a folded inbox gets what's left.
  fitSpaces(cx, need) {
    const ms = machines().length, sp = find(layout(), "spaces"), po = find(layout(), "ports"), sc = find(layout(), "side-chats");
    if (!sp || sp.hidden) return;
    const spacesWant = shared("spaces.want") ?? 45 + (Math.max(spaces().length, 1) + (ms > 1 ? ms : 0)) * 28;
    const portsWant = po ? shared("ports.want") ?? PORTS_FALLBACK : 0, sideAsks = sc ? shared("side-chats.want") ?? 0 : 0;
    const inboxOff = isOff(), folds = foldsShown(shared("sidebar.folds"), { portsWant, sideWant: sideAsks, inboxOff });
    const portsMin = folds.ports ? foldedPx(po, portsWant) : portsWant, sideWant = folds["side-chats"] ? foldedPx(sc, sideAsks) : sideAsks;
    // What they share: this block's height plus Spaces', Side chats' and Ports' as drawn (lib columnHeight); none while one
    // of them hasn't drawn its new size yet: the next pass fits. The same mismatch MISMATCH_MS on isn't on its way (the
    // column can't hold what was asked): it's taken as drawn. A look is booked then, as nothing else may redraw.
    // A section the person dragged keeps that size (shared sidebar.sized; lib dragsOf tells a drag from our own resize),
    // but not in a turn (lib nextTurn), nor one whose dragged size waits (lib heightWaits): those are put back.
    const sections = [[sp, "spaces"], [sc, "side-chats"], [po, "ports"]].filter(([n]) => n && !n.hidden);
    let sized = shared("sidebar.sized") ?? {};
    const now = Date.now();
    this.turn = nextTurn(this.turn, folds, now);
    const d = dragsOf(this.sent ?? {}, Object.fromEntries(sections.map(([n, id]) => [id, n.size?.px ?? 0])));
    this.sent = d.sent; // kept while the sidebar is hidden: nothing is drawn or sized then, and this copy comes back
    const drags = Object.entries(d.drags).filter(([id]) => this.turn.at === null && !heightWaits(id, folds, inboxOff));
    if (drags.length) setShared("sidebar.sized", (sized = { ...sized, ...Object.fromEntries(drags) })); // used below as is: shared() may lag
    const block = (n, key) => ({ px: n.size?.px ?? 0, shown: shared(key) ?? undefined });
    const blocks = [[sp, "spaces.h"], [sc, "side-chats.h"], [po, "ports.h"]].filter(([n]) => n && !n.hidden).map(([n, k]) => block(n, k));
    const sig = JSON.stringify(blocks);
    if (this.mismatch?.sig !== sig) this.mismatch = null;
    const H = columnHeight(this.ownH, blocks, Boolean(this.mismatch) && Date.now() - this.mismatch.at >= MISMATCH_MS);
    if (H === null) {
      if (!this.mismatch) { this.mismatch = { sig, at: Date.now() }; cx.timer.after(MISMATCH_MS + 50, (cx) => cx.notify()); }
      return;
    }
    this.mismatch = null;
    const { spaces: px, side, ports } = splitColumn({ H, spacesWant, need, portsMin, sideWant, sized, inboxOff, folds,
      spacesFolded: foldedPx(sp, SPACES_FOLDED), inboxFolded: foldedPx(find(layout(), "inbox"), HEADER_H) });
    // Against the layout's own sizes, not the last ones sent: a size changed elsewhere is put back (a drag, saved above,
    // as itself), unless only a pixel off (lib resizeTo). Each send is noted for dragsOf. A folded section asks once: the
    // same ask as at the last fit, with nothing it depends on changed, is on its way or was refused (a min that layout()
    // doesn't show), and asking on every draw could redraw forever. One that landed (applied) asks again: it has moved.
    const tried = {};
    const resize = (n, id, to) => {
      const exact = folds[id] && !(id === "ports" && to > portsMin); // above portsMin, Ports fills measured spare room
      if (!n || (exact ? to === n.size?.px : resizeTo(to, n.size?.px) === null)) return;
      if (folds[id]) {
        tried[id] = JSON.stringify([to, n.size?.px, n.min, H]);
        if (tried[id] === this.tried?.[id] && !this.sent[id]?.applied) return;
      }
      run("layout.resize", { id, px: to });
      this.turn = askedIn(this.turn, id, to, now);
      const was = this.sent?.[id];
      this.sent = { ...this.sent, [id]: { px: to, prev: was && !was.applied ? was.px : undefined, from: n.size?.px ?? 0, applied: false } };
    };
    resize(sp, "spaces", px);
    resize(po, "ports", ports);
    resize(sc, "side-chats", side);
    this.tried = tried;
    this.turn = endTurn(this.turn, now);
    // Nothing else may draw as a turn runs out, so a look is booked to end it, one at a time (a mismatch above books its own).
    if (this.turn.at !== null && !this.booked) {
      this.booked = true;
      cx.timer.after(this.turn.at + LANDS_MS + 50 - now, (cx) => { this.booked = false; cx.notify(); });
    }
  }

  // This block's own height, measured after every layout pass (fitSpaces adds Spaces' and Ports').
  measured(el) {
    return el.on_size_change((size, cx) => {
      const h = Math.round(size.height / zoom());
      if (h !== this.ownH) { this.ownH = h; cx.notify(); }
    });
  }

  // The program's mark (programs.json): its glyph on its own colored tile where it has one, else its icon.
  mark(t, p, size) {
    if (!p?.icon) return div().size(size).flex_none().rounded(5).border(1).border_color(t.border);
    if (p.tint && p.tile) return h_flex().size(size).flex_none().rounded(5).bg(p.tile).items_center().justify_center()
      .child(svg(p.icon).size(Math.round(size * 0.66)).text_color(p.color ?? t.foreground));
    return p.tint ? svg(p.icon).size(size).flex_none().text_color(t.foreground) : image(p.icon).w(size).h(size).flex_none().rounded(5);
  }

  // A two-line row: the program's mark, its task and how long it has waited for you, or its age (Settle on hover);
  // under it its folder and branch, then what a waiting agent asks.
  card(t, a, tab, pane, now) {
    const folder = pane?.cwd?.split("/").filter(Boolean).pop() || a.space_name, at = [folder, pane?.branch].filter(Boolean).join(", ");
    const task = taskOf(a, tab, shared("tabs.auto")), known = Boolean(task) && task !== a.program?.name; // else the place leads: three "Claude Code"s say nothing
    const over = this.hovered === a.address, ask = this.askOf(a), note = this.noteOf(a), open = a.address === this.openCard;
    const busy = note?.kind === "sending" || note?.kind === "sent" || (open && this.settling());
    const settle = div().id(`settle-${a.address}`).h(18).px(6).gap(4).flex().flex_none().items_center().rounded(5)
      .border(1).border_color(t.border).text_size(11).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Put it away until its agent needs you again")
      .on_click((_e, cx) => { cx.stop_propagation(); run("tab.settle", { id: a.tab }); this.hovered = null; cx.notify(); })
      .child(svg("mods/workspace-chrome/check.svg").size(11)).child("Settle");
    return v_flex().id(`card-${a.address}`).gap(2).flex_none().cursor_pointer()
      .px(10).py(7).rounded(open ? 10 : 8)
      .when(open, (el) => el.bg(alpha(t.blocked, 0.13))) // the sidebar's one tinted area: quiet, and not a selected row's grey
      .when(a.focused, (el) => el.bg(t.selected))
      .when(!open, (el) => el.hover((s) => s.bg(t.hover))) // open: its choices are what lights up
      .when(this.ringed && this.cur === a.address, (el) => el.border_1().border_color(t.accent))
      .on_hover((on, cx) => { if (on) this.hovered = a.address; else if (this.hovered === a.address) this.hovered = null; cx.notify(); })
      // One question is open at a time: a click on another's card opens it (Enter and its link go to the agent).
      .on_click((_e, cx) => {
        if (open || !ask?.choices.length) return this.go(a);
        this.opened = this.cur = a.address;
        this.curWorking = false;
        cx.notify();
      })
      .child(h_flex().h(20).gap(6).items_center()
        .child(this.mark(t, a.program, 14))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground).child(known ? task : at))
        .child(a.status === "blocked"
          ? div().flex_none().text_size(12).font_medium().text_color(t.blocked).child(a.since ? ago(now - a.since) : "")
          : a.status === "working" ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working) // still, as every mark here
          : over ? settle : div().flex_none().text_size(11).text_color(t.dim).child(tab?.changed_at ? ago(now - tab.changed_at) : "")))
      .child(div().pl(20).truncate().text_size(12).text_color(t.muted).child(known ? at : task))
      .when(Boolean(ask), (el) => {
        const text = ask.text, whole = open && ask.allow && text.length <= ALLOW_CHARS;
        return el.child(div().id(`ask-${a.address}`).ml(20).line_height(`${ASK_LINE}px`).text_size(13).text_color(t.foreground).tooltip(text)
          .when(open, (q) => q.mt(2).mb(3).font_medium()).when(open && !whole, (q) => q.max_h(ASK_LINE * ASK_LINES).overflow_hidden()).when(!open, (q) => q.truncate())
          .child(!whole && text.length > ASK_CHARS ? `${text.slice(0, ASK_CHARS).trimEnd()}…` : text));
      })
      .when(open, (el) => el.children(ask.choices.map((c, i) => this.option(t, a, c, i, busy))))
      .when(Boolean(note), (el) => el.child(div().ml(20).mt(2).text_size(12).text_color(note?.kind === "failed" ? t.blocked : t.muted).child(SAID[note?.kind])))
      .when(open || Boolean(note), (el) => el.child(h_flex().ml(20).mt(2).child(div().id(`term-${a.address}`).text_size(12).text_color(t.muted)
        .hover((s) => s.text_color(t.foreground)).role("button")
        .on_click((_e, cx) => { cx.stop_propagation(); this.go(a); }).child("Answer in its terminal"))));
  }

  // One choice: its number's chip and its label, two lines at most.
  option(t, a, c, i, busy) {
    return h_flex().id(`opt-${a.address}-${i}`).ml(-6).mr(-6).px(2).py(3).gap(6).flex_none().items_start().rounded(8).cursor_pointer()
      .tooltip(c.label).role("button").accessibility_label(c.label)
      .when(busy, (el) => el.opacity(0.5))
      .when(!busy, (el) => el.hover((s) => s.bg(alpha(t.blocked, 0.16))))
      .on_click((_e, cx) => { cx.stop_propagation(); this.pick(a, c.n, cx); })
      .child(h_flex().size(18).my(1).flex_none().items_center().justify_center().rounded(5).bg(alpha(t.foreground, 0.1))
        .text_size(11).text_color(t.foreground).child(String(i + 1)))
      .child(div().flex_1().min_w(0).max_h(40).overflow_hidden().line_height("20px").text_size(13).text_color(t.foreground).child(c.label));
  }

  tall(a) { return Boolean(this.askOf(a) || this.noteOf(a)); }

  // A card's height, once laid out: a plain one stands for all of them, one with a question only for itself.
  sizeCard(a, plain, h, cx) {
    if (this.tall(a)) { if (h !== this.askH[a.address]) { this.askH = { ...this.askH, [a.address]: h }; cx.notify(); } }
    else if (plain && h !== this.cardH) { this.cardH = h; cx.notify(); }
  }

  heading(t, id, label, count, folded) {
    return h_flex().h(GROUP_H).px(10).flex_none().items_center().child(foldTitle(t, { id, label, count, folded, ink: id === "inbox-need" ? t.blocked : null,
      toggle: () => setShared("sidebar.folds", withFold(shared("sidebar.folds"), id, !folded)) }));
  }

  // A quiet row at the foot: the Settled shelf's header.
  foot(t, id, icon, label, n, onClick, open) {
    return h_flex().id(id).h(FOOT_H).px(16).gap(8).flex_none().items_center().text_size(12).text_color(t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click(onClick)
      .child(icon).child(label).child(div().text_size(11).text_color(t.dim).child(String(n))).child(div().flex_1())
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).text_color(t.dim));
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const parent = new Map(terminals().map((x) => [x.address, x.parent]));
    const pane = new Map(panes().map((p) => [p.pane, p]));
    const tabbed = agents(), all = [...tabbed, ...subAgents(terminals(), new Set(tabbed.map((a) => a.address)))]; // + sub-agents (no tab)
    const cards = waiting(all, tabs, parent); // blocked anywhere, else done or idle in an unsettled tab (shared/waiting.js)
    const folds = shared("sidebar.folds"), list = [...cards, ...tabbed.filter((a) => a.status === "working")];
    const groups = GROUPS.map(([id, label, has]) => ({ id, label, agents: list.filter(has), folded: isFolded(folds, id) })).filter((g) => g.agents.length);
    const rows = groups.flatMap((g) => (g.folded ? [] : g.agents));
    // The cursor stays on its agent; when that card goes (answered and working again, settled) it takes the card now in its place.
    let i = rows.findIndex((a) => a.address === this.cur);
    if (i >= 0 && rows[i].status === "working" && !this.curWorking) i = -1;
    const walked = rows.filter((a) => a.status !== "working"); // its place is counted without Working, which sits between the others
    if (i < 0) i = walked.length ? rows.indexOf(walked[Math.min(this.curI ?? 0, walked.length - 1)]) : rows.length ? 0 : -1;
    this.cards = cards; // what waits on you: ⌘⇧I, the screens read
    this.rows = rows; // what the cursor walks
    this.cur = rows[i]?.address ?? null;
    this.curWorking = rows[i]?.status === "working";
    this.curI = Math.max(walked.indexOf(rows[i]), 0);
    this.order = [...(cards.length ? [] : [null]), ...groups.flatMap((g) => [null, ...(g.folded ? [] : g.agents.map((a) => a.address))])];
    this.kb.tick(cx);
    this.ringed = this.fh.is_focused();
    this.shareCursor("inbox.cursor", this.ringed && this.cur ? { kind: "agent", id: this.cur } : null);
    if (!rows.some((a) => a.address === this.hovered)) this.hovered = null; // gone without a hover-out
    setAgentOrder(agentOrder(cards, all)); // ⌘] / ⌘[ walk the inbox first
    const settled = [...tabs.values()].filter((tab) => tab.settled).sort((x, y) => (y.settled_at ?? 0) - (x.settled_at ?? 0));
    const lead = (tab) => all.find((a) => a.tab === tab.id && !parent.get(a.address));
    const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .track_focus(this.fh).on_key_down((e, cx) => this.key(e.keystroke, cx, e.is_held));

    if (isOff()) { // switched off (Emergence settings): draws nothing, but still sizes the column and orders the agents
      if (this.ringed) back();
      this.fitSpaces(cx, 0);
      return this.measured(root.id("inbox-off"));
    }
    const folded = this.sectionFolded();
    // Header, the list's content (plain cards are alike: one is measured), the feet and the open shelf.
    // The question whose choices show: the keyboard's card, else the one clicked, else the one that was, else the first.
    const choosable = rows.filter((a) => this.askOf(a)?.choices.length);
    this.openCard = (choosable.find((a) => this.ringed && a.address === this.cur) ?? choosable.find((a) => a.address === this.opened)
      ?? choosable.find((a) => a.address === this.openCard) ?? choosable[0])?.address;
    this.settle(now, cx);
    const cardH = this.cardH ?? CARD_H, asking = rows.filter((a) => this.tall(a)), plain = rows.find((a) => !this.tall(a));
    // A line of question (open, two and its choices) until it's measured.
    const guess = (a) => cardH + 4 + ASK_LINE + (a.address === this.openCard ? 45 + 26 * this.askOf(a).choices.length : 0);
    const extra = asking.reduce((sum, a) => sum + (this.askH[a.address] ?? guess(a)) - cardH, 0);
    this.fitSpaces(cx, folded ? HEADER_H : inboxHeight({ cards: rows.length, heads: groups.length, empty: !cards.length, cardH, extra, settled: settled.length, shelf: this.shelf }));
    const bound = keys().find((k) => k.action === "tabs-plus.attention")?.keys, needs = needYou(tabbed, terminals());
    // Header and inset line up with Herdr's Spaces list above (16px, 11.5px label).
    const section = this.measured(root.id("inbox")) // the id: on_size_change needs one
      .child(h_flex().h(HEADER_H).pt(10).pl(16).pr(12).gap(6).flex_none().items_center().text_size(12).text_color(t.dim)
        .child(foldTitle(t, { id: "inbox-fold", label: "Inbox", count: cards.length, medium: true, folded, toggle: () => this.toggleSection() }))
        .child(div().flex_1())
        .when(needs > 0 && (folded || groups[0]?.id !== "inbox-need" || groups[0].folded), (el) => el.child(div().flex_none().font_medium().text_color(t.blocked).child(`${needs} need${needs === 1 ? "s" : ""} you`)))
        .when(this.ringed && !folded && rows.length > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child("↵ go to")))
        .when(Boolean(bound) && (folded || !this.ringed), (el) => el.child(div().id("inbox-key").h(18).flex().items_center()
          .text_size(11).tooltip("Next agent that needs you")
          .child(bound.split("-").map((p) => GLYPH[p] ?? p.toUpperCase()).join("")))));
    if (folded) return section;
    return section
      .child(div().relative().flex_1().min_h(0).child(v_flex().id("inbox-list").size_full().px(6).pb(LIST_PAD).gap(CARD_GAP).overflow_y_scroll().track_scroll(this.list)
        .when(cards.length === 0, (el) => el.child(h_flex().h(EMPTY_H).flex_none().px(10).gap(8).items_center().text_size(12).text_color(t.dim)
          .child(svg("mods/workspace-chrome/circle-check.svg").size(14).flex_none()).child("All caught up")))
        .children(groups.flatMap((g) => [this.heading(t, g.id, g.label, g.agents.length, g.folded),
          ...(g.folded ? [] : g.agents.map((a) => this.card(t, a, tabs.get(a.tab), pane.get(a.pane), now)
            .when(a === plain || this.tall(a), (el) => el.on_size_change((size, cx) => this.sizeCard(a, a === plain, Math.round(size.height / zoom()), cx)))))])))
        .child(div().absolute().top(0).bottom(0).right(0).w(5).overflow_hidden().child(Scrollbar.vertical("inbox-list").absolute().inset_0()))) // thin, as Spaces'
      .when(settled.length > 0, (el) => el
        .child(this.foot(t, "inbox-settled", svg("mods/workspace-chrome/archive.svg").size(12), "Settled", settled.length,
          (_e, cx) => { this.shelf = !this.shelf; cx.notify(); }, this.shelf))
        .when(this.shelf, (el) => el.child(v_flex().id("inbox-shelf").flex_none().max_h(SHELF_MAX).px(6).pb(SHELF_PAD).overflow_y_scrollbar()
          .children(settled.map((tab) => {
            const a = lead(tab);
            return h_flex().id(`shelf-${tab.id}`).h(ROW_H).px(10).gap(8).flex_none().items_center().rounded(8).cursor_pointer()
              .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Bring it back").on_click(() => run("tab.select", { id: tab.id }))
              .child(this.mark(t, a?.program, 14))
              .child(div().flex_1().min_w(0).truncate().child(taskOf(a, tab, shared("tabs.auto")) || tab.name))
              .child(div().flex_none().text_size(11).text_color(t.dim).child(tab.settled_at ? ago(now - tab.settled_at) : ""));
          })))));
  }
}
