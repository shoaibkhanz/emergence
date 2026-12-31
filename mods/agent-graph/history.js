// What's known of an agent's time, for Trails. Herdr says only an agent's state now and since when, so the panel notes
// each change as it sees it (record; shared "agent-graph.trail"). Before that, and for what changed while nothing was
// watching, there's only what its transcript shows: the stretches it wrote in (subagents.py `active`). A wait is drawn
// only when it was seen; a time nothing is known of stays empty.
const MIN = 60_000;
export const KEEP = 12.5 * 60 * MIN; // the longest view, and a little
const CHANGES = 80, AGENTS = 40; // kept per agent; agents kept
const LATE = 3000; // a change seen this long after it happened: others may have come and gone before it
const UNKNOWN = "?";

/** The noted changes with what `items` ({ id, agent, status, since }) say now: { id: [[state, at], …] }, oldest first; the
 *  same object when nothing changed. fresh: the first look since this copy started, so nothing was watching before it. A finished agent you've looked at is idle: one state here. */
export function record(prev, items, now, fresh = false) {
  const live = items.filter((i) => i.agent && i.status).slice(0, AGENTS);
  let next = prev;
  for (const { id, status, since } of live) {
    const list = prev[id] ?? [], last = list.at(-1), state = status === "done" ? "idle" : status;
    const missed = fresh && since == null, at = Math.min(now, Math.max(since ?? (last?.[0] === state && !missed ? last[1] : now), last?.[1] ?? 0));
    if (last?.[0] === state && at - last[1] < LATE) continue;
    const seen = !last || (now - at < LATE && !missed) ? list : [...list.slice(0, -1), [UNKNOWN, last[1]]]; // seen late: how long the last state held isn't known
    const kept = [...seen, [state, at]].filter((_, k, all) => k === all.length - 1 || all[k + 1][1] > now - KEEP);
    next = { ...next, [id]: kept.slice(-CHANGES) };
  }
  const ids = new Set(live.map((i) => i.id));
  return Object.keys(next).every((id) => ids.has(id)) ? next : Object.fromEntries(Object.entries(next).filter(([id]) => ids.has(id)));
}

/** Its time as stretches [from, to, "work" | "wait"], oldest first: the noted changes, and where they say nothing, `active`. */
export function stretches(changes = [], active = [], now) {
  const out = [];
  const add = (from, to, what) => {
    const last = out.at(-1);
    if (last && last[2] === what && from - last[1] <= MIN) last[1] = Math.max(last[1], to); // active is to the minute
    else if (to > from || what === "wait") out.push([from, to, what]);
  };
  const written = (from, to) => { for (const [a, b] of active) if (b >= from && a < to) add(Math.max(a, from), Math.min(b + MIN, to), "work"); };
  written(-Infinity, changes[0]?.[1] ?? now);
  changes.forEach(([state, from], k) => {
    const to = changes[k + 1]?.[1] ?? now;
    if (state === UNKNOWN) written(from, to);
    else if (state === "working") add(from, to, "work");
    else if (state === "blocked") add(from, to, "wait");
  });
  return out;
}

export const RANGES = [[1, "1 hour"], [3, "3 hours"], [12, "12 hours"]];
const EVERY = { 1: 10, 3: 30, 12: 120 }, LABEL = 52; // minutes between hours named; px a label needs
/** The times named along the top: [at, share of the width], never closer than a label is wide, none under "now". */
export function ticks(hours, now, width) {
  const span = hours * 60 * MIN, zone = new Date(now).getTimezoneOffset() * MIN, out = [];
  let every = EVERY[hours] * MIN;
  while ((every / span) * width < LABEL) every *= 2;
  for (let at = Math.ceil((now - span - zone) / every) * every + zone; at < now; at += every) {
    const x = (at - now + span) / span;
    if (x * width >= LABEL / 2 && (1 - x) * width >= LABEL) out.push([at, x]);
  }
  return out;
}

/** Many jobs in one row: each { from, to } takes the first of `lanes` thin lines that's free. -> [[job, line], …] */
export function pack(jobs, lanes = 4) {
  const ends = [];
  return [...jobs].sort((a, b) => a.from - b.from).map((job, i) => {
    let line = ends.findIndex((e) => e <= job.from);
    if (line < 0) line = ends.length < lanes ? ends.length : i % lanes;
    ends[line] = job.to;
    return [job, line];
  });
}
