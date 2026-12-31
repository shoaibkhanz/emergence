// What the board shows of the tickets (lib.js): its columns, what each card and each ticket's line says, and what needs you.
import { failures, isOver, isReview, ROUNDS, unproven } from "./lib.js";
import { pullIn } from "./link.js";
import { nameOf } from "./programs.js";
import { standingFinds, TAGS } from "./reviewing.js";

export const SEVEN = [["spec", "Spec"], ["plan", "Plan"], ["build", "Build"], ["verify", "Verify"], ["review", "Review"], ["approve", "Approve"], ["merge", "Merge"]];
// One that reviews goes the other way round, and ends with your verdict. A pull request's author may have fixes to make.
const REVIEWING = [["review", "Review"], ["verify", "Verify"], ["approve", "Approve"]], FIXES = ["fixes", "Fixes"];
export const stagesOf = (t) => (!isReview(t) ? SEVEN : t.pull ? [...REVIEWING, FIXES] : REVIEWING);
const NAME = Object.fromEntries([...SEVEN, FIXES]);
// The columns tickets move through. One in Spec or Plan hasn't changed anything yet; one you approved waits for its merge.
export const COLUMNS = [["todo", "To do"], ["build", "Build"], ["verify", "Verify"], ["approve", "Approve"], ["done", "Done"]];
const COLUMN = { spec: "todo", plan: "todo", merge: "approve", review: "verify", fixes: "approve" };
const columnOf = (t) => (isOver(t) ? "done" : COLUMN[t.stage] ?? t.stage);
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
const verifying = (x) => `Checking, ${Math.min(x.want.filter((c) => resultOf(x, c)).length + 1, x.want.length)} of ${x.want.length}`;
const reading = (t) => `${nameOf(t.rev)} is reading the change`;
const asks = (t, p) => p.stage === "todo" && p.want.some((c) => t.waiting.includes(c.cmd));

/** Whether it's moving: "now" (being worked on), "you" (it waits for you), "done", "next" (still to come), or, for a ticket,
 *  "wait" (for somebody else, or for its agent to start). held: its agent can't go on without you. mine: forYou's. */
export function partTone(t, p, held = false) {
  if (p.stage === "done") return "done";
  if (isOver(t)) return "next"; // stopped before it was done
  if (p.stage === "approve" || asks(t, p) || (p.stage === "build" && (held || t.asking))) return "you";
  return p.stage === "todo" ? "next" : "now";
}
export function ticketTone(t, mine = []) {
  if (isOver(t)) return "done";
  if (t.hold != null || t.asking || t.stage === "approve") return "you";
  if (t.stage === "merge" || t.stage === "fixes") return mine.length ? "you" : "wait";
  const held = mine.some((m) => m.agent);
  const parts = t.parts.map((p) => partTone(t, p, held));
  if (parts.includes("now")) return "now";
  if (held || parts.includes("you")) return "you";
  return !t.started && !t.place && !isReview(t) ? "wait" : "now";
}

// Who a sub-ticket in To do is behind: those it comes after, else the one being built.
function behind(t, p) {
  const left = p.after.filter((n) => t.parts[n - 1].stage !== "done"), now = t.parts.find(unproven);
  return left.length ? `After ${list(left)}` : now ? `After ${now.n}` : "Next";
}

/** What a sub-ticket says beside its name: { says, when, added, deleted, ok (every check passed) }. */
export function stepSays(t, p, now) {
  const when = ago(p.since, now), size = p.diff ? { added: p.diff[0], deleted: p.diff[1] } : {};
  if (asks(t, p)) return { says: "New command to approve", when };
  if (p.stage === "todo") return { says: p.why ? backFor(p) : !t.started ? "In the plan" : p.by > 0 && !p.after.length ? `Found by ${p.by}` : behind(t, p) };
  if (p.stage === "build") return { says: p.why ? backFor(p) : "Building", when };
  if (p.stage === "verify") return { says: `${verifying(p)}${roundOf(p)}`, when };
  if (p.stage === "review") return { says: `${reading(t)}${roundOf(p)}`, when };
  const open = openIn(p);
  if (p.stage === "approve") return { says: p.stuck ? `Still not right after ${ROUNDS} rounds` : p.from === "review" ? "No review yet" : p.risk && !p.from ? `Approve: ${p.risk}` : open ?? "Approve", ...(p.stuck || p.risk || open ? {} : size), when };
  return { says: open ?? (p.notes?.length ? `${many(p.notes.length, "note")} from its review` : p.want.length ? `${many(p.want.length, "check")} passed` : p.diff ? "" : "Changed nothing"), ...(open ? {} : size), ok: !open && p.want.length > 0, when };
}

const reviewNext = (t) => (t.posting ? "See whether it was sent" : t.from === "review" ? "Ask for the review again" : !standingFinds(t).length ? (t.pull ? "Send your verdict" : "Close the review") : t.pull ? "Choose what to send" : "Choose what to fix");
const decide = (x, name, unsure) => `${x.stuck || unsure || failures(x) ? "Decide on" : "Approve"} ${name}`;
// What only you can do to an approved ticket so that it goes in; null while its pull request is open and well.
function toGoIn(t, server, there) {
  if (failures(t)) return "Decide on the ticket";
  if (!t.pull) return server ? "Open its pull request" : "Merge it";
  const conflict = `Fix its pull request: it conflicts with ${t.start}`; // the same order as pull.js's toPull, which has the buttons
  if (there?.clash) return conflict;
  if (there && there.state !== "OPEN") return there.in ? null : "Open another pull request";
  if (t.pushed !== t.head) return "Send its new commits";
  return there?.conflicts ? conflict : there?.checks === "failed" ? "Fix its pull request: its checks failed" : null;
}
/** What only you can do on it, the first to do first: [{ says, at (since when it waits, null when that isn't known), n (its sub-ticket, or null), agent }]. agent: its
 *  agent stopped ("lost"), or asks something in its terminal ("asks"). server: it goes in by a pull request. there: how that is (pull.js pullSaid). */
export function forYou(t, { agent = null, server = false, there = null } = {}) {
  if (t.unreadable || isOver(t)) return [];
  const h = nameOf(t.h, "its agent"), item = (says, at, n = null) => ({ says, at, n, agent: null });
  const next = t.stage === "merge" && toGoIn(t, server, there), whole = t.hold != null ? item("Start the plan", t.hold) : t.asking ? item(`Answer ${h}`, t.asking.at) : t.stage === "approve" ? item(isReview(t) ? reviewNext(t) : decide(t, "the ticket"), t.since)
    : next ? item(next, t.since) : null;
  return [whole, agent && { ...item(agent === "lost" ? `Start ${h} again` : `Answer ${h} in its terminal`, null), agent },
    ...t.parts.filter((p) => p.stage === "approve").map((p) => item(decide(p, `sub-ticket ${p.n}`, p.from), p.since, p.n)),
    ...t.parts.filter((p) => asks(t, p)).map((p) => item(`Allow a command in sub-ticket ${p.n}`, p.since, p.n))].filter(Boolean);
}

/** Where a ticket is in its stages: { i, name }; i past the last once it's merged or finished. */
export const track = (t) => (t.merged || t.ended ? { i: stagesOf(t).length, name: t.merged ? "Merged" : "Done" } : { i: stagesOf(t).findIndex(([s]) => s === t.stage), name: t.stage === "verify" && !isReview(t) ? verifying(t) : `${NAME[t.stage]}${t.stage === "build" ? roundOf(t) : ""}` });

// Down to its name and how far it is: as you left it, else once nothing is being done on it.
export const folded = (t, folds) => folds[t.id] ?? (isOver(t) || t.stage === "approve" || t.stage === "merge");
/** Active: still going, or finished today. All has the rest too. */
export const isOpen = (t, now) => t.stopped == null && (!isOver(t) || now - (t.merged ?? t.ended).at < DAY);

/** The tickets of each column, the ones that need you first, then as they came. */
export const columns = (tickets, waits = (t) => forYou(t).length) => COLUMNS.map(([id, label]) => ({ id, label, tickets: tickets.filter((t) => !t.unreadable && columnOf(t) === id).toSorted((a, b) => Number(waits(b) > 0) - Number(waits(a) > 0)) }));
/** What the arrows walk, in drawn order: the tickets ("T1"), and under the one whose page is open its sub-tickets ("T1.2"). */
export const stops = (tickets, open, waits) => columns(tickets, waits).flatMap((c) => c.tickets.flatMap((t) => [t.id, ...(t.id === open ? t.parts.map((p) => `${t.id}.${p.n}`) : [])]));

/** "Pull request 43": what its server knows it as. */
export const nameOfPull = (t) => `Pull request ${pullIn(t.pull)?.n ?? ""}`.trim();

/** "2 major, 1 minor": what stands of what a review found. */
export const tally = (finds) => TAGS.map((tag) => [finds.filter((f) => f.tag === tag).length, tag.toLowerCase()]).filter(([n]) => n).map(([n, tag]) => `${n} ${tag}`).join(", ");
const reviewSays = (t) => t.ended?.says ?? { review: `Reading ${t.ranges.length ? "the change" : "the code"}${roundOf(t)}`, verify: `Checking ${many(t.finds.length, "finding")}`, approve: t.from ? "No answer yet" : tally(standingFinds(t)) || "Nothing to fix", fixes: `Waiting for ${t.by ?? "its author"}` }[t.stage];

/** Its stage, when the column it's in doesn't say it already. */
export const stageAside = (t) => (!isOver(t) && COLUMN[t.stage] && t.stage !== "merge" ? NAME[t.stage] : null);
/** How far a ticket is, in words on its card; null where there's nothing to count yet or the red says it. */
export function cardSays(t, there = null) {
  if (t.stopped != null) return "Stopped";
  if (t.merged) return "Merged";
  if (isReview(t)) return reviewSays(t);
  if (t.asking) return null;
  if (t.stage === "approve") return openIn(t) ?? `${many(t.parts.length, "sub-ticket")} done`;
  if (t.stage === "merge") return t.pull ? `${nameOfPull(t)} ${there && there.state !== "OPEN" ? `was ${there.state.toLowerCase()}` : "is open"}` : "Approved, not merged";
  if (t.stage === "verify") return verifying(t);
  return t.stage === "build" ? `${t.parts.filter((p) => p.stage === "done").length} of ${t.parts.length} done` : null;
}
/** The sub-ticket being worked on: { n, name, says (null: it's being built) }, or null. */
export function stepNow(t) {
  const p = ["build", "review", "verify"].map((s) => t.parts.find((x) => x.stage === s)).find(Boolean);
  return p && t.stopped == null ? { n: p.n, name: p.name, says: p.stage === "build" ? (p.why ? backFor(p) : null) : `${p.stage === "review" ? reading(t) : verifying(p)}${roundOf(p)}` } : null;
}

const LANES = [["todo", "To do"], ["now", "In progress"], ["done", "Done"]];
const laneOf = (p) => (p.stage === "todo" || p.stage === "done" ? p.stage : "now");
// The sub-ticket a sub-agent was started for. No agent says, but one sub-ticket is built at a time: it's the next one handed in, or the one being built.
function stepFor(t, k) {
  const from = t.events.find((e) => e.type === "started")?.at;
  if (from == null || !(k.startedAt >= from)) return null;
  const next = t.events.find((e) => e.type === "handin" && e.at >= k.startedAt);
  return next ? next.n : t.parts.find((p) => p.stage === "build")?.n ?? null;
}
/** Its sub-tickets, as the cards of its page: [{ id, label, steps }], what waits for you first. */
export const lanes = (t) => LANES.map(([id, label]) => ({ id, label, steps: (t.started ? t.parts : []).filter((p) => laneOf(p) === id).toSorted((a, b) => Number(partTone(t, b) === "you") - Number(partTone(t, a) === "you")) }));
/** The sub-agents started for sub-ticket n, or (null) for the ticket itself, as those before there's a plan. */
export const kidsFor = (t, kids, n) => kids.filter((k) => stepFor(t, k) === n);

/** Of some sub-agents, those a card has room for: { show, rest (how many more) }. The running ones come first, the longest at the top. */
export function kidsOn(kids, open) {
  const at = (k) => k.finishedAt ?? k.updatedAt ?? 0;
  const all = kids.toSorted((a, b) => Number(b.running) - Number(a.running) || (a.running ? (a.startedAt ?? 0) - (b.startedAt ?? 0) : at(b) - at(a)));
  const rest = all.length > KIDS + 1 ? all.length - KIDS : 0; // one more takes the line that would say so
  return { show: rest && !open ? all.slice(0, KIDS) : all, rest };
}
