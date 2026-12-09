// Where ctrl-h/j/k/l goes once no editor takes it. Herdr's pane.go moves only between a tab's own panes, never out to
// the sidebar, though Spaces is focusable: so at the left edge (pane.go left the focus where it was), ctrl-h gives
// Spaces the keyboard, as ⌘B's show does, when the sidebar shows it. A hidden or folded one stays as it is.

export const SETTLE_MS = 60; // pane.go's focus change has landed by then

// The layout's sidebar block shows its sections: there, not hidden, and not folded below 200 px (tabs-plus OPEN_MIN).
export const sidebarOpen = (node) => Boolean(node) && !node.hidden && !(node.size?.px < 200);

// h: Herdr's run, focused, a sleep and whether the sidebar is open (sidebarOpen of the layout's).
export async function go(dir, h) {
  const from = h.focused()?.pane;
  h.run("pane.go", { direction: dir });
  if (dir !== "left") return;
  await h.sleep(SETTLE_MS);
  if (from != null && h.focused()?.pane === from && h.sidebar()) h.run("spaces-plus.focus"); // no pane: a side chat, a window
}
