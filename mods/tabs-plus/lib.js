// tabs-plus' decisions, kept pure for bun test.

// How long a panel's "bring me along" (shared "panel.carry": { id, at }) stays good: long enough for the space switch
// it was set before to land, short enough that a later switch of yours isn't taken for it.
export const CARRY_MS = 2000;

// The side panel a space shows when you switch to it: the one it had (stored; closed if it never had one), unless the
// switch came from a panel (the Agents graph's jump to an agent), which then comes along. Only a panel this layout has.
export function panelOnSwitch({ stored, enabled, carry, now }) {
  const want = carry && now - carry.at <= CARRY_MS ? carry.id : stored ?? null;
  return enabled.includes(want) ? want : null;
}

// What a press does to a panel that's `showing` or not: its button (want: null) opens or closes it. In the Git panel,
// on `tab`, a tab's own key (want) switches to it, and closes the panel only if that tab's already showing.
export function gitKey({ showing, tab, want }) {
  if (!showing) return "open";
  return want === null || want === tab ? "close" : "switch";
}

// The sidebar's open width, and the narrowest it may be: an old rail (48) or dots (20) saved before the sidebar could
// only be open or hidden, and an edge dragged below 200, both count as folded.
export const OPEN_W = 268;
export const OPEN_MIN = 200;

// No node means hidden; hidden wins over width. Anything narrower than OPEN_MIN is folded, the rest open.
export function sidebarState(s) {
  if (!s || s.hidden) return "hidden";
  if (s.size?.px < OPEN_MIN) return "folded";
  return "open";
}

// A saved width is only used when it's a real number wide enough to show the sidebar; otherwise the default.
export function openWidth(saved) {
  return Number.isFinite(saved) && saved >= OPEN_MIN ? saved : OPEN_W;
}

// The Git panel's full size: hides an open sidebar (there, showing and at least OPEN_MIN wide; anything else counts as
// hidden, one with no width too, which sidebarState calls open). The terminal keeps the sidebar's width, or the one it
// opens at, and the panel takes the rest of the window (layout px), less 25 (the divider, the work row's padding and gap).
export function fullSize({ node, saved, width }) { // width: the window in layout px (window-fit.js windowSize)
  const hide = Boolean(node && !node.hidden && node.size?.px >= OPEN_MIN);
  return { hide, px: Math.round(width) - 25 - (hide ? node.size.px : openWidth(saved)) };
}

// The badge text for panes waiting on you; empty when none are.
export function needsLabel(n) {
  if (n === 0) return "";
  return `${n} ${n === 1 ? "needs" : "need"} you`;
}
