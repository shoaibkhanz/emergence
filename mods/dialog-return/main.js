// Rides beside one of Herdr's own dialogs (its worktree dialog, for Spaces' n and o) in a layout overlay: the two share
// the overlay, so when Herdr's dialog closes itself this closes too. Herdr's dialogs don't hand the keyboard back; this
// says so for them, as Emergence's own dialogs do (shared emergence.over): open when it opens, closed when it closes,
// with where you were then: Herdr's dialog moves you (selects a space) only after it closes, so the way back checks that
// once its wait is over (shared/keyboard-lib.js movedOn), and leaves the keyboard where Herdr put it if you moved on.
// It draws nothing and never takes the keyboard. Opener: openOverlay({ kind: "dialog", layout: { type: "column",
// children: [{ type: "block", content: { mod: "worktree", props } }, { type: "block", size: { px: 0 }, content: { mod: "dialog-return" } }] } }).
import { View, div } from "gpui-kit";
import { setShared, focused, spaces } from "herdr";
import { OVER, overSignal } from "./keyboard-lib.js";

const now = () => ({ space: focused()?.space ?? null, count: (spaces() ?? []).length });

export default class DialogReturn extends View {
  init() {
    this.before = now();
    setShared(OVER, overSignal(true));
  }

  // Herdr's hook, on every close: Esc, its own buttons, a click beside it.
  async close() { setShared(OVER, { ...overSignal(false), from: this.before }); }

  render() { return div(); }
}
