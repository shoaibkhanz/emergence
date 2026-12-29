// The Git log's reading, following and state, with nothing drawn: methods of PrReview, which log-view.js adds. It reads
// the worktree that Changes shows or has pinned (changesPane.cur), and only while the log's tab is drawn.
//
// Each copy has one read at a time (logPane.run), started by the 1 s timer, a draw that's seen, setLog or refreshLog.
// It waits 16 ms, then runs look (log-read.js), and readLog with look's worktrees, and repeats until nothing has changed:
// - look runs on Refresh, when it's never looked from this worktree, and when the log shows again if the repo's last
//   look ended 5 s ago or more. Then after the longer of 5 s and 19 times its last time (5 s for a lost one), so while
//   the log stays shown, looks that end take at most a twentieth of the time. Worktrees of one repo share its newest look.
// - readLog runs when look's print, the filter or the limit has changed, on Refresh, and when a look works after one
//   that failed. A read that ends, even with an error, isn't run again by itself for the same ones, unless looks keep
//   failing: then it runs every 30 s, counted from the later of its end and the first failed look. One that's dropped
//   doesn't count.
// - When neither is due, the same read runs Go to's search (log-view.js), then reads what a picked commit's details
//   need (log-detail.js), one at a time.
// - Before each command and after each pause, the read must still be wanted: the log drawn, the same worktree, and for
//   readLog the same print, filter, limit and Refresh. Once it isn't, it never is again: none of its commands start,
//   and nothing it found is kept, since a read that's refused a command can still end with what's left unknown. (The
//   rows a first read showed while still wanted, before its branches, stay.)
// - With no command starting or ending, and no pause, for 35 s, the read is lost: it ends with an error, and anything
//   it finds later is ignored. The timer does this, so it works even if a turn was cut short and skipped `finally`.
//   A read still in its 16 ms wait is never lost, so a wait that never ends leaves one task, not one every 35 s.
import { exec } from "herdr";
import { READ } from "./git-read.js";
import { FIRST_READ } from "./log-format.js";
import { headsOf, sinceFor } from "./log-lib.js";
import { COMMITS, look, readBranches, readLog } from "./log-read.js";
import { reason } from "./ui.js";

export const LIMIT_MS = 30000; // each command's
export const LOST_MS = LIMIT_MS + 5000;
const CHECK_MS = 1000;
export const FRAME_MS = 16; // host calls started before a copy's first frame never answer
const EVERY_MS = 5000; // between looks
const SHARE = 19; // look waits at least this many times as long as the last one took
const AGAIN_MS = 30000; // between reads while looks keep failing
export const LIMIT = FIRST_READ; // commits read at first, and at least: the agent filter runs one git log for each `limit` commits
export const LOST = "Git didn't answer. Try again.";
const OLD = "This read isn't wanted any more";
export const BLANK = Object.freeze({ refs: Object.freeze([]), author: null, agent: false, since: null, path: null, text: "" });
// Git commands at once for one copy: the log's and Changes' folder check (changes-read.js), which its tab starts too.
export const AT_ONCE = 4;

const keyOf = ({ repo, machine }) => JSON.stringify([machine ?? null, repo]);
const limitOf = (limit) => (Number.isInteger(limit) ? Math.min(COMMITS - 1, Math.max(LIMIT, limit)) : LIMIT);
const newState = () => ({ filter: BLANK, limit: LIMIT, picked: null, data: null, loading: false, error: null, lookError: null });
// busy: how many of its commands are running.
const newRun = (waiting = false) => ({ since: Date.now(), dead: false, waiting, busy: 0, still: () => true, lost: () => {} });
// Puts key's value last in map, then drops the oldest while it holds more than `most`. log-detail.js and log-nav.js keep
// their answers with it.
export function remember(map, key, value, most) {
  map.delete(key);
  map.set(key, value);
  if (map.size > most) map.delete(map.keys().next().value);
}
// The picked row if it's still listed, else the first commit.
const keep = (picked, rows) => (rows.some(({ oid }) => oid === picked) ? picked : rows.find((row) => !row.uncommitted)?.oid ?? null);

export const logLive = {
  // Once, in init(). logPane: the states, one for each machine and repo (the first worktree look lists, or the worktree
  // read if look has never worked), and which one each worktree read has (repoOf). looks: each repo's newest look.
  // read: what each repo's last read was for, and when it ended. asks: how many Refreshes. away: the log hasn't been
  // drawn since it last looked.
  // opening: openLog's filter and pick, until look has found that worktree's repo.
  initLog(cx) {
    this.logPane = { states: new Map(), repoOf: new Map(), looks: new Map(), read: new Map(), run: null, asks: 0, away: true, opening: null };
    // The current repo's { filter, limit, picked, data, loading, error, lookError }, or null until look has found it.
    // data is readLog's answer with look's worktrees (null if look failed); lookError: why the last look failed.
    Object.defineProperty(this, "log", { get: () => this.logState(), configurable: true });
    cx.timer.every(CHECK_MS, (cx) => { this.endLostLog(cx); this.endLostForge(cx); this.logWake(cx); });
  },

  logState() {
    const repo = this.logRepo();
    return repo ? this.logPane.states.get(repo) : null;
  },

  // The current repo's key in logPane, or null until look has found it.
  logRepo() {
    const at = this.changesPane.cur?.id;
    return (at && this.logPane.repoOf.get(keyOf(at))) ?? null;
  },

  // Changes the current repo's filter, limit or picked row, which is read if it needs to be. Before look has found the
  // repo, there's nothing to change.
  setLog(changes, cx) {
    const at = this.changesPane.cur?.id, repo = at && this.logPane.repoOf.get(keyOf(at));
    if (!repo) return;
    this.logPut(repo, changes);
    this.logWake(cx);
  },

  // Shows the log of s's worktree (s.id: { repo, machine }), with only `ref` (a full ref name) in its filter, or none, and
  // `oid` picked, with its details as a person's pick has them, or the first commit if it isn't listed. Call it from an
  // event, or after a task's first real wait: a pin can ask for a redraw. It looks and reads again, as Refresh does, so
  // the pick is checked against rows read after it.
  openLog(s, { ref, oid }, cx) {
    const { repo, machine = null } = s.id;
    this.logPane.opening = { root: keyOf({ repo, machine }), filter: { ...BLANK, refs: ref == null ? [] : [ref] }, picked: oid ?? null };
    this.logDetails.opened = oid ?? null;
    this.logPane.asks++;
    this.logOpen();
    this.logLeave();
    this.pinWorktree({ root: repo, machine }, cx);
    this.pickTab("log", cx);
  },

  logOpen() {
    const lp = this.logPane, { opening } = lp, repo = opening && lp.repoOf.get(opening.root);
    if (!repo) return;
    lp.opening = null;
    this.logPut(repo, { filter: opening.filter, picked: opening.picked });
  },

  // Refresh and Try again: look and read again, even if nothing has changed. A read that's running is dropped.
  refreshLog(cx) {
    this.logPane.asks++;
    this.logWake(cx);
  },

  logWanted() { return this.tab === "log" && Boolean(this.changesPane.cur) && this.followLive(); },

  // Starts a read if the log is drawn, none is running, and there's something to do. The forge's lookup and
  // the commit's session aren't part of it (log-detail.js forgeWake, sessionWake).
  logWake(cx) {
    const lp = this.logPane;
    this.forgeWake(cx);
    this.sessionWake(cx);
    if (lp.run) return;
    if (!this.logWanted()) return void (lp.away = true);
    if (!this.logNext()) return;
    const run = (lp.run = newRun(true));
    cx.spawn((cx) => this.logPass(run, cx));
  },

  // "look", "read", "find" (Go to's search, log-view.js logFind), then what a commit's details need (log-detail.js
  // detailNext), or null, for the worktree shown now. (abs: the clock can be set back.)
  logNext() {
    const lp = this.logPane, repo = lp.repoOf.get(keyOf(this.changesPane.cur.id)), was = repo && lp.looks.get(repo);
    const gap = lp.away ? EVERY_MS : Math.max(EVERY_MS, SHARE * (was?.took ?? 0));
    if (!was || was.asks !== lp.asks || Math.abs(Date.now() - was.end) >= gap) return "look";
    const read = lp.read.get(repo), now = this.logFor(repo);
    if (read?.print !== now.print || read.rest !== now.rest) return "read";
    if (was.failing !== null && Math.abs(Date.now() - Math.max(read.end, was.failing)) >= AGAIN_MS) return "read";
    return this.logUi.find ? "find" : this.detailNext();
  },

  // What a read of that repo is for: look's print (compared as it is, as it holds every ref), and the rest.
  logFor(repo) {
    const lp = this.logPane, { filter, limit } = lp.states.get(repo), { print, healed } = lp.looks.get(repo);
    return { print, rest: JSON.stringify([filter, limitOf(limit), lp.asks, healed]) };
  },

  // A dropped read's commands have all ended (look and readLog wait for them), so the next can start at once.
  async logPass(first, cx) {
    const lp = this.logPane;
    let run = first;
    try {
      await cx.sleep(FRAME_MS);
      Object.assign(run, { waiting: false, since: Date.now() });
      while (lp.run === run) {
        if (run.dead) lp.run = run = newRun();
        if (!this.logWanted()) return void (lp.away = true);
        const next = this.logNext();
        if (!next) return;
        const step = { look: this.logLook, read: this.logRead, find: this.logFind }[next];
        await (step ? step.call(this, run, cx) : this.detailRead(next, run, cx));
      }
    } finally {
      if (lp.run === run) lp.run = null;
    }
  },

  // Whether this read is still wanted. Once it isn't, it never is again.
  logOk(run) {
    if (!run.dead && !(this.logPane.run === run && this.logWanted() && run.still())) run.dead = true;
    return !run.dead;
  },

  // The `git` and `pause` that look and readLog are given, for that worktree. A command waits its turn while AT_ONCE of
  // the copy's are running, or Changes' folder check is waiting to run (gitBusy).
  logGit(run, { repo, machine }, cx) {
    const step = () => { if (this.logPane.run === run) run.since = Date.now(); };
    const check = () => { if (!this.logOk(run)) throw new Error(OLD); step(); };
    return {
      git: async (args) => {
        check();
        while (this.gitBusy() >= AT_ONCE) { await cx.sleep(FRAME_MS); check(); }
        run.busy++;
        try { return await exec("git", [...READ, ...args], { cwd: repo, on: machine, timeout: LIMIT_MS }); } finally { run.busy--; step(); }
      },
      pause: async () => { await cx.sleep(0); check(); },
    };
  },

  // This copy's Git commands that are running (the forge lookup's one too), and those Changes' folder check is waiting
  // to run. A dropped read's have all ended before the next read starts, and a lost one's were ended by Herdr's limit.
  // So were the folder check's when its lane loses its token.
  gitBusy() {
    const folder = this.changesPane.lanes.folder.token;
    return (this.logPane.run?.busy ?? 0) + this.logDetails.forgeGit +(folder?.busy ?? 0) + (folder?.wants ?? 0);
  },

  async logLook(run, cx) {
    const lp = this.logPane, at = this.changesPane.cur.id, root = keyOf(at), asks = lp.asks, start = Date.now();
    lp.away = false;
    run.still = () => keyOf(this.changesPane.cur.id) === root;
    run.lost = () => this.logLooked(root, at, { error: LOST }, EVERY_MS, asks, cx);
    const { git, pause } = this.logGit(run, at, cx);
    let found;
    try { found = await look(git, pause); } catch (e) { found = { error: reason(e) }; }
    if (this.logOk(run)) this.logLooked(root, at, found, Date.now() - start, asks, cx);
  },

  // A failed look keeps the last print, so the rows stay until something else changes or 30 s pass. If it's read like
  // that, it's with no worktrees. failing: when the looks started failing, or null. healed: how many times a look has
  // worked after one that failed, so the worktrees are read again.
  logLooked(root, { machine }, { print, worktrees, error = null }, took, asks, cx) {
    const lp = this.logPane, end = Date.now();
    const first = worktrees?.[0]?.path, was = lp.repoOf.get(root), repo = first ? keyOf({ repo: first, machine }) : was ?? root;
    if (was && was !== repo && !lp.states.has(repo)) lp.states.set(repo, lp.states.get(was)); // its filter goes with it
    const { print: last = null, failing = null, healed = 0 } = lp.looks.get(repo) ?? {};
    lp.looks.set(repo, error ? { print: last, worktrees: null, failing: failing ?? end, healed, end, took, asks }
      : { print, worktrees, failing: null, healed: healed + (failing === null ? 0 : 1), end, took, asks });
    lp.repoOf.set(root, repo);
    this.logPut(repo, { lookError: error });
    this.logOpen();
    const at = this.changesPane.cur?.id;
    if (!was && at && keyOf(at) === root) this.logLeave(); // the box was emptied before the repo was known
    cx.notify();
    this.forgeWake(cx); // the repo may be new
  },

  async logRead(run, cx) {
    const lp = this.logPane, at = this.changesPane.cur.id, root = keyOf(at), repo = lp.repoOf.get(root);
    const { filter, limit } = lp.states.get(repo), { worktrees } = lp.looks.get(repo), was = this.logFor(repo);
    run.still = () => { const now = keyOf(this.changesPane.cur.id) === root && this.logFor(repo); return now.print === was.print && now.rest === was.rest; };
    run.lost = () => { lp.read.set(repo, { ...was, end: Date.now() }); this.logPut(repo, { loading: false, error: LOST }); };
    this.logPut(repo, { loading: true });
    cx.notify();
    const { git, pause } = this.logGit(run, at, cx);
    let got;
    try {
      const dated = { ...filter, since: sinceFor(filter.since) }; // the filter keeps the Date menu's choice, read from now
      got = { ...(await readLog(git, dated, limitOf(limit), pause, worktrees ?? [])), worktrees };
      // With no rows yet, they show now, still loading (so no conflict check starts): counting how far each branch is
      // behind can take as long again in a large repo.
      if (!lp.states.get(repo).data && this.logOk(run)) {
        this.logPut(repo, { data: { ...got, branches: null, branchError: null }, picked: keep(lp.states.get(repo).picked, got.rows) });
        cx.notify();
      }
      // The Branch menu's refs, in the same read and with the same checks. Without them the rows still show. A window's
      // list says how far each is behind the default branch.
      Object.assign(got, await readBranches(git, this.panel ? null : got.base).then((branches) => ({ branches, branchError: null }), (e) => ({ branches: null, branchError: reason(e) })));
      await pause();
      headsOf(got.branches); // in a turn of its own: a clone can have 100,000 refs
    } catch (e) { got = { error: reason(e) }; }
    if (lp.run !== run) return; // lost: the timer has said so
    if (!this.logOk(run)) return void this.logPut(repo, { loading: false });
    lp.read.set(repo, { ...was, end: Date.now() });
    this.logPut(repo, got.error ? { loading: false, error: got.error }
      : { loading: false, error: null, data: got, picked: keep(lp.states.get(repo).picked, got.rows) });
    cx.notify();
  },

  // Every second, drawn or not. (abs: the clock can be set back.)
  endLostLog(cx) {
    const lp = this.logPane, { run } = lp;
    if (!run || run.waiting || Math.abs(Date.now() - run.since) <= LOST_MS) return;
    lp.run = null;
    run.dead = true;
    run.lost();
    cx.notify();
  },

  logPut(repo, changes) {
    this.logPane.states.set(repo, { ...(this.logPane.states.get(repo) ?? newState()), ...changes });
  },
};
