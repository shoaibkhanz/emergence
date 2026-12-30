// What the board shows of the tickets (lib.js): its columns, what each card and each ticket's line says, and what needs you.
import { failures, ROUNDS, unproven } from "./lib.js";

export const SEVEN = [["spec", "Spec"], ["plan", "Plan"], ["build", "Build"], ["verify", "Verify"], ["review", "Review"], ["approve", "Approve"], ["merge", "Merge"]];
export const NAME = Object.fromEntries(SEVEN);
// The columns tickets move through. One in Spec or Plan hasn't changed anything yet; one you approved waits for its merge.
export const COLUMNS = [["todo", "To do"], ["build", "Build"], ["verify", "Verify"], ["approve", "Approve"], ["done", "Done"]];
const COLUMN = { spec: "todo", plan: "todo", merge: "approve" };
const columnOf = (t) => (t.merged || t.stopped != null ? "done" : COLUMN[t.stage] ?? t.stage);
const DAY = 86_400_000, KIDS = 4; // how long a merged ticket stays with the active ones; the sub-agents a card shows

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

// Who a step in To do is behind: those it comes after, else the one being built.
function behind(t, p) {
  const left = p.after.filter((n) => t.parts[n - 1].stage !== "done"), now = t.parts.find(unproven);
  return left.length ? `After ${list(left)}` : now ? `After ${now.n}` : "Next";
}

/** What a step says beside its name: { says, red, when, added, deleted, ok (every check passed) }. */
export function stepSays(t, p, now) {
  const when = ago(p.since, now), size = p.diff ? { added: p.diff[0], deleted: p.diff[1] } : {};
  if (asks(t, p)) return { says: "New command to approve", red: true, when };
  if (p.stage === "todo") return { says: p.why ? backFor(p) : !t.started ? "In the plan" : p.by > 0 && !p.after.length ? `Found by ${p.by}` : behind(t, p) };
  if (p.stage === "build") return { says: p.why ? backFor(p) : "", when };
  if (p.stage === "verify") return { says: `${verifying(p)}${roundOf(p)}`, when };
  if (p.stage === "review") return { says: `Review, reading the change${roundOf(p)}`, when };
  const open = openIn(p);
  if (p.stage === "approve") return { says: p.stuck ? `Still not right after ${ROUNDS} rounds` : p.from === "review" ? "No review yet" : p.risk && !p.from ? `Yours: ${p.risk}` : open ?? "", ...(p.stuck || p.risk || open ? {} : size), red: true, when };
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

// Down to its name and how far it is: as you left it, else once nothing is being done on it.
export const folded = (t, folds) => folds[t.id] ?? (Boolean(t.merged) || t.stage === "approve" || t.stage === "merge" || t.stopped != null);
/** Active: still going, or merged today. All has the rest too. */
export const isOpen = (t, now) => t.stopped == null && (!t.merged || now - t.merged.at < DAY);

/** The tickets of each column, the ones that need you first, then as they came. */
export const columns = (tickets) => COLUMNS.map(([id, label]) => ({ id, label, tickets: tickets.filter((t) => !t.unreadable && columnOf(t) === id).toSorted((a, b) => Number(yours(b) > 0) - Number(yours(a) > 0)) }));
/** What the arrows walk, in drawn order: the tickets ("T1"), and under the one whose page is open its steps ("T1.2"). */
export const stops = (tickets, open) => columns(tickets).flatMap((c) => c.tickets.flatMap((t) => [t.id, ...(t.id === open ? t.parts.map((p) => `${t.id}.${p.n}`) : [])]));

/** How far a ticket is, in words on its card; null where there's nothing to count yet or the red says it. */
export function cardSays(t) {
  if (t.stopped != null) return "Stopped";
  if (t.merged) return "Merged";
  if (t.stage === "merge") return "Approved, not merged";
  if (t.stage === "verify") return verifying(t);
  return t.stage === "build" ? `${t.parts.filter((p) => p.stage === "done").length} of ${t.parts.length} done` : null;
}
/** The step being worked on: { n, name, says (null: it's being built) }, or null. */
export function stepNow(t) {
  const p = ["build", "review", "verify"].map((s) => t.parts.find((x) => x.stage === s)).find(Boolean);
  return p && t.stopped == null ? { n: p.n, name: p.name, stage: p.stage, says: p.stage === "build" ? (p.why ? backFor(p) : null) : `${p.stage === "review" ? "Review" : verifying(p)}${roundOf(p)}` } : null;
}

/** Its agent's sub-agents on the card: { show, rest (how many more), open }. The running ones come first, the longest at the top. */
export function kidsOn(kids, open) {
  const at = (k) => k.finishedAt ?? k.updatedAt ?? 0;
  const all = kids.toSorted((a, b) => Number(b.running) - Number(a.running) || (a.running ? (a.startedAt ?? 0) - (b.startedAt ?? 0) : at(b) - at(a)));
  const rest = all.length > KIDS + 1 ? all.length - KIDS : 0; // one more takes the line that would say so
  return { show: rest && !open ? all.slice(0, KIDS) : all, rest, open: Boolean(open) };
}
