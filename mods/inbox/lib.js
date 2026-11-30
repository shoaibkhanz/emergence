import { isFolded } from "./fold.js";

// The sidebar column shared by Spaces, the inbox and Ports (H, measured). Spaces gets the height its rows want while
// the inbox's content still fits, but never under half of what the two share, never under 60px and never leaving the
// inbox under 90px; Ports gets at least what its rows need (portsMin, from mods/ports), plus the slack under the
// inbox's cards, so it sits right below them. Before the first measure (H 0): Spaces at
// most 285px.
// Side chats (mods/side-chats, the last section, after Ports) is taken out first, all of what it wants (sideWant); a long
// inbox never squeezes it (the cards scroll). A column that can't hold Spaces' 60, the inbox's 90 and Ports' minimum
// besides shrinks it to what's left, down to nothing (its list scrolls): it never pushes a section past its floor.
export const INBOX_MIN = 90, SPACES_MIN = 60, SPACES_FIRST = 285, SPACES_FOLDED = 31; // Spaces' heading is shorter than HEADER_H
// A section the person dragged (sized: shared sidebar.sized, {spaces?, ports?, "side-chats"?: px}) keeps that size in
// place of its want, as far as the column holds it with Spaces' 60 and the inbox's 90 (the saved size stays, so room
// coming back restores it); a dragged Ports or Side chats keeps one line.
// inboxOff: switched off in Emergence settings, it needs no room (it still sizes the rest).
// folds: the sections folded to their headings (foldsShown). One's dragged size waits until it opens. A folded Spaces
// is exactly spacesFolded, and a folded inbox keeps inboxFolded instead of 90 (foldedPx: a heading, or the layout's
// own min); the folded sections' wants and need are already that short.
export function splitColumn({ H, spacesWant, need, portsMin, sideWant = 0, sized = {}, inboxOff = false,
  folds = {}, spacesFolded = SPACES_FOLDED, inboxFolded = HEADER_H }) {
  const foldedSpaces = isFolded(folds, "spaces"), spacesMin = foldedSpaces ? spacesFolded : SPACES_MIN;
  const inboxMin = inboxOff ? 0 : isFolded(folds, "inbox") ? inboxFolded : INBOX_MIN;
  if (inboxOff) need = 0;
  sized = Object.fromEntries(Object.entries(sized).filter(([id]) => !isFolded(folds, id)));
  // A dragged Ports or Side chats keeps one line (EMPTY_H), so neither is dragged out of sight for good. With nothing
  // to show (Ports: Working alone, FOOT_H) its dragged size waits until it has rows again.
  const { ports: draggedPorts, "side-chats": draggedSide, ...others } = sized;
  sized = { ...others, ...(portsMin > FOOT_H && draggedPorts != null && { ports: draggedPorts }), ...(sideWant && draggedSide != null && { "side-chats": draggedSide }) };
  sized = { ...sized, ...Object.fromEntries(["ports", "side-chats"].filter((k) => sized[k] != null).map((k) => [k, Math.max(EMPTY_H, sized[k])])) };
  const min = sized.ports ?? portsMin, sideAsk = sized["side-chats"] ?? sideWant;
  const side = !sideAsk ? 0
    : H ? Math.max(0, Math.min(sideAsk, H - spacesMin - inboxMin - min)) : sideAsk;
  const rest = H ? H - side : 0, pool = rest - min;
  const spaces = foldedSpaces ? spacesFolded : Math.round(sized.spaces != null ? (rest ? Math.max(SPACES_MIN, Math.min(sized.spaces, pool - inboxMin)) : sized.spaces)
    : rest ? Math.max(SPACES_MIN, Math.min(spacesWant, pool - inboxMin, Math.max(pool - need, pool / 2))) : Math.min(spacesWant, SPACES_FIRST));
  const ports = sized.ports != null ? (rest ? Math.max(0, Math.min(sized.ports, rest - spaces - inboxMin)) : sized.ports)
    : rest ? Math.max(min, Math.round(rest - spaces - Math.max(need, inboxMin))) : min;
  return { spaces, side, ports };
}

// The sections folded now, of those saved (shared sidebar.folds). One with no heading isn't (Ports with no rows or only
// an error, Side chats with none), nor is a switched-off inbox: their saved folds wait.
export function foldsShown(saved, { portsWant, sideWant, inboxOff }) {
  const heading = { spaces: true, inbox: !inboxOff, ports: portsWant >= HEADER_H + FOOT_H, "side-chats": sideWant > 0 };
  return Object.fromEntries(Object.keys(heading).filter((id) => heading[id] && isFolded(saved, id)).map((id) => [id, true]));
}

// The height to ask for a folded section: px, or its layout node's `min` if that's more, as Herdr may refuse to go
// lower (a person's own layout can have a higher min than ours).
export const foldedPx = (node, px) => (Number.isFinite(node?.min) ? Math.max(px, node.min) : px);

// Which sidebar sections the person dragged (no drag event: told apart from this inbox's own resizes). laid: {id: px}
// as the layout has them; sent: {id: {px, prev?, from, applied}}, what the inbox asked for (and asked before, maybe
// still in flight) and from what size (main.js
// fitSpaces). A first look adopts what's there (sizes restored at start aren't drags); a send waits until the layout
// moves off `from`; then, and from then on, a size more than a pixel (zoom's rounding) from what was asked is a drag:
// splitColumn never asks for more than the column holds, so Herdr doesn't trim the inbox's sends. -> {drags: {id: px}, sent}.
// ponytail: Herdr shrinking a section itself (a window too short for the inbox's 90) reads as a drag; the settings
// switch resets it.
// Folding (nextTurn): the size of a section that's folded, or has just folded or unfolded (still: {id: true}), is never
// a drag, nor is one asked for while the folds changed (asked: {id: [px]}).
export function dragsOf(sent, laid, { still = {}, asked = {} } = {}) {
  const drags = {}, next = { ...sent };
  for (const [id, px] of Object.entries(laid)) {
    const s = sent[id];
    if (s && !s.applied && px === s.from) continue;
    const ours = still[id] || asked[id]?.some((a) => Math.abs(px - a) <= 1);
    if (s && !ours && Math.abs(px - s.px) > 1 && Math.abs(px - (s.prev ?? s.px)) > 1) drags[id] = px; // either send in flight is ours
    next[id] = { px, from: px, applied: true };
  }
  return { drags, sent: next };
}

// A turn: what isn't a drag while the folds change. One click resizes several sections, some in steps (a section
// shares its new want a draw after the click), so more resizes can be on their way than `sent` keeps. From the look
// that finds the folds changed, every size asked for is kept (asked), with those already on their way, and the
// sections that folded or unfolded can't be dragged at all (still): a late one can stop short of what was asked (a min
// that layout() doesn't show), and nothing tells that from a drag.
// at: when a new size was last asked for (null: no turn). It's over LANDS_MS later (endTurn): before a look's drags are
// told apart if the look before left the column at rest and the sidebar hasn't been hidden since, else after the first
// look that fits it: resizes also land while it's hidden, with no looks, and a column can seem at rest with more on
// their way (main.js fitSpaces).
export const LANDS_MS = 1000;
const withAsked = (asked, id, sizes) => ({ ...asked, [id]: [...new Set([...(asked[id] ?? []), ...sizes])] });

export const endTurn = (turn, now) => (turn.at !== null && now - turn.at > LANDS_MS ? { ...turn, at: null, still: {}, asked: {} } : turn);

export function nextTurn(turn, folds, sent, now) {
  if (!turn) return { folds, at: null, still: {}, asked: {} }; // the first look: folded already, not now
  const changed = [...new Set([...Object.keys(turn.folds), ...Object.keys(folds)])].filter((id) => turn.folds[id] !== folds[id]);
  if (!changed.length) return turn;
  const onWay = Object.entries(sent).filter(([, s]) => !s.applied);
  return { folds, at: now, still: { ...turn.still, ...Object.fromEntries(changed.map((id) => [id, true])) },
    asked: onWay.reduce((asked, [id, s]) => withAsked(asked, id, [s.px, s.prev ?? s.px]), turn.asked) };
}

// Asking for the same size again (an open section does, on every draw until it lands) doesn't make the turn longer.
export const askedIn = (turn, id, px, now) =>
  turn.at === null || turn.asked[id]?.includes(px) ? turn : { ...turn, at: now, asked: withAsked(turn.asked, id, [px]) };

// The column's height (splitColumn's H): the inbox's own (ownH, null before its first measure: 0) plus what each other
// section drew (shown, from its shared ".h"; px, what the layout gives it, until it shares one). Null while a resize
// is on its way, a section not yet drawn at the size it was given: the inbox measures itself in the same layout pass
// but the others share theirs a pass later, and counting the stale one sized the column short, then right, forever
// (the sidebar flickered). A pixel's difference is zoom's rounding. `waited`: the same mismatch is still there a while
// later (main.js), so it isn't on its way: the column can't hold what was asked, and what's drawn is the truth.
export function columnHeight(ownH, blocks, waited = false) {
  if (ownH == null) return 0;
  const drawn = blocks.map(({ px = 0, shown }) => (px ? shown ?? px : 0)); // given nothing: nothing, whatever it last shared
  const settled = blocks.every(({ px = 0 }, i) => Math.abs(drawn[i] - px) <= 1);
  return settled || waited ? ownH + drawn.reduce((a, b) => a + b, 0) : null;
}

// The inbox block's parts (px), drawn by main.js with these same numbers. HEADER_H, ROW_H and EMPTY_H are the
// sidebar's section sizes (Ports, Side chats; lib.test.js checks they agree); LIST_PAD is the room under the last card,
// as Spaces leaves under its last row.
export const HEADER_H = 41, ROW_H = 30, EMPTY_H = 32, LIST_PAD = 14, CARD_GAP = 2, CARD_H = 50, FOOT_H = 32,
  SHELF_MAX = 160, SHELF_PAD = 6;

// The height the inbox needs (fitSpaces' need): header, its cards (cardH: one measured, all alike; CARD_H until then)
// or "All caught up", LIST_PAD, then the Settled foot and, open, its shelf (ROW_H a row, scrolling past SHELF_MAX).
export function inboxHeight({ cards, cardH, settled, shelf }) {
  const list = cards ? cards * ((cardH ?? CARD_H) + CARD_GAP) - CARD_GAP : EMPTY_H;
  const foot = settled ? FOOT_H + (shelf ? Math.min(SHELF_MAX, settled * ROW_H) + SHELF_PAD : 0) : 0;
  return HEADER_H + list + LIST_PAD + foot;
}

// Switched off, the inbox passes the keyboard on. Spaces' ctrl-j and Ports' ctrl-k both ask for "inbox.focus", so it's
// told apart by the section that last had the keyboard (shared sidebar.keys): down from Spaces, else up to it.
export const pastInbox = (from) => (from === "spaces" ? "ports.down" : "spaces-plus.focus");

// Harness marks off a title ("π > ⁂Fix the build" → "Fix the build"); the same as agent-graph/lib.js cleanTitle.
const clean = (s) =>
  (s ?? "").replace(/^(?:[^\p{L}\p{N}\p{Ps}~/]+|\p{L}{1,2}\s*>\s*|\p{L}{1,2}\s+(?=[\p{S}\p{Co}\u2042]))+/u, "")
    .replace(/[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/gu, "").replace(/\s+/g, " ").trim();

// What the agent is on: a tab someone named (not one Emergence named after its branch or repo: auto, shared
// "tabs.auto", tab id -> that name), else its own title when that says more than its name or a path.
export function taskOf(a, tab, auto) {
  const p = a?.program;
  if (tab?.named && tab.name !== p?.name && tab.name !== auto?.[tab.id]) return tab.name;
  const t = clean(a?.title);
  return t && t !== p?.name && t.toLowerCase() !== p?.key && !/^[~/]/.test(t) && !t.includes("@") ? t : p?.name ?? tab?.name ?? "";
}
