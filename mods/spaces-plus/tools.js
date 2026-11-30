// Spaces' tools: four buttons in its heading (Filter, Show the current space, Expand all, Collapse all) and the filter
// box under it. They're methods of Spaces (main.js adds them), which has the rows and the folds. Their own state:
// filtering (the box is open), input (its text), onHeading (the pointer is on the heading), inBox (boxHas), leftBox
// (focusList), next (wait), opened (when the box was opened, until a draw shows it) and late (watchFold's one timer).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { spaces, shared, setShared } from "herdr";
import { withFold } from "./fold.js";
import { sidebarHidden } from "./keyboard.js";
import { addWorktrees, matchSpaces, isMatch, machineOf, BOX_H, BOX_GAP } from "./lib.js";

const TOOLS = [["filter", "list-filter", "Filter"], ["current", "locate-fixed", "Show the current space"],
  ["expand", "chevrons-up-down", "Expand all"], ["collapse", "chevrons-down-up", "Collapse all"]];
const BOX_KEYS = ["up", "down", "left", "right", "enter", "escape"];
const WAIT = 1000; // how long what's left for the next unfolded draw may wait for it (ms)

// What the list says when nothing matches the filter.
export const noMatch = (t) => h_flex().id("spaces-none").h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child("No spaces match.");

export const tools = {
  initTools() {
    this.filtering = this.onHeading = this.inBox = this.leftBox = false;
    this.next = this.opened = this.late = null;
    this.input = InputState.new({ placeholder: "Filter spaces" });
    this.input.on("focus", () => this.boxHas()); // may never fire: only one sign of several
    this.input.on("change", (_e, cx) => { this.boxHas(); cx.notify(); });
    this.input.on("submit", (_e, cx) => { this.boxHas(); this.leaveBox(false, cx); });
  },

  // What the rows are filtered by: "" when the box is closed or blank.
  query() { return this.filtering ? this.input.value().trim() : ""; },

  // Drawn like +, and made only while they show: hidden, they take no room and no clicks.
  toolButtons(t) {
    return TOOLS.map(([tool, icon, label]) => div().id(`spaces-${tool}`).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(label).role("button").accessibility_label(label)
      .on_click((_e, cx) => this.pressTool(tool, cx)).child(svg(`mods/spaces-plus/${icon}.svg`).size(14)));
  },

  // The pointer reached or left the heading. Herdr can miss a departure: the buttons then stay, which does no harm.
  hoverHeading(on, cx) {
    if (on === this.onHeading) return;
    this.onHeading = on;
    cx.notify();
  },

  // A press in the box stops there, or the section would take the keyboard from it.
  filterBox(t) {
    const press = (_e, cx) => { cx.stop_propagation(); this.boxHas(); };
    return v_flex().h(BOX_H + BOX_GAP).flex_none().px(8)
      .child(h_flex().id("spaces-box").h(BOX_H).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.input).text_color(t.dim)
        .on_mouse_down("left", press).on_mouse_down("right", press).on_mouse_down("middle", press).on_key_down((e, cx) => this.boxKey(e, cx))
        .child(svg("mods/spaces-plus/list-filter.svg").size(14).flex_none())
        .child(Input.new(this.input).id("spaces-input").flex_1().min_w(0).h_full().text_size(13).text_color(t.foreground).accessibility_label("Filter spaces")));
  },

  // A key pressed in the box, on its way to the section's key(), where ← and → ask to delete or archive. Arrows, Enter
  // and Esc stop here, whatever is held with them. A letter can't, or it wouldn't be typed: it goes on, as the rest do,
  // to key()'s first check. Without that check, h/j/k/l could move the cursor or fold rows, but never delete or archive.
  // Enter is the box's "submit" (initTools). ctrl-j and ctrl-l are keys.json's: they leave the box open.
  boxKey(e, cx) {
    this.boxHas();
    if (!BOX_KEYS.includes(e.key)) return;
    cx.stop_propagation();
    if (e.key === "escape") this.leaveBox(true, cx);
    else if (e.keystroke === "down") this.leaveBox(false, cx);
  },

  // Any sign that the box has the keyboard. From then on it's the box's (inBox): when Spaces takes the keyboard back, it
  // goes there, and never to the list, until Esc, Enter or ↓ gives it to the list, or the box closes. Nothing says that
  // it has left the box, so this never takes it from a terminal by itself (held, in main.js, is only the list's).
  // Drawn, so watchFold's timer for a box still opening isn't needed, and mustn't be in the way of one for a late fold.
  boxHas() {
    if (!this.filtering) return;
    this.inBox = true;
    if (this.sectionFolded()) return;
    this.late?.cancel();
    this.late = null;
  },

  // The only place the box is given the keyboard, and only while it's drawn. Returns whether it was.
  focusBox() {
    if (!this.filtering || this.sectionFolded() || sidebarHidden()) return false;
    this.boxHas();
    this.input.focus();
    return true;
  },

  // The only place the list is given the keyboard. With the box open, a key held down there could go on to repeat in the
  // list: key() ignores repeats (leftBox) until a new press.
  focusList() {
    if (this.filtering) this.leftBox = true;
    this.fh.focus();
  },

  // Spaces takes the keyboard back (main.js takeKeys): true if the list mustn't get it. A box that's waiting to be drawn
  // gets it then (afterRows). One the keyboard was last in gets it now, unless the sidebar is hidden. A late fold (see
  // watchFold) closes the box first, so a key held in it counts as one that left it.
  boxTakes() {
    if (!this.filtering) return false;
    if (this.sectionFolded() && !this.opening()) {
      this.leftBox = true;
      this.closeBox();
      return false;
    }
    if (this.waiting()?.to === "box") return true;
    if (this.inBox) this.focusBox();
    return this.inBox;
  },

  // Esc (close), Enter and ↓ are the only ways from the box to the list. The list gets the keyboard once the press is
  // over: Enter sends "submit" and can arrive as a key too, which must not find the keyboard in the list. Esc's box
  // stays until the list has it, so it's never in a box that has gone. Closed by then (folding closes it): nothing to
  // do. Folded or hidden: Esc only closes it. The next draw scrolls to the cursor's row.
  leaveBox(close, cx) {
    cx.timer.after(0, (cx) => {
      if (!this.filtering) return;
      if (this.sectionFolded() || sidebarHidden()) {
        if (close) { this.closeBox(); cx.notify(); }
        return;
      }
      const first = close ? null : this.rowsNow().first();
      if (!close && !first) return;
      if (first) this.cur = first.key;
      this.inBox = false;
      this.focusList();
      if (close) this.clearBox();
      this.wait("cursor");
      cx.notify();
    });
  },

  clearBox() {
    this.filtering = this.inBox = false;
    this.next = this.opened = null;
    this.input.set_value("");
  },

  // Every other way of closing it. blur() comes first: it does nothing unless the box has the keyboard (which a mod
  // can't ask, and its focus and blur events may not fire), and then Herdr gives the keyboard to the terminal or dialog.
  closeBox() {
    if (!this.filtering) return;
    this.input.blur();
    this.clearBox();
  },

  openBox() {
    this.unfold();
    this.filtering = true;
    if (shared("sidebar.keys") !== "spaces") setShared("sidebar.keys", "spaces"); // as when the list has the keyboard
    this.opened = Date.now();
    this.wait("box");
  },

  // Opened, but no draw has shown it yet: a folded draw is shared() behind, not a late fold.
  opening() { return this.opened !== null && Date.now() - this.opened <= WAIT; },

  // A press on a button. It cancels what's waiting for a draw, and never gives the list the keyboard.
  pressTool(tool, cx) {
    this.next = null;
    if (tool === "filter" && !this.filtering) this.openBox();
    else if (tool !== "expand") this.closeBox();
    if (tool === "current") this.showCurrent();
    if (tool === "expand") { this.saveFolds([]); this.unfold(); }
    if (tool === "collapse") this.saveFolds([...this.foldedSpaces, ...this.everyRow().filter((r) => r.kids).map((r) => r.w.id)]);
    cx.notify();
  },

  // Unfolds only what hides the current space's row: Spaces, its parent repo and its machine. Not listed: only Spaces.
  showCurrent() {
    this.unfold();
    const w = spaces().find((s) => s.active), on = w?.machine ?? null;
    const row = this.headingOnly(on) ? null : this.everyRow().find((r) => r.key === `s:${w?.id}`);
    if (!row) return;
    const repos = [...this.foldedSpaces].filter((id) => `s:${id}` !== row.parent);
    if (repos.length < this.foldedSpaces.size) this.saveFolds(repos);
    if (this.rowsNow().remote.length && this.folded.delete(on)) localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
    this.cur = row.key;
    this.wait(row.key);
  },

  // The one thing left for the next draw with Spaces unfolded (shared() can be a few draws behind), done once: give the
  // keyboard to the "box", or scroll to the "cursor" (its row by then) or to a row's key. A new one replaces it. A
  // button, the section's name or closing the box cancels it, and after WAIT it counts as none.
  wait(to) { this.next = { at: Date.now(), to }; },
  waiting() { return this.next && Date.now() - this.next.at <= WAIT ? this.next : null; },

  // Every draw, once its rows are worked out. The box is given the keyboard just after the draw that shows it; until
  // then it's already the box's, so nothing else gives it to the list.
  afterRows(folded, cx) {
    if (folded) return this.watchFold(cx);
    const to = this.waiting()?.to;
    this.next = this.opened = null;
    if (to === "box") {
      this.inBox = true;
      cx.timer.after(0, (cx) => { if (this.focusBox()) cx.notify(); }); // the redraw tells the dialog holder
    } else if (to) this.scrollTo(to === "cursor" ? this.cur : to);
  },

  // Folded with the box open, and not just because shared() is behind (opening): a fold has come in late, not by the
  // name, or it undid the box's own unfold. Then the box goes. One timer does it, as a draw can't, and as there may be no
  // more draws: at once, or once the box has had its time to open. It's only booked again if the box has been drawn, or
  // closed and opened, since.
  watchFold(cx) {
    if (!this.filtering || this.late || !this.sectionFolded()) return;
    const { opened } = this;
    this.late = cx.timer.after(this.opening() ? opened + WAIT + 1 - Date.now() : 0, (cx) => {
      this.late = null;
      if (this.opened !== opened) return this.watchFold(cx);
      if (!this.filtering || !this.sectionFolded()) return;
      this.closeBox();
      cx.notify();
    });
  },

  // Every row there could be, whatever is folded, for the spaces at the last draw (this.open).
  everyRow(archived = shared("spaces.archived") ?? {}) {
    const open = this.open ?? [];
    return addWorktrees(open, this.trees, new Set(), archived, new Set(open.map((r) => r.w.id)));
  },

  // What the list shows with the text and folds as they are now, for the spaces at the last draw. grouped() draws it and
  // Enter and ↓ choose from it, so they can't disagree. rows: all of them; shown: less those under a header alone; first():
  // the first on screen that matches itself (by machine, as drawn: this computer, then the others by name); remote: the
  // other machines; unfiltered: how many rows there would be with no text.
  rowsNow(archived = shared("spaces.archived") ?? {}) {
    const text = this.query(), all = addWorktrees(this.open ?? [], this.trees, this.foldedSpaces, archived, this.othersOpen);
    const remote = [...new Set([...all.map(machineOf).filter(Boolean), ...this.machines.map((m) => m.name), ...Object.keys(this.reconnecting)])].sort();
    // A folded machine draws only its header too (not with filter text).
    const visible = (list, folds) => list.filter((r) => !remote.length || !((folds && this.folded.has(machineOf(r))) || this.headingOnly(machineOf(r))));
    const rows = text ? matchSpaces(this.everyRow(archived), text) : all, shown = visible(rows, !text);
    const first = () => [null, ...remote].flatMap((m) => shown.filter((r) => machineOf(r) === m)).find((r) => isMatch(r, text));
    return { text, rows, shown, first, remote, unfiltered: visible(all, true).length };
  },

  // A machine that's reconnecting or rebuilt draws only its header: none of its rows is the cursor's.
  headingOnly(m) { return !!this.reconnecting[m] || this.rebuilt(this.machines.find((k) => k.name === m)); },

  unfold() { if (this.sectionFolded()) setShared("sidebar.folds", withFold(shared("sidebar.folds"), "spaces", false)); },

  saveFolds(ids) {
    this.foldedSpaces = new Set(ids);
    localStorage.setItem("spaces.folded", JSON.stringify([...this.foldedSpaces]));
  },

  scrollTo(key) {
    const at = (this.drawn ?? []).indexOf(key);
    if (at >= 0) this.list.scroll_to_item(at);
  },
};
