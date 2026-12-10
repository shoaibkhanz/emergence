// Spaces' ← on a space with no worktree for it to delete and nothing to fold (lib.js closeTarget), as methods of Spaces
// (main.js adds them; key() calls askClose). It asks first in confirm-safe (Cancel selected; Esc cancels), whose Close
// runs spaces-plus.close: a mod command carries no args, so the space waits in this.closing. Closing ends its terminals
// and agents; the folder stays. Herdr then gives the next space's terminal the keyboard: Spaces takes it back if it was
// asked from the keyboard, as delete does (main.js act).
import { openOverlay, run } from "herdr";

export const closeKey = {
  askClose(target) {
    this.askShown = ++this.asks; // a delete or archive asked before, still reading Git, must not open over this (main.js ask)
    this.closing = { target, keys: this.kb.resume || this.ringed };
    openOverlay({ mod: "confirm-safe", kind: "window", key: "confirm-safe", width: 440, height: 242, props: {
      title: "Close space?", name: target.name, detail: "Its terminals end. The folder stays.", path: target.folder,
      action: "Close", danger: true, command: { name: "spaces-plus.close" } } });
  },

  closeAsked(cx) {
    const c = this.closing;
    this.closing = null;
    if (!c) return;
    run("space.close", { id: c.target.id, confirmed: true });
    if (c.keys) cx.timer.after(300, (cx) => { this.takeKeys(); cx.notify(); });
  },
};
