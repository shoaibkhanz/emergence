// The Git log's reading, following and state, with nothing drawn: methods of PrReview, which log-view.js adds. It reads
// the worktree that Changes shows or has pinned (changesPane.cur), and only while the log's tab is drawn.
//
// Each copy has one read at a time (logPane.run), started by the 1 s timer or a draw that's seen. It waits 16 ms, then
// runs look (log-read.js), and readLog with look's worktrees, and repeats until nothing has changed:
// - look runs at once when the log shows again, on Refresh, and when it's never looked from this worktree. Then after
//   the longer of 5 s and 19 times its last time, so it takes at most a twentieth of the time.
// - readLog runs when look's print, the filter or the limit has changed, or on Refresh. A read that ends, even with an
//   error, isn't run again by itself for the same ones. One that's dropped doesn't count.
// - Before each command and after each pause, the read must still be wanted: the log drawn, the same worktree, and for
//   readLog the same print, filter, limit and Refresh. Once it isn't, it never is again: none of its commands start,
//   and nothing it found is kept, since a read that's refused a command can still end with what's left unknown.
// - With no command starting or ending, and no pause, for 35 s, the read is lost: it ends with an error, and anything
//   it finds later is ignored. The timer does this, so it works even if a turn was cut short and skipped `finally`.
import { exec } from "herdr";
import { READ } from "./git-read.js";
import { COMMITS, look, readBranches, readLog } from "./log-read.js";
import { reason } from "./ui.js";

const LIMIT_MS = 30000; // each command's
const LOST_MS = LIMIT_MS + 5000;
const CHECK_MS = 1000;
const FRAME_MS = 16; // host calls started before a copy's first frame never answer
const EVERY_MS = 5000; // between looks
const SHARE = 19; // look waits at least this many times as long as the last one took
export const LIMIT = 1000; // commits read at first, and at least: the agent filter runs one git log for each `limit` commits
const LOST = "Git didn't answer. Try again.";
const OLD = "This read isn't wanted any more";
export const BLANK = Object.freeze({ refs: Object.freeze([]), author: null, agent: false, since: null, path: null, text: "" });

const keyOf = ({ repo, machine }) => JSON.stringify([machine ?? null, repo]);
const limitOf = (limit) => (Number.isInteger(limit) ? Math.min(COMMITS - 1, Math.max(LIMIT, limit)) : LIMIT);
const newState = () => ({ filter: BLANK, limit: LIMIT, picked: null, data: null, loading: false, error: null, lookError: null });
const newRun = () => ({ since: Date.now(), dead: false, still: () => true, lost: () => {} });
// The picked row if it's still listed, else the first commit.
const keep = (picked, rows) => (rows.some(({ oid }) => oid === picked) ? picked : rows.find((row) => !row.uncommitted)?.oid ?? null);

export const logLive = {
  // Once, in init(). logPane: the states, one for each machine and repo (the first worktree look lists, or the worktree
  // read if look has never worked), and which one each worktree read has (repoOf). looks: each worktree's last look.
  // read: what each repo's last read was for. asks: how many Refreshes. away: the log hasn't been drawn since it last looked.
  // opening: openLog's filter and pick, until look has found that worktree's repo.
  initLog(cx) {
    this.logPane = { states: new Map(), repoOf: new Map(), looks: new Map(), read: new Map(), run: null, asks: 0, away: true, opening: null };
    // The current repo's { filter, limit, picked, data, loading, error, lookError }, or null until look has found it.
    // data is readLog's answer with look's worktrees (null if look failed); lookError: why the last look failed.
    Object.defineProperty(this, "log", { get: () => this.logState(), configurable: true });
    cx.timer.every(CHECK_MS, (cx) => { this.endLostLog(cx); this.logWake(cx); });
  },

  logState() {
    const at = this.changesPane.cur?.id, repo = at && this.logPane.repoOf.get(keyOf(at));
    return repo ? this.logPane.states.get(repo) : null;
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
  // `oid` picked, or the first commit if it isn't listed. Call it from an event, or after a task's first real wait: a pin
  // can ask for a redraw. It looks and reads again, as Refresh does, so the pick is checked against rows read after it.
  openLog(s, { ref, oid }, cx) {
    const { repo, machine = null } = s.id;
    this.logPane.opening = { root: keyOf({ repo, machine }), filter: { ...BLANK, refs: ref == null ? [] : [ref] }, picked: oid ?? null };
    this.logPane.asks++;
    this.logOpen();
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

  // Starts a read if the log is drawn, none is running, and there's something to do.
  logWake(cx) {
    const lp = this.logPane;
    if (lp.run) return;
    if (!this.logWanted()) return void (lp.away = true);
    if (!this.logNext()) return;
    const run = (lp.run = newRun());
    cx.spawn((cx) => this.logPass(run, cx));
  },

  // "look", "read" or null, for the worktree shown now.
  logNext() {
    const lp = this.logPane, root = keyOf(this.changesPane.cur.id), was = lp.looks.get(root);
    const gap = Math.max(lp.away ? 0 : EVERY_MS, SHARE * (was?.took ?? 0));
    if (!was || was.asks !== lp.asks || Math.abs(Date.now() - was.end) >= gap) return "look"; // abs: the clock can be set back
    const read = lp.read.get(lp.repoOf.get(root)), now = this.logFor(root);
    return read?.print === now.print && read.rest === now.rest ? null : "read";
  },

  // What a read of that worktree is for: look's print (compared as it is, as it holds every ref), and the rest.
  logFor(root) {
    const lp = this.logPane, { filter, limit } = lp.states.get(lp.repoOf.get(root));
    return { print: lp.looks.get(root).print, rest: JSON.stringify([filter, limitOf(limit), lp.asks]) };
  },

  // A dropped read's commands have all ended (look and readLog wait for them), so the next can start at once.
  async logPass(first, cx) {
    const lp = this.logPane;
    let run = first;
    try {
      await cx.sleep(FRAME_MS);
      while (lp.run === run) {
        if (run.dead) lp.run = run = newRun();
        if (!this.logWanted()) return void (lp.away = true);
        const next = this.logNext();
        if (!next) return;
        await (next === "look" ? this.logLook(run, cx) : this.logRead(run, cx));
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

  // The `git` and `pause` that look and readLog are given, for that worktree.
  logGit(run, { repo, machine }, cx) {
    const step = () => { if (this.logPane.run === run) run.since = Date.now(); };
    const check = () => { if (!this.logOk(run)) throw new Error(OLD); step(); };
    return {
      git: async (args) => {
        check();
        try { return await exec("git", [...READ, ...args], { cwd: repo, on: machine, timeout: LIMIT_MS }); } finally { step(); }
      },
      pause: async () => { await cx.sleep(0); check(); },
    };
  },

  async logLook(run, cx) {
    const lp = this.logPane, at = this.changesPane.cur.id, root = keyOf(at), asks = lp.asks, start = Date.now();
    lp.away = false;
    run.still = () => keyOf(this.changesPane.cur.id) === root;
    run.lost = () => this.logLooked(root, at, { error: LOST }, start, asks, cx);
    const { git, pause } = this.logGit(run, at, cx);
    let found;
    try { found = await look(git, pause); } catch (e) { found = { error: reason(e) }; }
    if (this.logOk(run)) this.logLooked(root, at, found, start, asks, cx);
  },

  // A failed look keeps the last print, so the rows stay until something else changes. If it's ever read like that, it's
  // with no worktrees.
  logLooked(root, { machine }, { print, worktrees, error = null }, start, asks, cx) {
    const lp = this.logPane, end = Date.now();
    lp.looks.set(root, { print: error ? lp.looks.get(root)?.print ?? null : print, worktrees: error ? null : worktrees, end, took: end - start, asks });
    const first = worktrees?.[0]?.path, was = lp.repoOf.get(root), repo = first ? keyOf({ repo: first, machine }) : was ?? root;
    if (was && was !== repo && !lp.states.has(repo)) lp.states.set(repo, lp.states.get(was)); // its filter goes with it
    lp.repoOf.set(root, repo);
    this.logPut(repo, { lookError: error });
    this.logOpen();
    cx.notify();
  },

  async logRead(run, cx) {
    const lp = this.logPane, at = this.changesPane.cur.id, root = keyOf(at), repo = lp.repoOf.get(root);
    const { filter, limit } = lp.states.get(repo), { worktrees } = lp.looks.get(root), was = this.logFor(root);
    run.still = () => { const now = keyOf(this.changesPane.cur.id) === root && this.logFor(root); return now.print === was.print && now.rest === was.rest; };
    run.lost = () => { lp.read.set(repo, was); this.logPut(repo, { loading: false, error: LOST }); };
    this.logPut(repo, { loading: true });
    cx.notify();
    const { git, pause } = this.logGit(run, at, cx);
    let got;
    try {
      got = { ...(await readLog(git, filter, limitOf(limit), pause, worktrees ?? [])), worktrees };
      // The Branch menu's refs, in the same read and with the same checks. Without them the rows still show.
      Object.assign(got, await readBranches(git, null).then((branches) => ({ branches, branchError: null }), (e) => ({ branches: null, branchError: reason(e) })));
    } catch (e) { got = { error: reason(e) }; }
    if (lp.run !== run) return; // lost: the timer has said so
    if (!this.logOk(run)) return void this.logPut(repo, { loading: false });
    lp.read.set(repo, was);
    this.logPut(repo, got.error ? { loading: false, error: got.error }
      : { loading: false, error: null, data: got, picked: keep(lp.states.get(repo).picked, got.rows) });
    cx.notify();
  },

  // Every second, drawn or not. (abs: the clock can be set back.)
  endLostLog(cx) {
    const lp = this.logPane, { run } = lp;
    if (!run || Math.abs(Date.now() - run.since) <= LOST_MS) return;
    lp.run = null;
    run.dead = true;
    run.lost();
    cx.notify();
  },

  logPut(repo, changes) {
    this.logPane.states.set(repo, { ...(this.logPane.states.get(repo) ?? newState()), ...changes });
  },
};
