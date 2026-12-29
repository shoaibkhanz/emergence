// Runs the agents that build tickets: makes a ticket's worktree and starts its agent there when you say so, tells it
// what's next, and takes the notes it leaves. One copy runs all the time (the layout's 0px "tickets-work" block), whether
// or not the board is open. It never answers an agent's question or permission prompt: those are yours, in its terminal.
import { appHome, exec, hc, home, panes, readTextFile, run, setShared, settings, shared, writeTextFile } from "herdr";
import { READY, argvOf, branchOf, filesOf, nextFor, readNote, riskOf } from "./agent.js";
import { yours } from "./board.js";
import { parseStatus, READ, SAFE } from "./git-read.js";
import { addEvent, readTickets } from "./store.js";

const EVERY = 3000; // ms between looks for a note
const OPENING = 30_000; // ms an agent may take to show up
const OURS = ":(exclude).ticket"; // the note's folder is never part of the work

async function git(cwd, args, options = READ) {
  const r = await exec("git", [...options, "-C", cwd, ...args]);
  if (r.code !== 0) throw new Error((r.stderr || "").trim().split("\n").at(-1) || `git ${args[0]} failed`);
  return r.stdout;
}

const live = (t) => (t.place ? (panes() ?? []).filter((p) => p.terminal && p.status && (p.cwd === t.place.path || p.cwd?.startsWith(`${t.place.path}/`))) : []);
/** The pane of the agent on a ticket, or null: none is running. */
export const agentOf = (t) => live(t)[0] ?? null;
/** There's something for an agent to do, and none is running: you can start one. */
export const idleNow = (t) => !t.unreadable && !agentOf(t) && Boolean(nextFor(t));
/** The one that was on it is gone before it finished. Not said while one you just started is still opening. */
export const lostAgent = (t) => Boolean(t.place) && idleNow(t) && Date.now() - t.events.findLast((e) => e.type === "opened").at > OPENING;

async function makePlace(t) {
  const set = settings()?.worktrees?.directory, root = typeof set === "string" && set.trim() ? set.replace(/^~(?=\/|$)/, home()) : `${home()}/.herdr/worktrees`;
  const branch = branchOf(t), path = `${root}/${t.repo.split("/").at(-1)}/${branch}`;
  await git(t.repo, ["worktree", "add", "--quiet", "-b", branch, path, t.from ? `refs/heads/${t.from}` : "HEAD"], SAFE);
  const [real, base] = (await git(path, ["rev-parse", "--show-toplevel", "HEAD"])).trim().split("\n"); // as a terminal there names it
  return { path: real, branch, base };
}

// What an agent was told last, kept beside the tickets so a restart of Herdr doesn't say it twice. Of two windows that
// want to say the same thing, only the one whose write goes through does.
const toldPath = (t) => `${appHome()}/data/tickets/${t.id}.told`;
const told = async (t) => readTextFile(toldPath(t));

/** Starts the ticket's agent, in a worktree of its own, in a space you can watch. Only ever from something you pressed. */
export async function startAgent(t) {
  if (agentOf(t)) return;
  const text = nextFor(t);
  if (!text) throw new Error("There's nothing for an agent to do on it now.");
  const place = t.place ?? await makePlace(t);
  const [common, own] = (await git(place.path, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"])).trim().split("\n");
  const r = await exec("sh", ["-c", '[ ! -L "$1" ] && mkdir -p "$1" && printf "*\\n" > "$1/.gitignore"', "tickets", `${place.path}/.ticket`]);
  if (r.code !== 0) throw new Error("Couldn't make its .ticket folder.");
  await addEvent(t.id, { type: "opened", ...place });
  await writeTextFile(toldPath(t), text, await told(t));
  run("space.new", { name: `${t.id} ${t.title}`, folder: place.path, argv: argvOf(t.h, { common, own }), task: text, machine: "", focus: false });
}

// Says what's next, once the agent has finished its turn. It's sent only to an idle one, so it can't answer a prompt.
// True when there's nothing left to say.
async function tell(t, why = null) {
  const text = nextFor(t), pane = agentOf(t), was = text && await told(t);
  if (!text || (was === text && !why)) return true;
  if (!pane || !["idle", "done"].includes(pane.status)) return false;
  try { await writeTextFile(toldPath(t), text, was); } catch { return true; } // another window says it
  const r = await hc(["send", "--if", "idle", pane.terminal, nextFor(t, why)]);
  if (r.code !== 0) await writeTextFile(toldPath(t), was ?? "", text); // it had started on something: said later
  return r.code === 0;
}

// What was really committed since the ticket's last commit, for the sub-ticket the agent says is built.
async function committed(t, n, said) {
  const { path, branch, base } = t.place, now = parseStatus(await git(path, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--", ".", OURS]));
  const left = now.changed + now.fresh + now.conflicts, was = t.head ?? base;
  if (now.branch !== branch) throw new Error(`This folder has to be on the branch ${branch}.`);
  if (left) throw new Error(`${left} file${left === 1 ? " isn't" : "s aren't"} committed. Commit what belongs to this sub-ticket and undo the rest.`);
  if (now.oid === was) return { type: "handin", n, head: t.parts[n - 1]?.head ? now.oid : null, out: said };
  if ((await exec("git", [...READ, "-C", path, "merge-base", "--is-ancestor", was, now.oid])).code !== 0) throw new Error(`Commit ${was.slice(0, 7)} isn't in the branch any more. Put it back, and commit on top of it.`);
  const files = filesOf(await git(path, ["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", was, now.oid]));
  return { type: "handin", n, head: now.oid, out: said, diff: [files.reduce((s, f) => s + f[0], 0), files.reduce((s, f) => s + f[1], 0), files.length], paths: files.map((f) => f[2]), risk: riskOf(files) };
}

// Takes the note: moved away first, so of two windows only one gets it.
// shortcut: a crash between the move and the write below loses the note; the agent is idle then, and you can start it again.
async function take(t) {
  const at = `${t.place.path}/${READY}`, mine = `${at}.taken`;
  if ((await exec("mv", ["-f", at, mine])).code !== 0) return null;
  const note = readNote((await readTextFile(mine)) ?? "");
  let next = t;
  try {
    if (note.why) throw new Error(note.why);
    for (const e of note.events ?? [await committed(t, note.built, note.said)]) next = await addEvent(t.id, e);
    return { t: next, why: null };
  } catch (e) { return { t: next, why: e.message }; }
}

export class Worker {
  constructor(cx) {
    this.seen = {}; // ticket -> its note as it was a look ago: one still being written isn't taken
    this.owed = {}; // ticket -> why its last note couldn't be used, until the agent was told
    cx.spawn(async (cx) => { for (;;) { await this.look().catch((e) => console.error("tickets:", e)); await cx.sleep(EVERY); } });
  }

  async look() {
    const all = await readTickets(), n = all.reduce((sum, t) => sum + yours(t) + (lostAgent(t) ? 1 : 0), 0);
    if (shared("tickets.yours") !== n) setShared("tickets.yours", n); // on the panel's button (tabs-plus)
    for (const t of all.filter((t) => t.place && !t.unreadable && !t.merged && t.stopped == null)) {
      try { await this.one(t); } catch (e) { console.error(`tickets: ${t.id}:`, e); } // one that fails holds up no other
    }
  }

  async one(t) {
    const raw = await readTextFile(`${t.place.path}/${READY}`), whole = raw !== null && this.seen[t.id] === raw;
    this.seen = { ...this.seen, [t.id]: raw };
    const taken = whole ? await take(t) : null;
    if (taken) this.owed = { ...this.owed, [t.id]: taken.why };
    if (await tell(taken?.t ?? t, this.owed[t.id] ?? null)) this.owed = { ...this.owed, [t.id]: null };
  }
}
