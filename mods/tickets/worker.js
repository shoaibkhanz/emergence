// Runs the agents that build tickets: makes a ticket's worktree and starts its agent there when you say so, tells it
// what's next, takes the notes it leaves, has the checks you approved run on what it committed, and has another agent read it. One copy runs all the
// time (the layout's 0px "tickets-work" block), whether or not the board is open. It never answers an agent's question or permission prompt: those are yours, in its terminal.
import { appHome, exec, hc, home, panes, readTextFile, run, setShared, settings, shared, terminals, writeTextFile } from "herdr";
import { NEXT, READY, branchOf, filesOf, nextFor, readNote, riskOf } from "./agent.js";
import { forYou } from "./board.js";
import { aim } from "./aim.js";
import { STATUS, git, holds } from "./git.js";
import { parseStatus, parseWorktrees, READ, SAFE } from "./git-read.js";
import { HARNESS, argvOf, readerOf } from "./programs.js";
import { agentFor, isOver, isReview, oneLine, refuses, toRead, toTry } from "./lib.js";
import { ASK_AGAIN, askAbout, pullDue, pullSaid } from "./pull.js";
import { askOfPull, askOfStep, askToDoubt } from "./review.js";
import { addEvent, readTicket, readTickets } from "./store.js";

const STUCK = 15 * 60_000; // ms: longer than Herdr lets a command run
export const EVERY = 3000; // ms between looks for a note
/** Tickets is being tried out: nothing of it shows or runs until Emergence settings' switch is on. */
export const enabled = () => shared("tickets.enabled") === true;
const OPENING = 30_000; // ms an agent may take to show up
const QUIET = 15_000; // ms an agent may be idle on its turn before it waits for you
const CHECKOUT = 300_000; // ms: a big repository's files, and its hook's work
const LIMIT = 1800; // seconds a check or a review may take
const AGAIN = 30_000; // ms until a job with no result is asked for again: its script does nothing (BUSY) while it's still at it
const BUSY = 3; // its exit code then

// Codex reports no status until its first dialog is answered, but Herdr knows the program. A shell it left behind isn't one.
const isAgent = (p) => p.terminal && (p.status || Object.hasOwn(HARNESS, p.program?.key ?? ""));
const live = (t) => (t.place ? (panes() ?? []).filter((p) => isAgent(p) && (p.cwd === t.place.path || p.cwd?.startsWith(`${t.place.path}/`))) : []);
/** The pane of the agent on a ticket, or null: none is running. */
export const agentOf = (t) => live(t)[0] ?? null;
const rests = (pane) => ["idle", "done"].includes(pane?.status);
/** Its agent waits for your answer in its terminal: a prompt, or a question in plain words. */
export function asksYou(t) {
  const pane = agentOf(t);
  if (!pane || pane.status) return pane?.status === "blocked" || (rests(pane) && Boolean(shared("tickets.quiet")?.includes(t.id)));
  return Object.values((terminals() ?? []).find((x) => x.address === pane.terminal)?.records ?? {}).some((r) => r?.state === "blocked");
}
const opening = (t) => Date.now() - (t.events.findLast((e) => e.type === "opened")?.at ?? 0) <= OPENING;
/** There's something for an agent to do, and none is running or opening: you can start one. */
export const idleNow = (t) => !t.unreadable && !agentOf(t) && !opening(t) && Boolean(nextFor(t));
/** The one that was on it is gone before it finished. */
export const lostAgent = (t) => Boolean(t.place) && idleNow(t);
/** Why its agent can't go on without you: "lost" (it stopped), "asks" (something in its terminal), or null. */
export const heldBy = (t) => (t.unreadable ? null : lostAgent(t) ? "lost" : asksYou(t) ? "asks" : null);
/** What waits for you on it now (board.js forYou): the board draws these, and the panel's button counts them. */
export const yoursNow = (t, server) => forYou(t, { agent: heldBy(t), server, there: pullSaid(t) });

async function makePlace(t) {
  const set = settings()?.worktrees?.directory, root = typeof set === "string" && set.trim() ? set.replace(/^~(?=\/|$)/, home()) : `${home()}/.herdr/worktrees`;
  const branch = branchOf(t), path = `${root}/${t.repo.split("/").at(-1)}/${branch}`;
  const from = t.start ? `refs/heads/${t.start}` : "HEAD";
  // A hook that fails after the files are there makes Git say it failed. It's whole if it's on the branch, at the start, clean.
  try { await git(t.repo, ["worktree", "add", "--quiet", "-b", branch, path, from], SAFE, { timeout: CHECKOUT }); } catch (e) {
    const made = parseWorktrees(await git(t.repo, ["worktree", "list", "--porcelain"])).some((w) => w.branch === branch && w.path.endsWith(`/${branch}`));
    if (!made || await git(path, ["rev-parse", "HEAD"]) !== await git(t.repo, ["rev-parse", from]) || await git(path, ["status", "--porcelain"])) throw e;
  }
  const [real, base] = (await git(path, ["rev-parse", "--show-toplevel", "HEAD"])).trim().split("\n"); // as a terminal there names it
  return { path: real, branch, base };
}

// Where Git keeps the repository, and this worktree's part of it. Asked in the main checkout: an agent can change what the
// worktree says.
async function gitFolders(repo, path) {
  const ask = async (cwd, what) => (await git(cwd, ["rev-parse", "--path-format=absolute", what])).trim();
  const [common, own] = [await ask(repo, "--git-common-dir"), await ask(path, "--git-dir")];
  if (!own.startsWith(`${common}/worktrees/`)) throw new Error("Its folder isn't this repository's any more.");
  return { common, own };
}

// What an agent was told last, kept beside the tickets so a restart of Herdr doesn't say it twice. Of two windows that
// want to say the same thing, only the one whose write goes through does. It starts with how much had happened, as the same
// words can be news again: it handed in other work it found, and goes on with its sub-ticket.
const HEARD = ["opened", "spec", "plan", "added", "handin", "answered"];
const saying = (t, text, more = 0) => `${t.events.filter((e) => HEARD.includes(e.type)).length + more}\n${text}`;
const toldPath = (t) => `${appHome()}/data/tickets/${t.id}.told`;
const told = async (t) => readTextFile(toldPath(t));

// Leaves the whole text in its folder, and gives the one line to type: a terminal can fold a long paste (omp does over 100
// lines) and lose the Enter after it. Made anew, so a link of the agent's in its place is never written through.
async function hand(t, path, text) {
  const r = await exec("sh", ["-c", '[ ! -L "$1" ] && rm -f "$1/${2##*/}" && set -C && printf "%s\n" "$3" > "$1/${2##*/}"', "tickets", `${path}/.ticket`, NEXT, text]);
  if (r.code !== 0) throw new Error("Couldn't write in its .ticket folder.");
  return oneLine(`${t.id}: ${t.title}. Read ${NEXT} and do what it says.`);
}

/** Starts the ticket's agent, in a worktree of its own, in a space you can watch. Only ever from something you pressed. */
export async function startAgent({ id }) {
  const was = await told({ id }), t = await readTicket(id); // in this order: a start since then makes the write below fail
  if (agentOf(t) || opening(t)) return;
  const text = nextFor(t);
  if (!text) throw new Error("There's nothing for an agent to do on it now.");
  const place = t.place ?? await makePlace(t);
  const folders = { ...await gitFolders(t.repo, place.path), branch: place.branch }, refs = `${folders.common}/refs/heads/${place.branch}`;
  const r = await exec("sh", ["-c", '[ ! -L "$1" ] && mkdir -p "$1" "$2" && rm -f "$1/.gitignore" && printf "*\\n" > "$1/.gitignore"', "tickets", `${place.path}/.ticket`, refs.slice(0, refs.lastIndexOf("/"))]);
  if (r.code !== 0) throw new Error("Couldn't make its .ticket folder.");
  const task = await hand(t, place.path, text), say = saying(t, text, 1); // with the opening that's next
  try { await writeTextFile(toldPath(t), say, was); } catch (e) { if (await told(t) === say) return; throw e; } // another press or window starts it
  await addEvent(t.id, { type: "opened", ...place });
  run("space.new", { name: t.title, folder: place.path, argv: argvOf(agentFor(t, "build"), folders), task, machine: "", focus: false });
}

// Says what's next, once the agent has finished its turn. hc refuses to type into one that shows a prompt, so this can't
// answer it, and waits up to a minute while you're typing there.
// True when there's nothing left to say.
async function tell(old, why = null) {
  const was = await told(old), t = await readTicket(old.id), text = t && nextFor(t); // in this order: what another window says since then makes the write fail
  const say = text && saying(t, text), pane = agentOf(old);
  if (!text || (was === say && !why)) return true;
  if (!rests(pane)) return false;
  try { await writeTextFile(toldPath(t), say, was); } catch { return true; } // another window says it
  const ok = await hand(t, t.place.path, nextFor(t, why)).then((line) => hc(["send", pane.terminal, line])).then((r) => r.code === 0, () => false);
  if (!ok) await writeTextFile(toldPath(t), was ?? "", say); // said later
  return ok;
}

// The files changed from one commit to another. The agent's own .gitattributes could call its tests binary, so that Git counts
// no lines in them: they're ignored, by an empty tree as the source of attributes (Git 2.41; an older one reads them).
async function changed(path, from, to) {
  const diff = ["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", from, to], empty = (await git(path, ["hash-object", "-t", "tree", "--no-filters", "/dev/null"])).trim();
  return filesOf(await git(path, diff, [...READ, `--attr-source=${empty}`]).catch(() => git(path, diff)));
}

// What was really committed since the ticket's last commit, for the sub-ticket the agent says is built.
async function committed(t, { built: n, said, skills }) {
  const { path, branch, base } = t.place, now = parseStatus(await git(path, STATUS));
  const left = now.changed + now.fresh + now.conflicts, was = t.head ?? base;
  if (now.branch !== branch) throw new Error(`This folder has to be on the branch ${branch}.`);
  if (left) throw new Error(`${left} file${left === 1 ? " isn't" : "s aren't"} committed. Commit what belongs to this sub-ticket and undo the rest.`);
  if (now.oid === was) return { type: "handin", n, head: t.parts[n - 1]?.head ? now.oid : null, out: said, ...(skills && { skills }) };
  if (!await holds(path, was, now.oid)) throw new Error(`Commit ${was.slice(0, 7)} isn't in the branch any more. Put it back, and commit on top of it.`);
  const files = await changed(path, was, now.oid);
  return { type: "handin", n, head: now.oid, out: said, ...(skills && { skills }), diff: [files.reduce((s, f) => s + f[0], 0), files.reduce((s, f) => s + f[1], 0), files.length], paths: files.map((f) => f[2]), risk: riskOf(files) };
}

// The note's text; null: there's none; false: there is, but it can't be read (over 1 MB).
const noteAt = (path) => readTextFile(path).catch(() => false);
// Takes the note: moved away first, to a place of ours that no link of the agent's leads from, so of two windows only one gets it.
// shortcut: a crash between the move and the write below loses the note; the agent is idle then, and you can start it again.
async function take(t) {
  const mine = `${appHome()}/data/tickets/${t.id}.note`;
  if ((await exec("sh", ["-c", '[ ! -L "$1" ] && mv -f "$1/ready.json" "$2"', "tickets", `${t.place.path}/.ticket`, mine])).code !== 0) return null;
  const note = readNote((await noteAt(mine)) || null);
  let next = t;
  try {
    if (note.why) throw new Error(note.why);
    for (const e of note.events ?? [await committed(t, note)]) next = await addEvent(t.id, e);
    return { t: next, why: null };
  } catch (e) { return { t: next, why: e.message }; }
}

// What's done beside the agent: next(t): what to do now, or null; input: what else its script needs; event: a result as what
// happened to the ticket; failed: the result when it couldn't be done.
const JOBS = {
  check: { suffix: "", script: "run_check.py", next: toTry, input: (t) => ({ cwd: t.place.path }), event: (r) => ({ ...r, type: "tried" }), failed: (why) => ({ got: "untried", why }) },
  review: { suffix: "-review", script: "run_review.py", next: toRead,
    input: (t, { n, as }) => {
      const p = n && t.parts[n - 1], ask = p ? askOfStep(t, p) : as === "read" ? askOfPull(t) : askToDoubt(t);
      return { repo: t.repo, ranges: (p || t).ranges, ask, argv: readerOf(agentFor(t, p || as === "doubt" ? "review" : "build")) };
    },
    event: ({ on, as, why, ...r }) => (why ? { type: "unread", n: r.n, head: on, why } : { ...r, type: r.n ? "reviewed" : as === "read" ? "found" : "judged", head: on }), failed: (why) => ({ why }) },
};

export class Worker {
  constructor(cx) {
    this.seen = {}; // ticket -> its note as it was a look ago: one still being written isn't taken
    this.owed = {}; // ticket -> why its last note couldn't be used, until the agent was told
    this.quiet = {}; // ticket -> since when its agent has been idle on its turn
    this.tries = {}; // a job's name -> the job that was asked for last: { key, at }
    this.asked = {}; // ticket -> when its server last answered; while it's asked, when to stop waiting for that. One that can't be asked isn't tried at every look
    this.busy = new Set(); // tickets being looked at: a message that waits for one agent holds up no other
    cx.spawn(async (cx) => { for (;;) { if (enabled()) this.look().catch((e) => console.error("tickets:", e)); await cx.sleep(EVERY); } });
  }

  async look() {
    const all = await readTickets(), n = all.reduce((sum, t) => sum + yoursNow(t).length, 0);
    if (shared("tickets.yours") !== n) setShared("tickets.yours", n); // on the panel's button (tabs-plus)
    const on = Object.fromEntries(all.filter((t) => t.place && !t.unreadable).map((t) => [t.place.path, t.id])); // for shared/ticket-chip.js
    if (JSON.stringify(shared("tickets.on") ?? {}) !== JSON.stringify(on)) setShared("tickets.on", on);
    await Promise.all(all.filter((t) => !t.unreadable && (t.place || isReview(t)) && !isOver(t) && !this.busy.has(t.id)).map(async (t) => {
      this.busy.add(t.id);
      try { await this.one(t); } catch (e) { console.error(`tickets: ${t.id}:`, e); } finally { this.busy.delete(t.id); }
    }));
    // Its server can be slow, so nothing waits for it.
    for (const t of all.filter((t) => t.pull && !isReview(t) && t.stage === "merge" && !isOver(t) && pullDue(t) && Date.now() - (this.asked[t.id] ?? 0) >= ASK_AGAIN)) {
      this.asked[t.id] = Date.now() + STUCK;
      askAbout(t).catch((e) => console.error(`tickets: ${t.id}'s pull request:`, e)).finally(() => { this.asked[t.id] = Date.now(); });
    }
    const quiet = all.map((t) => t.id).filter((id) => Date.now() - (this.quiet[id] ?? Infinity) > QUIET);
    if (JSON.stringify(shared("tickets.quiet") ?? []) !== JSON.stringify(quiet)) setShared("tickets.quiet", quiet); // for asksYou
  }

  // Has a job of the ticket's done by one of our scripts (job.py), and writes down how the last one went. Gives the ticket as
  // it is then. The result stays until it's written down, and the ticket is read after looking for one: so no window starts it again.
  async job({ id }, kind) {
    const { suffix, script, next, input, event, failed } = JOBS[kind], name = `${id}${suffix}`, ran = `${appHome()}/data/tickets/${name}.ran`;
    const raw = await readTextFile(ran), t = await readTicket(id);
    if (raw !== null) {
      const now = next(t);
      let got = {};
      try { got = JSON.parse(raw); } catch (error) { console.error(`tickets: ${name}: its result can't be read:`, error); }
      // One about something that has moved on is dropped. One that's still wanted is written down, or it would be done for ever.
      if (now && Object.keys(now).every((k) => now[k] === got?.[k])) await addEvent(id, refuses(t, event(got)) ? event({ ...now, ...failed("Its result couldn't be used.") }) : event(got));
      if (await readTextFile(ran) === raw) await exec("rm", ["-f", ran]);
      this.tries = { ...this.tries, [name]: null };
      return this.job(t, kind);
    }
    const what = next(t), key = JSON.stringify(what), last = this.tries[name];
    if (!what || (last?.key === key && Date.now() - last.at < AGAIN)) return t;
    this.tries = { ...this.tries, [name]: { key, at: Date.now() } };
    const r = await exec("python3", ["-B", `${appHome()}/mods/tickets/${script}`, `${appHome()}/data/tickets`, name, JSON.stringify({ ticket: id, ...what, ...input(t, what), limit: LIMIT })]).catch((e) => ({ code: 1, stderr: e.message }));
    if (r.code === 0 || r.code === BUSY) return t;
    return addEvent(id, event({ ...what, ...failed(`It couldn't be started. ${(r.stderr ?? "").trim().split("\n").at(-1)}`.trim()) }));
  }

  // One that reviews: which commits it's about, then what the two agents say. Neither is in a terminal, and nothing is posted.
  async read(t) {
    if (t.stage === "review" && !t.head) await addEvent(t.id, await aim(t).catch((e) => ({ type: "unread", why: e.message })));
    await this.job(t, "review");
  }

  async one(old) {
    if (isReview(old)) return this.read(old);
    const t = await this.job(await this.job(old, "check"), "review");
    const raw = await noteAt(`${t.place.path}/${READY}`), whole = raw !== null && this.seen[t.id] === raw;
    this.seen = { ...this.seen, [t.id]: raw };
    const taken = whole ? await take(t) : null;
    if (taken) this.owed = { ...this.owed, [t.id]: taken.why };
    const next = taken?.t ?? t, heard = await tell(next, this.owed[t.id] ?? null);
    if (heard) this.owed = { ...this.owed, [t.id]: null };
    this.quiet = { ...this.quiet, [t.id]: heard && !taken && nextFor(next) && rests(agentOf(next)) ? this.quiet[t.id] ?? Date.now() : undefined };
  }
}
