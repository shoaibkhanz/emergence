// A dialog's half of Emergence's keyboard handoff (RECIPE "Focus rule"): closing a dialog gives the keyboard back to
// whoever had it (a panel's comeBack, shared/keyboard.js), unless the dialog moved you on (went). Every dialog, menu
// and palette of ours holds the keyboard through this; the signal's shape lives in keyboard-lib.js beside its reader.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
//
//   init(_props, cx) { …; this.dialog = holdKeyboard(cx, () => this.handle.focus(), [300]); }
//   async close() { this.dialog.closed(); }          // Herdr's hook: runs on every close (yours, Esc, a click outside)
//   on Cancel / Esc:  this.dialog.dismiss();          // the keyboard goes back
//   on Open / Go to:  this.dialog.dismiss(true);      // it stays where you sent it
import { setShared, closeOverlay, props } from "herdr";
import { OVER, overSignal } from "./keyboard-lib.js";

// focus: moves the keyboard onto the dialog's own element (its focus handle, or its search field).
// refocus: ms after opening to focus it again, while it's still open (Herdr can hand an overlay the keyboard late).
export function holdKeyboard(cx, focus, refocus = []) {
  let state = "open", went = false; // open → leaving (dismissed, not yet closed) → closed
  setShared(OVER, overSignal(true));
  focus();
  for (const ms of refocus) cx.timer.after(ms, () => { if (state === "open") focus(); });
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
