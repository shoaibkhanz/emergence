// What a ticket's details say: where it stands and what comes next, what each check showed, what happened, what you can decide.
import { isOver, isReview, ROUNDS, unproven } from "./lib.js";
import { standingFinds } from "./reviewing.js";
import { backFor, many, nameOfPull, openIn, resultOf } from "./board.js";
import { pullIn } from "./link.js";
import { nameOf } from "./programs.js";

const two = (n) => String(n).padStart(2, "0");
export const clock = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const short = (head) => (head ?? "").slice(0, 7);
const who = (h) => nameOf(h);
const list = (ns) => (ns.length > 1 ? `${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}` : `${ns[0]}`);

/** The first command on x (a ticket or one of its sub-tickets) that waits for you, with the check it's for; or null. */
export const waitsFor = (t, x) => x.want.find((c) => t.waiting.includes(c.cmd)) ?? null;

/** Where a sub-ticket stands: [its state, what has to happen next]. */
export function partGate(t, p) {
  if (waitsFor(t, p)) return ["New command to approve", "It isn't in the plan you approved, so it can't run until you allow it. This waits in To do, and the rest of the ticket carries on."];
  const left = p.after.filter((n) => t.parts[n - 1].stage !== "done"), now = t.parts.find(unproven);
  const next = !t.started ? "It starts when you start the plan." : left.length ? `It starts when ${list(left)} ${left.length > 1 ? "are" : "is"} done.`
    : now?.stage === "approve" ? `It waits for ${now.n}, which didn't pass its checks. Say there whether to go on.`
    : now ? `${p.why ? `${backFor(p)}. It's next` : "It starts"} after ${now.n} is built and its checks have passed, because only one sub-ticket changes files at a time.` : "It starts next.";
  return { todo: ["To do", next], build: ["Build", p.why ? `${backFor(p)}. Once a fix is committed, it goes through Verify and Review again.` : "It goes to Verify once it's committed."],
    verify: ["Verify", "It goes to Review, and the next sub-ticket starts, once every check has passed. If one fails, it goes back to Build and no reviewer starts."],
    review: ["Review", `A problem sends it back to Build. With nothing left to fix, ${p.risk ? "it comes to you, because of its risk" : "it's done"}.`],
    approve: ["Approve", p.stuck ? `It's yours because it still isn't right after ${ROUNDS} rounds.` : p.from === "verify" ? `It's yours because ${p.why}. If you go on without it, a reviewer still reads the sub-ticket.` : p.from ? `It's yours because its reviewer gave no answer. ${p.why}` : `It's yours because of its risk: ${p.risk}.`],
    done: ["Done", p.head ? `It's committed as ${short(p.head)}.` : "It changed no files."] }[p.stage];
}

/** The same for the whole ticket. */
export function ticketGate(t) {
  const h = who(t.h);
  if (t.stopped != null) return ["Stopped", "Nothing more happens on it. Its branch stays."];
  if (t.merged) return ["Merged", t.merged.there ? `${nameOfPull(t)} was merged.` : `It's in as ${short(t.merged.commit)}.`];
  if (t.asking) return ["Questions for you", `${h} waits for your answers${t.asking.n ? `, in sub-ticket ${t.asking.n}` : " before it plans"}.`];
  if (t.hold != null) return ["Plan ready", "Nothing has started. Press any line of the spec or the plan to comment on it, or comment on all of it below. Only the commands listed here are run."];
  const [name, says] = { spec: ["Spec", `${h} writes down what is wanted, and asks you only if something isn't clear.`], plan: ["Plan", `${h} splits the work into sub-tickets. Nothing starts until you press Start.`],
    build: ["Build", t.want.length && t.parts.every((p) => p.stage === "done") ? `${backFor(t)}. ${h} adds a sub-ticket that fixes it, then every check runs again.` : `After the last sub-ticket, the whole ticket is checked, and then it comes to you.`],
    verify: ["Verify", t.approved != null ? `You approved it. Its checks run again, with the latest ${t.start}.` : "Every sub-ticket is done. Now the finished ticket is checked as a whole. If a check fails, it goes back to Build."],
    approve: ["Approve", t.stuck ? `Each sub-ticket passed, but the finished ticket still failed after ${ROUNDS} rounds, so it came to you.` : "Every sub-ticket is done, and the finished ticket was checked as a whole."],
    merge: t.pull ? [nameOfPull(t), "You merge it there. This ticket is done once it sees that."] : ["Approved", "It isn't merged. Nothing goes into the main branch until you press the button."] }[t.stage];
  return [name, says];
}

/** Why its agent can't go on: it stopped, it asks something in its terminal, or its questions are on the ticket's page. */
export const heldGate = (t, agent) => (agent === "lost" ? [`Start ${who(t.h)} again`, "It stopped before this was finished. What it has done is still there."]
  : agent ? [`Answer ${who(t.h)} in its terminal`, "It asks you something there, and goes on once you've answered."] : [`Answer ${who(t.h)}`, "Its questions are on the ticket's page."]);
/** What it needs from you first (board.js forYou), and why, when that's about one sub-ticket or its agent; or null. */
export const yourGate = (t, first) => (first?.agent ? heldGate(t, first.agent) : first?.n != null ? [first.says, partGate(t, t.parts[first.n - 1])[1]]
  : first && t.stage === "merge" && t.pull ? [first.says, "How it is, and what you can do, is at the bottom."] : null);

/** One check's row: { word, tone: "done" | "blocked" | null, says, out }. Only a command Emergence ran can pass one. */
export function checkRow(t, x, c) {
  const got = resultOf(x, c), when = c.got && `at ${clock(c.at)} on ${short(c.on)}`;
  const says = !c.cmd ? "No command can try this." : t.no.includes(c.cmd) ? "You said not to run its command." : t.waiting.includes(c.cmd) ? "Not run. You haven't approved its command yet."
    : !c.got ? "Not tried yet." : !got ? `Before the last change. It was ${c.got === "untried" ? "not tried" : c.got} ${when}.` : got === "untried" ? `Couldn't be tried ${when}. ${c.why ?? ""}`.trim() : `Run here ${when}.`;
  return { word: got === "passed" ? "Passed" : got === "failed" ? "Failed" : "Not checked", tone: got === "passed" ? "done" : got === "failed" ? "blocked" : null, says, out: got === "failed" || (got === "passed" && x === t && c.app) ? c.out : null }; // what the finished thing printed is what you got
}

const LINE = { created: () => "You created it", opened: (t) => `${who(t.h)} started in a worktree of its own`, spec: (t) => `${who(t.h)} wrote the spec`, plan: (t, e) => `${who(t.h)} planned ${many(e.parts.length, "sub-ticket")}`, started: () => "You started the plan", asked: (t, e) => `${who(t.h)} asked you ${many(e.questions.length, "question")}`, answered: () => "You answered",
  added: (t, e) => `${many(e.parts.length, "sub-ticket")} added${e.by > 0 ? `, found by ${e.by}` : ""}`, handin: (t, e) => `${e.head ? `Committed ${short(e.head)}` : "Finished, with no files changed"}`,
  tried: (t, e) => `${e.cmd} ${e.got === "untried" ? "couldn't be tried" : e.got}`, reviewed: (t, e) => `${who(t.rev)} found ${e.problems.length ? many(e.problems.length, "problem") : "nothing to fix"}`,
  unread: (t, e) => `${who(t.rev)} gave no review. ${e.why}`, again: () => "You asked for the review again", allowed: (t, e) => `You allowed ${e.cmd}`, refused: (t, e) => `You said not to run ${e.cmd}`, approved: () => "You approved it", back: (t, e) => `You sent it back: ${e.text}`,
  updated: (t, e) => `You brought in the latest ${t.start}, as ${short(e.head)}`, proposed: (t, e) => (e.there ? `Pull request ${pullIn(e.url)?.n} has ${short(e.head)}` : `You sent ${short(e.head)} to pull request ${pullIn(e.url)?.n}`), merged: (t, e) => (e.there ? "Its pull request was merged" : `You merged it, as ${short(e.commit)}`), stopped: () => "You stopped it" };
const REVIEW_LINE = { aimed: (t, e) => `Looking at ${short(e.head)}${e.by ? `, by ${e.by}` : ""}`, found: (t, e) => `${who(t.h)} read it and found ${e.problems.length ? many(e.problems.length, "thing") : "nothing to fix"}`,
  judged: (t, e) => { const out = e.answers.filter((a) => !a.agree).length; return `${who(t.rev)} tried to prove each one wrong${out ? `, and left ${out} out` : ", and agrees"}`; }, unread: (t, e) => `No answer. ${e.why}`, again: () => "You asked to read it again",
  posting: () => "Sending it", unsent: (t, e) => `It wasn't sent. ${e.why}`, sent: (t, e) => (e.how === "changes" ? `You asked for ${many(e.finds.length, "change")}` : `You ${e.how === "approved" ? "approved it" : "commented"}${e.finds.length ? `, with ${many(e.finds.length, "comment")}` : ""}`), became: (t, e) => `You made ${e.id} to fix it`, closed: () => "You closed it" };
/** Where a ticket that reviews stands, and what comes next. */
export function reviewGate(t) {
  const h = who(t.h), rev = who(t.rev), what = !t.ranges.length ? "this part of the code" : "the change and the code around it";
  if (t.stopped != null) return ["Stopped", `Nothing more happens on it. ${t.sent.length ? "What you sent is still on the pull request." : t.posting ? "What you were sending may be on the pull request." : "Nothing was sent."}`];
  if (t.ended) return ["Done", `${t.ended.says}. What it found is still here.`];
  if (t.posting) return ["Approve", "Sending it. If no answer comes, look at the pull request, and say below whether it's there."];
  if (t.from) return ["Approve", `It's yours because ${who(t.from === "verify" ? t.rev : t.h)} gave no answer. ${t.why}${t.from === "verify" && t.finds.length ? " What was found is below, not tried by a second agent." : ""}`];
  return { review: ["Review", `${h} reads ${t.head ? what : "it"}. It can only read, in a copy, and none of the code is run.`], verify: ["Verify", `${rev} tries to prove each finding wrong before you see it. It goes by reading.`],
    approve: ["Approve", !standingFinds(t).length ? "Nothing to fix was found." : t.pull ? "Nothing has been sent. Choose what to send, and change the words if you like." : "Choose what you want fixed, and change the words if you like."],
    fixes: ["Fixes", `${t.by ?? "Its author"} has ${many(t.sent.length, "change")} to make. Read it again once there are new commits.`] }[t.stage];
}

/** What happened to a ticket, or to its sub-ticket n, the newest first: [[time, words]]. What was refused never happened. */
export function history(t, n = null) {
  return t.events.filter((e) => !t.odd.includes(e) && (n === null || e.n === n)).map((e) => [clock(e.at), `${((isReview(t) && REVIEW_LINE[e.type]) || LINE[e.type])(t, e)}${n === null && Number.isInteger(e.n) ? ` (${e.n})` : ""}`]).toReversed();
}

/** What you can decide on it now: { yes: [words, event], no: [words, event | null (asks what should change)], ask,
 *  back (the event your words go with), backFirst }, or null. */
export function decision(t, p) {
  const x = p ?? t, n = p?.n ?? null, cmd = waitsFor(t, x)?.cmd, open = openIn(x);
  if (isOver(t) || isReview(t)) return null;
  if (!p && t.hold != null) return { yes: ["Start", { type: "started", plan: t.hold }], no: ["Comment on the whole plan", null], back: { type: "back", n, plan: t.hold } };
  if (cmd) return { yes: ["Allow this command", { type: "allowed", cmd }], no: ["Don't run it", { type: "refused", cmd }] };
  if (x.stage === "approve") return { yes: [p && !p.stuck && p.from ? "Go on without it" : open ? `Approve with ${open}` : "Approve", { type: "approved", n, head: x.head }], no: p && !p.stuck && p.from === "review" ? ["Review again", { type: "again", n }] : ["Send back…", null], back: { type: "back", n }, ask: "What should change?", backFirst: Boolean(open?.includes("failed")) };
  return !p && t.stage === "merge" ? { no: ["Send back…", null], back: { type: "back", n }, ask: "What should change?" } : null;
}
