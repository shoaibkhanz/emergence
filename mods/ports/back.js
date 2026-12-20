// The keyboard back to the pane it came from: focused() keeps reporting that one while a mod holds the keyboard. Also
// the panels' Esc ("tabs-plus.back").
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
import { focused, run } from "herdr";

export function back() {
  const f = focused();
  if (f) run("pane.focus", f.pane ? { pane: f.pane } : { terminal: f.terminal });
}
