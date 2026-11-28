// A dialog's half of Emergence's keyboard handoff (RECIPE "Focus rule"): closing a dialog gives the keyboard back to
// whoever had it (a panel's comeBack, shared/keyboard.js), unless the dialog moved you on (went). Every dialog, menu
// and palette of ours holds the keyboard through this; the signal's shape lives in keyboard-lib.js beside its reader.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
//
//   init(_props, cx) { …; this.dialog = holdKeyboard(cx, () => this.handle.focus()); }
//   async close() { this.dialog.closed(); }          // Herdr's hook: runs on every close (yours, Esc, a click outside)
//   on Cancel / Esc:  this.dialog.dismiss();          // the keyboard goes back
//   on Open / Go to:  this.dialog.dismiss(true);      // it stays where you sent it
import { setShared, closeOverlay, props } from "herdr";
import { OVER, overSignal } from "./keyboard-lib.js";

// Herdr can hand a new overlay the keyboard a moment late, and how late varies (Jump lost typing before 150 ms, the keys
// list needed 600): focus again at each, while the dialog is still open. Focusing what has the keyboard does nothing.
// ponytail: a click inside a dialog in its first 600 ms is pulled back to `focus`; text fields have no is_focused to
// guard with. Only matters for a dialog with two focus targets (none today).
const REFOCUS_MS = [150, 600];

// focus: moves the keyboard onto the dialog's own element (its focus handle, or its search field).
export function holdKeyboard(cx, focus) {
  let state = "open", went = false; // open → leaving (dismissed, not yet closed) → closed
  setShared(OVER, overSignal(true));
  focus();
  for (const ms of REFOCUS_MS) cx.timer.after(ms, () => { if (state === "open") focus(); });
  return {
    dismiss(movedOn = false) {
      went = movedOn;
      state = "leaving";
      closeOverlay(props().overlay);
    },
    closed() {
      if (state === "closed") return;
      state = "closed";
      setShared(OVER, overSignal(false, went));
    },
  };
}
