// What the board shows of the tickets (lib.js): its columns, what each card and each ticket's line says, and what needs you.
import { failures, ROUNDS } from "./lib.js";

export const SEVEN = [["spec", "Spec"], ["plan", "Plan"], ["build", "Build"], ["verify", "Verify"], ["review", "Review"], ["approve", "Approve"], ["merge", "Merge"]];
const NAME = Object.fromEntries(SEVEN);
// The columns sub-tickets stand in. Verify and Review share one, and a card says which it's in.
export const COLUMNS = [["todo", "To do"], ["build", "Build"], ["check", "Verify and review"], ["approve", "Approve"], ["done", "Done"]];
const KEEP = { todo: 2, build: 3, check: 3, approve: 3, done: 1 }; // how many a ticket shows in each before folding the rest
const columnOf = (stage) => (stage === "verify" || stage === "review" ? "check" : stage);

export const ago = (at, now) => { const m = Math.floor((now - at) / 60000); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
export const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const list = (ns) => (ns.length > 1 ? `${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}` : `${ns[0]}`);
const roundOf = (x) => (x.round > 1 ? `, round ${x.round}` : "");
// Why something is in Build again: its round, what went wrong, and where that was found.
export const backFor = (x) => (x.from ? `Round ${x.round}. ${x.why} in ${NAME[x.from]}` : x.why);

/** A check's result on the commit it's about: "passed" | "failed" | "untried" (tried, and couldn't be) | null (not yet). */
export const resultOf = (x, c) => (c.got && c.on === x.head ? c.got : null);
/** What stands open in a finished check list, in words, or null when all passed. */
export function openIn(x) {
  const bad = failures(x), rest = x.want.filter((c) => !["passed", "failed"].includes(resultOf(x, c))).length;
  return [bad && `${many(bad, "check")} failed`, rest && `${many(rest, "check")} not tried`].filter(Boolean).join(", ") || null;
}
const verifying = (x) => `Verify, ${Math.min(x.want.filter((c) => resultOf(x, c)).length + 1, x.want.length)} of ${x.want.length}`;
const asks = (t, p) => p.stage === "todo" && p.want.some((c) => t.waiting.includes(c.cmd));

// Who a sub-ticket in To do is behind: those it comes after, else the one being built.
function behind(t, p) {
  const left = p.after.filter((n) => t.parts[n - 1].stage !== "done"), now = t.parts.find((q) => q.stage === "build");
  return left.length ? `After ${list(left)}` : now ? `After ${now.n}` : "Next";
}

/** A card's second line: { says, red, when, added, deleted, ok (every check passed) }. */
export function cardSays(t, p, now) {
  const when = ago(p.since, now), size = p.diff ? { added: p.diff[0], deleted: p.diff[1] } : {};
  if (asks(t, p)) return { says: "New command to approve", red: true, when };
  if (p.stage === "todo") return { says: p.why ? backFor(p) : !t.started ? "In the plan" : p.by > 0 && !p.after.length ? `Found by ${p.by}` : behind(t, p) };
  if (p.stage === "build") return { says: p.why ? backFor(p) : "", when };
  if (p.stage === "verify") return { says: `${verifying(p)}${roundOf(p)}`, when };
  if (p.stage === "review") return { says: `Review, reading the change${roundOf(p)}`, when };
  const open = openIn(p);
  if (p.stage === "approve") return { says: p.stuck ? `Still not right after ${ROUNDS} rounds` : p.risk ? `Yours: ${p.risk}` : open ?? "", ...(p.stuck || p.risk || open ? {} : size), red: true, when };
  return { says: open ?? (p.diff ? "" : p.want.length ? "Checked" : "Changed nothing"), ...(open ? {} : size), ok: !open && p.want.length > 0, when };
}

/** What a ticket's line says in red: what it waits for you with, each with since when. */
export function redOf(t, now) {
  if (t.stopped != null) return [];
  const mine = t.parts.filter((p) => p.stage === "approve"), asking = t.parts.filter((p) => asks(t, p));
  const whole = t.stage === "approve" ? [t] : [], bad = [...whole, ...mine].filter(failures), rest = [...[...whole, ...mine].filter((x) => !failures(x)), ...asking];
  const since = (xs) => ago(Math.min(...xs.map((x) => x.since)), now);
  return [t.hold != null && `Plan ready ${ago(t.hold, now)}`, bad.length && `${many(bad.reduce((n, x) => n + failures(x), 0), "check")} failed ${since(bad)}`,
    rest.length && `Needs you ${since(rest)}`].filter(Boolean);
}
/** How many things on a ticket stand still until you do something. */
export const yours = (t) => (t.unreadable || t.merged || t.stopped != null ? 0
  : Number(t.hold != null || t.stage === "approve") + t.parts.filter((p) => p.stage === "approve" || asks(t, p)).length);

/** Where a ticket is in the seven stages: { i, name }; i past the last once it's merged. */
export const track = (t) => (t.merged ? { i: SEVEN.length, name: "Merged" } : { i: SEVEN.findIndex(([s]) => s === t.stage), name: t.stage === "verify" ? verifying(t) : `${NAME[t.stage]}${t.stage === "build" ? roundOf(t) : ""}` });

// Folded to its one line: as you left it, else once there's nothing on the board left to follow.
export const folded = (t, folds) => Boolean(t.unreadable) || (folds[t.id] ?? (t.stage === "approve" || t.stage === "merge" || t.stopped != null));
export const isOpen = (t) => !t.merged && t.stopped == null; // Active; All has the rest too

/** One ticket's cards in one column: { show, rest (how many more), open (they're shown) }. What needs you comes first. */
export function cell(t, column, more) {
  const all = t.parts.filter((p) => columnOf(p.stage) === column).sort((a, b) => (column === "done" ? b.since - a.since || b.n - a.n : asks(t, b) - asks(t, a) || a.n - b.n));
  const keep = KEEP[column], rest = all.length > keep + 1 ? all.length - keep : 0, open = more[`${t.id}-${column}`] === true; // one more takes the line that would say so
  return { show: rest && !open ? all.slice(0, keep) : all, rest, open };
}
export const columns = (tickets) => COLUMNS.map(([id, label]) => ({ id, label, n: tickets.flatMap((t) => t.parts ?? []).filter((p) => columnOf(p.stage) === id).length }));

/** What the arrows walk, in drawn order: a ticket ("T1"), then its cards ("T1.2") column by column. */
export const stops = (tickets, folds, more) => tickets.flatMap((t) => [t.id, ...(folded(t, folds) ? [] : COLUMNS.flatMap(([c]) => cell(t, c, more).show.map((p) => `${t.id}.${p.n}`)))]);

/** Where the whole ticket is, in words on its line; null where what it needs from you, in red, says it already. */
export function stageSays(t, now) {
  if (t.stopped != null) return "Stopped";
  if (t.hold != null || (t.stage === "approve" && redOf(t, now).length)) return null;
  return t.stage === "build" ? `Build, ${t.parts.filter((p) => p.stage === "done").length} of ${t.parts.length} done` : track(t).name;
}
