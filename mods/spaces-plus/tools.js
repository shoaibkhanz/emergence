// Spaces' tools: four buttons in its heading (Filter, Show the current space, Expand all, Collapse all) and the filter
// box under it. They're methods of Spaces (main.js adds them), which has the rows and the folds. Their own state:
// filtering (the box is open), input (its text), onHeading (the pointer is on the heading), next (afterRows) and
// leftBox (leaveBox).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { spaces, shared, setShared } from "herdr";
import { withFold } from "./fold.js";
import { sidebarHidden } from "./keyboard.js";
import { addWorktrees, isMatch, BOX_H, BOX_GAP } from "./lib.js";

const TOOLS = [["filter", "list-filter", "Filter"], ["current", "locate-fixed", "Show the current space"],
  ["expand", "chevrons-up-down", "Expand all"], ["collapse", "chevrons-down-up", "Collapse all"]];
const BOX_KEYS = ["up", "down", "left", "right", "enter", "escape"];
const WAIT = 1000; // how long what a button left may wait for its draw (ms)

// What the list says when nothing matches the filter.
export const noMatch = (t) => h_flex().id("spaces-none").h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child("No spaces match.");

export const tools = {
  initTools() {
    this.filtering = this.onHeading = false;
    this.next = null;
    this.input = InputState.new({ placeholder: "Filter spaces" });
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", (_e, cx) => this.leaveBox(false, cx));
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
    return v_flex().h(BOX_H + BOX_GAP).flex_none().px(8)
      .child(h_flex().id("spaces-box").h(BOX_H).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.input).text_color(t.dim)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_key_down((e, cx) => this.boxKey(e, cx))
        .child(svg("mods/spaces-plus/list-filter.svg").size(14).flex_none())
        .child(Input.new(this.input).id("spaces-input").flex_1().min_w(0).h_full().text_size(13).text_color(t.foreground).accessibility_label("Filter spaces")));
  },

  // A key pressed in the box, on its way to the section's key(), where ← and → ask to delete or archive. Arrows, Enter
  // and Esc stop here, whatever is held with them. A letter can't, or it wouldn't be typed: it goes on, as the rest do,
  // to key()'s first check. Without that check, h/j/k/l could move the cursor or fold rows, but never delete or archive.
  // Enter is the box's "submit" (initTools). ctrl-j and ctrl-l are keys.json's: they leave the box open.
  boxKey(e, cx) {
    if (!BOX_KEYS.includes(e.key)) return;
    cx.stop_propagation();
    if (e.key === "escape") this.leaveBox(true, cx);
    else if (e.keystroke === "down") this.leaveBox(false, cx);
  },

  // Esc (close), Enter and ↓ are the only ways from the box to the list. The list gets the keyboard once the press is
  // over: Enter sends "submit" and can arrive as a key too, which must not find the keyboard in the list. Esc's box
  // stays until then, so the keyboard is never in a box that has gone. Closed by then (folding closes it): nothing to
  // do. Folded or hidden: Esc only closes it. The same key, still down, then repeats in the list: key() ignores it
  // (leftBox).
  leaveBox(close, cx) {
    cx.timer.after(0, (cx) => {
      if (!this.filtering) return;
      if (this.sectionFolded() || sidebarHidden()) {
        if (close) this.closeBox();
        return;
      }
      const first = close ? null : this.rows.find((r) => isMatch(r, this.query()));
      if (!close && !first) return;
      if (close) this.clearBox();
      else this.cur = first.key;
      this.leftBox = true;
      this.takeKeys();
      cx.notify();
    });
  },

  clearBox() {
    this.filtering = false;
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
    this.next = { at: Date.now(), row: null };
  },

  // A press on a button. It cancels what the last one left waiting, and never gives the list the keyboard.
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
    if (this.remote.length && this.folded.delete(on)) localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
    this.cur = row.key;
    this.next = { at: Date.now(), row: row.key };
  },

  // Every draw, once its rows are worked out. Unfolded (shared() can be a few draws behind), it does what a button left
  // waiting, once, and not after WAIT: scrolls to a row, or gives the box the keyboard (row: null) just after the draw
  // that shows it. Another button, or the section's name, cancels it. Folded with the box open and nothing waiting, a
  // fold has come in late, or not by the name: the box goes.
  afterRows(folded, cx) {
    const { next } = this;
    if (folded) {
      if (this.filtering && !next) cx.timer.after(0, (cx) => { if (this.filtering && this.sectionFolded()) { this.closeBox(); cx.notify(); } });
      return;
    }
    this.next = null;
    if (!next || Date.now() - next.at > WAIT) return;
    if (next.row) this.scrollTo(next.row);
    else cx.timer.after(0, () => { if (this.filtering && !this.sectionFolded() && !sidebarHidden()) this.input.focus(); });
  },

  // Every row there could be, whatever is folded, for the spaces at the last draw.
  everyRow() {
    const open = this.open ?? [];
    return addWorktrees(open, this.trees, new Set(), shared("spaces.archived") ?? {}, new Set(open.map((r) => r.w.id)));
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
