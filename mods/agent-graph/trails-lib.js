// Where everything in Trails goes, for a panel this wide (host-free).
export const AXIS = 34, NARROW = 560; // the hours' row; under NARROW px the time axis runs under each row's words, not beside them
export const GAP = 10; // between agents
export const REPO = 34; // the repo's name over its agents
const EDGE = 14, HEAD = 58, KID = 28, SPENT = 18; // SPENT: an agent's second line, its cost and context
export const isAgent = (d) => Boolean(d.agent && !d.sub && !d.shell && !d.group); // one an agent started in a terminal of its own

/** { narrow, x0, x1: the time axis; name, right: the columns either side of it (narrow: none) }. */
export function columns(W) {
  if (W < NARROW) return { narrow: true, x0: EDGE, x1: Math.max(EDGE + 1, W - EDGE), name: 0, right: 0 };
  const [name, right, gap] = W >= 760 ? [252, 144, 18] : [190, 136, 12];
  return { narrow: false, x0: EDGE + name + gap, x1: W - EDGE - right - gap, name, right };
}

/** Every row's place, top to bottom: { rows: [{ id, y, h, lane, d (null: the agent's own row), depth }], height }. A lane
 *  ({ a, r, rows }) gets its own y, h (of its agent's row) and end; the first of each repo, lead: room for its name above. */
export function placeRows(lanes, { narrow }) {
  const rows = [];
  let y = 0;
  const placed = lanes.map((lane, i) => {
    const lead = lane.r && lane.r !== lanes[i - 1]?.r ? REPO : 0;
    y += lead;
    const at = { ...lane, lead, y, h: narrow ? HEAD + 40 : HEAD };
    rows.push({ id: lane.a.id, y, h: at.h, lane: at, d: null, depth: 0 });
    y += at.h;
    for (const { d, depth } of lane.rows) {
      const h = narrow ? KID + 8 : isAgent(d) ? KID + SPENT : KID;
      rows.push({ id: d.id, y, h, lane: at, d, depth });
      y += h;
    }
    at.end = y;
    y += GAP;
    return at;
  });
  return { rows, lanes: placed, height: Math.max(0, y) };
}

/** An agent's row on screen: it stays at the top while its own rows go by, and the next agent pushes it out. */
export const stickTo = (lane, scroll) => Math.max(lane.y, Math.min(scroll, lane.end - lane.h)) - scroll;

/** The scroll that shows a row, moving as little as it takes: clear of the agent's name above it. */
export function scrollFor({ rows, height }, id, scroll, view) {
  const row = rows.find((r) => r.id === id), most = Math.max(0, height - view), at = Math.max(0, Math.min(most, scroll));
  if (!row) return at;
  const above = row.d ? row.lane.h : row.lane.lead;
  const to = row.y - above < at ? row.y - above : row.y + row.h > at + view ? row.y + row.h - view + GAP : at;
  return Math.max(0, Math.min(most, to));
}

/** The rows you can read in full at this scroll, top to bottom: ids. */
export const rowsIn = ({ rows }, scroll, view) => rows.filter((r) => r.y >= scroll + (r.d ? r.lane.h : 0) && r.y + r.h <= scroll + view).map((r) => r.id);
