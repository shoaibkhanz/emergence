// What a ticket is, worked out from what happened to it. Its file (store.js) keeps only events; no stage is ever saved or
// set, by a person or an agent. replay(events) gives the ticket; refuses(ticket, event) says why something can't happen.
//
// A ticket goes through Spec, Plan, Build, Verify, Review, Approve and Merge. Its sub-tickets go Build, Verify, Review (and
// Approve, when it's risky) on their own while the ticket is in Build.

import * as reviewing from "./reviewing.js";

export const ROUNDS = 3; // a sub-ticket that is still wrong after this many comes to the person
const GOT = ["passed", "failed", "untried"];
const maybe = (s) => s == null || text(s);
const text = (s) => typeof s === "string" && s.trim() !== "";
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// A check is settled once it was tried on the commit it's about. One with no command, or whose command you refused, can't
// be tried: it stays "not checked" and holds nothing up.
export const isReview = (t) => t.kind === "review";
/** Nothing more happens on it. */
export const isOver = (t) => Boolean(t.merged || t.ended) || t.stopped != null;
const settled = (t, x) => (c) => !c.cmd || t.no.includes(c.cmd) || Boolean(c.got && c.on === x.head);
export const failures = (x) => x.want.filter((c) => c.got === "failed" && c.on === x.head).length;
const isNew = (t, cmd) => Boolean(cmd) && !t.okd.includes(cmd) && !t.no.includes(cmd);
const newIn = (t, x) => x.want.map((c) => c.cmd).filter((cmd) => isNew(t, cmd));
const done = (t, n) => t.parts.find((p) => p.n === n)?.stage === "done";
const allDone = (t) => t.parts.length > 0 && t.parts.every((p) => p.stage === "done");

function stageOf(t) {
  if (t.approved != null) return t.want.every(settled(t, t)) ? "merge" : "verify"; // checked again, with the latest of the branch it goes into
  if (t.stuck) return "approve";
  if (!t.started) return t.specAt == null ? "spec" : "plan";
  if (!allDone(t) || !t.want.every(settled(t, t))) return allDone(t) ? "verify" : "build";
  return failures(t) ? "build" : "approve"; // failed as a whole: it needs a sub-ticket that fixes it
}

/** What an agent should read next: { n (a sub-ticket, or null: the ticket's own change), on, as: "read" | "doubt" (what another one found) }, or null. */
export function toRead(t) {
  if (isReview(t)) return t.head && ["review", "verify"].includes(t.stage) ? { n: null, on: t.head, as: t.stage === "review" ? "read" : "doubt" } : null;
  const p = t.parts.find((p) => p.stage === "review");
  return p ? { n: p.n, on: p.head, as: "read" } : null;
}

/** The next check to run, of those whose command you approved: { n (null: the whole ticket), cmd, on }, or null. */
export function toTry(t) {
  const x = t.parts.find((p) => p.stage === "verify") ?? (t.stage === "verify" ? t : null);
  const c = x?.want.find((c) => !settled(t, x)(c) && t.okd.includes(c.cmd));
  return c ? { n: x.n ?? null, cmd: c.cmd, on: x.head } : null;
}

const NAME_MAX = 120, READ_MAX = 300; // characters: a name's, and a linked ticket's title's
// A name is drawn on the board, so one line of it, with nothing hidden.
/** For a title, or a line typed into a terminal: one line, with nothing in it that's a key there. */
export const oneLine = (s) => s.replace(/[\p{Cc}\s]+/gu, " ").trim();
const badName = (name, most = NAME_MAX) => name.length > most || HIDDEN.test(name);
const NAME = `has to be one line, ${NAME_MAX} characters at most, with no hidden characters.`;

// Why these sub-tickets can't be added after the `had` there are, or null.
function badParts(parts, had) {
  if (!Array.isArray(parts) || !parts.length) return "There are no sub-tickets.";
  for (const [i, p] of parts.entries()) {
    const n = had + i + 1;
    if (!text(p?.name) || !text(p.asked)) return `Sub-ticket ${n} needs a name and what to do.`;
    if (badName(p.name)) return `Sub-ticket ${n}: its name ${NAME}`;
    if (!maybe(p.risk)) return `Sub-ticket ${n}: its risk has to be in words.`;
    if (badWant(p.want ?? [])) return `Sub-ticket ${n}: ${badWant(p.want)}`;
    if (!Array.isArray(p.after ?? []) || !(p.after ?? []).every((a) => Number.isInteger(a) && a >= 1 && a < n)) return `Sub-ticket ${n} can only wait for one before it.`;
  }
  return null;
}
// You approve a command by reading it, so one that could read differently from what it runs is refused: a second line, a
// character that draws nothing or turns the text round, or a space that isn't one.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/u;
const badWant = (want) => (!Array.isArray(want) || !want.every((c) => text(c?.what) && (c.cmd == null || text(c.cmd))) ? "Each check needs words for what it shows, and its exact command if it has one."
  : want.some((c) => c.cmd && HIDDEN.test(c.cmd)) ? "A check's command has to be one line, with no hidden characters." : null);

const count = (n) => Number.isInteger(n) && n >= 0;
// What an agent says it handed in: its words, how much changed ([added, deleted, files]) and where.
const badHandin = (e) => (maybe(e.out) && maybe(e.risk) && (e.diff == null || (Array.isArray(e.diff) && e.diff.length === 3 && e.diff.every(count))) && (e.paths == null || (Array.isArray(e.paths) && e.paths.every(text))) && !badUsed(e.skills) ? null : "That hand-in can't be read.");
// What was picked for each part's agent: { build: { model, effort }, review: { … } }. It becomes words of a command.
const PARTS = { build: "h", review: "rev" }, PICK = /^[\w~][\w.:/@~+-]{0,199}$/;
// The skills you named, each with its folder on this Mac; and what an agent says it did with one.
const badSkills = (skills) => skills != null && (!Array.isArray(skills) || !skills.every((s) => text(s?.name) && !badName(s.name) && text(s.path) && s.path.startsWith("/") && !HIDDEN.test(s.path)));
const badUsed = (used) => used != null && (!Array.isArray(used) || !used.every((s) => text(s?.name) && maybe(s.used)));
const badHow = (how) => Object.entries(how ?? {}).some(([part, picked]) => !Object.hasOwn(PARTS, part) || ![picked?.model ?? "x", picked?.effort ?? "x"].every((s) => typeof s === "string" && PICK.test(s)));
/** Who does a part of the ticket ("build" | "review"): { h, model, effort }, null for the agent's own default. */
export const agentFor = (t, part) => ({ h: t[PARTS[part]], model: t.how[part]?.model ?? null, effort: t.how[part]?.effort ?? null });
const samePlan = (t, e) => (e.plan === t.hold ? null : "The plan has changed since you read it.");

const RULES = {
  created: (t, e) => (t ? "This ticket exists already." : ["id", "title", "repo", "asked", "h", "rev"].every((k) => text(e[k])) && maybe(e.from) && maybe(e.branch) && maybe(e.pull) && [undefined, "review"].includes(e.kind) && !badHow(e.how) && !badSkills(e.skills) ? null : "This isn't a whole ticket."),
  // Emergence made its worktree and started an agent there; again, when that one stopped.
  opened: (t, e) => (!["path", "branch", "base"].every((k) => text(e[k])) || !e.path.startsWith("/") ? "That isn't a worktree." : t.place && ["path", "branch", "base"].some((k) => t.place[k] !== e[k]) ? "It has a worktree already." : null),
  spec: (t, e) => (t.started || t.hold != null ? "The spec was handed in already." : !text(e.what) || !maybe(e.title) ? "The spec has to say what is wanted." : e.title != null && badName(e.title) ? `The title ${NAME}` : e.read != null && (!text(e.read) || badName(e.read, READ_MAX)) ? "`read` has to be the linked ticket's title, on one line." : badUsed(e.skills) ? "`skills` has to be a list, each with its `name` and what you `used` it for." : Array.isArray(e.out ?? []) && (e.out ?? []).every(text) ? null : "What is left out has to be a list."),
  plan: (t, e) => (t.stage !== "plan" || t.hold != null ? "A plan is handed in once, after the spec." : badParts(e.parts, 0) ?? badWant(e.want)
    ?? (e.want.some((c) => c.app && c.cmd) ? null : "One of the ticket's checks has to use the real app.")),
  // Its agent has questions for you, before the plan or in a sub-ticket: newer ones take the place of those you haven't answered.
  // And your answers, one for each.
  asked: (t, e) => (t.started ? !t.parts.some((p) => p.stage === "build") && "You can ask while a sub-ticket is being built." : t.hold != null ? "The plan is with the person now." : null)
    || (Array.isArray(e.questions) && e.questions.length > 0 && e.questions.length <= QUESTIONS && e.questions.every((q) => text(q?.ask) && (q.options == null || (Array.isArray(q.options) && q.options.every(text)))) ? null : `Ask 1 to ${QUESTIONS} questions, each in words, with \`options\` as a list of words if it has any.`),
  answered: (t, e) => (!t.asking || e.of !== t.asking.at ? "Those questions aren't waiting any more." : Array.isArray(e.answers) && e.answers.length === t.asking.questions.length && e.answers.every(text) ? null : "Each question needs an answer."),
  started: (t, e) => (t.hold == null ? "There's no plan to start." : samePlan(t, e)),
  added: (t, e) => (!t.started || t.approved != null || t.stuck ? "Sub-tickets are added while the ticket is being built."
    : e.by != null && e.by !== "whole" && !t.parts.some((p) => p.n === e.by) ? "It has to say which sub-ticket found this." : badParts(e.parts, t.parts.length)),
  handin: (t, e, p) => (!["build", "verify", "review"].includes(p?.stage) ? "This sub-ticket isn't being built."
    : p.stage !== "build" && t.parts.some((q) => q.stage === "build") ? `Sub-ticket ${t.parts.find((q) => q.stage === "build").n} is being built now.`
    : e.head == null && p.head ? "It has a commit already, so it can't have changed nothing." : e.head == null && p.want.length ? "It has checks, so it needs a commit to try them on."
      : !maybe(e.head) ? "That isn't a commit." : e.head && p.head === e.head ? "Nothing was committed since the last hand-in." : badHandin(e)),
  tried: (t, e, p) => {
    const x = e.n == null ? t : p;
    return x?.stage !== "verify" ? "Nothing is being checked here." : !x.want.some((c) => c.cmd && c.cmd === e.cmd) ? "That isn't one of its checks."
      : !t.okd.includes(e.cmd) ? "You haven't approved that command." : e.on !== x.head ? "That result is from another commit." : x.want.some((c) => c.cmd === e.cmd && settled(t, x)(c)) ? "It has a result on that commit already." : GOT.includes(e.got) ? null : "That isn't a result.";
  },
  reviewed: (t, e, p) => (p?.stage !== "review" ? "This sub-ticket isn't being reviewed." : e.head !== p.head ? "That review is of another commit."
    : Array.isArray(e.problems) && e.problems.every((x) => text(x?.what) && maybe(x.at)) && maybe(e.read) && (e.notes == null || (Array.isArray(e.notes) && e.notes.every(text))) ? null : "A review has to list its problems, or say there are none."),
  // Its reviewer couldn't read it, or gave no answer; and your word to try once more.
  unread: (t, e, p) => (p?.stage !== "review" ? "This sub-ticket isn't being reviewed." : e.head !== p.head ? "That review is of another commit." : text(e.why) ? null : "It has to say why."),
  again: (t, e, p) => (p?.stage === "approve" && p.from === "review" && !p.stuck ? null : "It has no review to do again."),
  allowed: (t, e) => (t.started && (t.waiting.includes(e.cmd) || t.no.includes(e.cmd)) ? null : "That command isn't waiting for you."),
  refused: (t, e) => (t.waiting.includes(e.cmd) ? null : "That command isn't waiting for you."),
  approved: (t, e, p) => {
    const x = e.n == null ? t : p;
    return x?.stage !== "approve" ? "It isn't ready to approve." : e.head !== x.head ? "It has changed since you looked." : null;
  },
  back: (t, e, p) => (!text(e.text) ? "Say what to change." : e.n == null && t.hold != null ? samePlan(t, e) : (e.n == null ? t.stage === "approve" || t.stage === "merge" : p?.stage === "approve") ? null : "It isn't waiting for you."),
  // Emergence brought in the latest of the branch it goes into: what was checked isn't what would go in any more.
  updated: (t, e) => (t.stage !== "merge" ? "It hasn't been approved." : !text(e.head) || !text(e.main) || e.head === t.head ? "That isn't a new commit." : null),
  // Its branch was sent to the repository's server, where this pull request takes it on.
  proposed: (t, e) => (t.stage !== "merge" ? "It hasn't been approved." : e.head !== t.head ? "It has changed since you looked." : text(e.url) ? null : "That isn't a pull request."),
  merged: (t, e) => (t.stage !== "merge" ? "It hasn't been approved." : text(e.commit) ? null : "That isn't a commit."),
  stopped: () => null,
};

const QUESTIONS = 6, HANDED = ["spec", "plan", "handin", "added"]; // at once; what an agent hands in
/** Why `e` can't happen to this ticket now, in words, or null when it can. */
export function refuses(t, e) {
  const rules = t && isReview(t) ? reviewing.RULES : RULES, rule = Object.hasOwn(rules, e?.type) ? rules[e.type] : null;
  if (!rule) return "That isn't something that happens to a ticket.";
  if (!t && e.type !== "created") return "There's no such ticket.";
  if (t?.stopped != null) return "The ticket was stopped.";
  if (t?.merged) return "The ticket is merged.";
  if (t?.ended) return "The review is finished.";
  if (t?.asking && HANDED.includes(e.type)) return "Your questions haven't been answered yet: you'll be told here.";
  return rule(t, e, t?.parts.find((p) => p.n === e.n));
}

const setPart = (t, n, f) => ({ ...t, parts: t.parts.map((p) => (p.n === n ? { ...p, ...f(p) } : p)) });
// A check as it was planned, and nothing else: only Emergence says how one went.
const checks = (want) => (want ?? []).map(({ what, cmd, app }) => ({ what, cmd: cmd ?? null, app: app === true }));
const newPart = (n, by, at) => (p) => ({ n, by, name: p.name, asked: p.asked, after: p.after ?? [], want: checks(p.want), risk: p.risk ?? null, stage: "todo", since: at, round: 1, head: null, diff: null, paths: [], problems: null, notes: [], ranges: [] });
const addParts = (t, parts, by, at) => ({ ...t, parts: [...t.parts, ...parts.map((p, i) => newPart(t.parts.length + i + 1, by, at)(p))] });
// Wrong again: another round, or, after the last, the person's.
const wrong = (x, from, why) => (x.round >= ROUNDS ? { stage: "approve", stuck: true, from, why } : { stage: "todo", round: x.round + 1, from, why });
const right = { from: null, why: null };

// Once every check of a sub-ticket was tried: what failed goes back, one that couldn't be tried comes to you, the rest is read.
function judged(t, p, at) {
  if (p.stage !== "verify" || !p.want.every(settled(t, p))) return p;
  const bad = failures(p), untried = p.want.filter((c) => c.got === "untried").length;
  return { ...p, since: at, ...(bad ? wrong(p, "verify", `${many(bad, "check")} failed`)
    : untried ? { stage: "approve", from: "verify", why: `${many(untried, "check")} couldn't be tried` } : { stage: "review", ...right }) };
}
const withResult = (x, e) => ({ want: x.want.map((c) => (c.cmd === e.cmd ? { ...c, got: e.got, on: e.on, at: e.at, out: e.out ?? null, why: e.why ?? null } : c)) });

const usedIn = (e) => Object.fromEntries((e.skills ?? []).filter((s) => s.used).map((s) => [s.name, s.used]));

const HAPPENS = {
  opened: (t, e) => ({ ...t, place: { path: e.path, branch: e.branch, base: e.base } }),
  spec: (t, e) => ({ ...t, title: t.named ? t.title : e.title ?? t.title, spec: { what: e.what, out: e.out ?? [], read: e.read ?? null }, used: { ...t.used, ...usedIn(e) }, specAt: e.at }),
  plan: (t, e) => addParts({ ...t, hold: e.at, want: checks(e.want), parts: [] }, e.parts, null, e.at),
  asked: (t, e) => ({ ...t, asking: { at: e.at, n: t.parts.find((p) => p.stage === "build")?.n ?? null, questions: e.questions.map((q) => ({ ask: q.ask, options: q.options ?? [] })) } }),
  answered: (t, e) => ({ ...t, asking: null, talk: [...t.talk, ...t.asking.questions.map((q, i) => ({ n: t.asking.n, ask: q.ask, answer: e.answers[i] }))] }),
  started: (t) => ({ ...t, hold: null, started: true, okd: [...new Set([t, ...t.parts].flatMap((x) => x.want.map((c) => c.cmd)).filter(Boolean))] }),
  added: (t, e) => addParts(t, e.parts, e.by ?? null, e.at),
  handin: (t, e) => ({ ...setPart(t, e.n, (p) => ({ head: e.head ?? null, said: e.out ?? null, diff: e.diff ?? null, paths: e.paths ?? [], ranges: e.head == null ? p.ranges : [...p.ranges, [t.head ?? t.place?.base, e.head]], risk: p.risk ?? e.risk ?? null, problems: null, since: e.at, ...(e.head == null ? { stage: "done", ...right } : { stage: "verify" }) })), head: e.head ?? t.head, used: { ...t.used, ...usedIn(e) } }),
  tried: (t, e) => {
    if (e.n != null) return setPart(t, e.n, (p) => withResult(p, e));
    const next = { ...t, ...withResult(t, e) };
    if (!next.want.every(settled(next, next))) return next;
    const bad = failures(next);
    return bad ? { ...next, why: `${many(bad, "check")} failed`, from: "verify", ...(t.approved != null ? {} : t.round >= ROUNDS ? { stuck: true } : { round: t.round + 1 }) } : { ...next, ...right };
  },
  reviewed: (t, e) => setPart(t, e.n, (p) => ({ since: e.at, problems: e.problems, notes: e.notes ?? [], read: e.read ?? null, ...(e.problems.length ? wrong(p, "review", `${many(e.problems.length, "problem")} found`) : { stage: p.risk ? "approve" : "done", ...right }) })),
  unread: (t, e) => setPart(t, e.n, () => ({ stage: "approve", since: e.at, from: "review", why: e.why })),
  again: (t, e) => setPart(t, e.n, () => ({ stage: "review", since: e.at, ...right })),
  allowed: (t, e) => ({ ...t, okd: [...t.okd, e.cmd], no: t.no.filter((c) => c !== e.cmd) }),
  refused: (t, e) => ({ ...t, no: [...t.no, e.cmd] }),
  approved: (t, e) => (e.n == null ? { ...t, approved: e.at, stuck: false } : setPart(t, e.n, (p) => ({ stage: p.from === "verify" && !p.stuck ? "review" : "done", since: e.at, stuck: false, ...right }))), // without the check that couldn't be tried, it's still read
  back: (t, e) => {
    const why = { from: null, why: "You sent it back" };
    if (e.n != null) return setPart(t, e.n, () => ({ stage: "todo", round: 1, stuck: false, since: e.at, words: e.text, ...why }));
    if (t.hold != null) return { ...t, hold: null, specAt: null, said: [...t.said, e.text] };
    return addParts({ ...t, approved: null, stuck: false, round: 1, ...why }, [{ name: "Make the change you asked for", asked: e.text }], "you", e.at);
  },
  updated: (t, e) => ({ ...t, head: e.head, ...right }),
  proposed: (t, e) => ({ ...t, pull: e.url, pushed: e.head }),
  merged: (t, e) => ({ ...t, merged: { at: e.at, commit: e.commit, there: e.there === true } }), // there: on the server, by its pull request
  stopped: (t, e) => ({ ...t, stopped: e.at }),
};

// One agent makes the changes, in one folder, so one sub-ticket is built at a time, and only once the last one's checks have
// passed, or you said to go on. What failed its checks is first, then what else was sent back, then they go in order. One
// waits for those it comes after, and while a command of its checks waits for the person.
export const unproven = (p) => ["build", "verify"].includes(p.stage) || (p.stage === "approve" && p.from === "verify");
const broken = (p) => p.want.some((c) => c.got && c.got !== "passed" && c.on === p.head);
const urgent = (p) => (broken(p) ? 2 : p.why ? 1 : 0);
function turn(t, at) {
  if (!t.started || t.parts.some(unproven)) return t;
  const next = t.parts.filter((p) => p.stage === "todo" && p.after.every((n) => done(t, n)) && !newIn(t, p).length).sort((a, b) => urgent(b) - urgent(a) || a.n - b.n)[0];
  return next ? setPart(t, next.n, () => ({ stage: "build", since: at })) : t;
}

function settle(t, at) {
  const next = turn({ ...t, parts: t.parts.map((p) => judged(t, p, at)) }, at), stage = stageOf(next);
  const open = [next, ...next.parts.filter((p) => !["approve", "done"].includes(p.stage))];
  return { ...next, stage, since: stage === t.stage ? t.since : at, waiting: next.started ? [...new Set(open.flatMap((x) => newIn(next, x)))] : [] };
}

const born = (e) => ({ id: e.id, kind: e.kind ?? "build", at: e.at, title: e.title, repo: e.repo, start: e.from ?? null /* the branch it starts from, and goes into */, branch: e.branch ?? null, how: e.how ?? {}, asked: e.asked, skills: e.skills ?? [], used: {}, asking: null, talk: [], h: e.h, rev: e.rev, named: e.named !== false, events: [], odd: [], place: null, spec: null, specAt: null, said: [], hold: null, started: false,
  want: [], parts: [], okd: [], no: [], waiting: [], head: null, round: 1, stuck: false, approved: null, pull: null, pushed: null, merged: null, ended: null, stopped: null, ...right, ...(e.kind === "review" ? reviewing.born(e) : {}) });

/** A ticket after one more event. The caller asks refuses() first: what can't happen is kept in `odd` and changes nothing. */
export function after(t, e) {
  const events = [...(t?.events ?? []), e];
  if (refuses(t, e)) return { ...t, events, odd: [...t.odd, e] };
  if (e.type === "created") return { ...(e.kind === "review" ? born(e) : settle(born(e), e.at)), events };
  return { ...(isReview(t) ? reviewing.HAPPENS[e.type](t, e) : settle(HAPPENS[e.type](t, e), e.at)), events };
}

/** The ticket its events make. Throws when they don't start with one being created. */
export function replay(events) {
  if (!Array.isArray(events) || events[0]?.type !== "created") throw new Error("This isn't a ticket.");
  return events.reduce(after, null);
}
