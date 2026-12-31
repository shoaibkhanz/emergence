// Changes: which worktree it shows, its reads of Git, and keeping what it shows up to date. Methods of PrReview, which
// changes-view.js adds with its own.
//
// It never asks Git to change anything, and does nothing that `git status` and `git diff` wouldn't do in a terminal
// there. READ and SAFE_DIFF say what's turned off. Git may still run filters the person has set up (Git LFS is one),
// new files' clean filter included, which a plain `git status` doesn't run, and download what's missing from a partial
// clone, or from a submodule that is one.
import { exec, focused, watchFolder, window as herdrWindow } from "herdr";
import { READ, parseStatus, parseWorktrees } from "./git-read.js";
import { parseChanges, complete, tooMany, longNames, diffOf, drawnDiff, firstLine, firstWith } from "./changes-lib.js";
import { fileOrder } from "./file-list.js";
import { AT_ONCE, FRAME_MS, LOST } from "./log-live.js";
import { writtenOut } from "./ui.js";
import { folderName } from "./log-lib.js";

export const ENTRY = "changes"; // a worktree's one entry, where PR review's states have each PR's
const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames"];
const WORKTREES = ["worktree", "list", "--porcelain"];
const LIMIT_MS = 10000, LOST_MS = LIMIT_MS + 5000, EVERY_MS = 10000, SOON_MS = 150;
const MAX_TREES = 1000; // worktrees kept: each draw asks which agents are in each
// The other worktrees' changed files, only counted: when Changes shows, its picker opens or on Refresh, then after the
// longer of a minute and 19 times what it took. shortcut: the first 60 worktrees, the rest say nothing; more if someone has more.
const COUNT = ["status", "--porcelain=v2", "-z", "--untracked-files=all"];
const COUNT_MS = 60000, SHARE = 19, MOST_COUNTED = 60;

// ---- reading ----

// Every command starts here, if its read is still wanted (inLane's current). If not, nobody sees what this throws: that
// read's answer is dropped.
async function run(current, { repo, machine }, args) {
  if (!current()) throw new Error("This read isn't wanted any more");
  return exec("git", [...READ, ...args], { cwd: repo, on: machine, timeout: LIMIT_MS });
}

// What was thrown, in words, or else `other`. It can be anything: running out of memory can throw null.
const why = (e, other = "Git couldn't be run") => firstLine([e, e?.message].find((x) => typeof x === "string"), other);

// What Git answers, with `error` (its own first line, or Herdr's when it can't be run) if it failed.
async function ask(current, id, args) {
  try {
    const r = await run(current, id, args);
    return r.code === 0 ? r : { ...r, error: firstLine(r.stderr, `Git stopped with code ${r.code}`) };
  } catch (e) { return { error: why(e) }; }
}

// The worktree a folder is in: { root, machine }, { none } outside any repo, or { error }.
async function topOf(current, { dir, machine }) {
  const r = await ask(current, { repo: dir, machine }, ["rev-parse", "--show-toplevel"]);
  if (!r.error) return { root: r.stdout.replace(/\n$/, ""), machine };
  return /not a git repository/i.test(r.stderr ?? "") ? { none: "This folder isn't a git repository." } : { error: r.error };
}

// ---- a worktree's state ----

const keyOf = (machine, path) => JSON.stringify([machine ?? null, path]);
const blank = (letter) => ({ status: { A: "added", D: "deleted" }[letter] ?? "modified", rows: [], binary: false, additions: 0, deletions: 0,
  colsAt: null, text: null, say: null, error: null });
// A listed file: `file` is its path exactly, `path` is that as it's shown. (A repo inside this one is listed as "folder/".)
const listedFile = ({ path, letter, untracked }) => ({ file: path, path: writtenOut(path.replace(/\/$/, "")), letter, untracked, ...blank(letter) });

// One kind of read, one at a time (inLane). again: another waits. token: the one that's running, since `since`.
export const newLane = () => ({ busy: false, again: false, token: null, since: 0 });

// The fields diff-view.js reads, and Changes' own. info: jump() needs it set. sel: lines can't be selected here.
// Hiding Changes keeps its lanes: a read that's stuck still holds its own.
const worktreeState = ({ root, machine }) => ({
  id: { repo: root, machine }, name: folderName(root), info: {}, entry: ENTRY, level: "list", scroll: {},
  get sel() { return null; }, set sel(_lines) {},
  diffs: new Map([[ENTRY, { files: [], order: [], fi: -1 }]]),
  read: false, error: null, oid: null, branch: null, limited: false, worktrees: [], treesTotal: 0, mainTree: null, treesError: null,
  showing: null, // { file }: the pick whose diff is kept; each pick is its own
  counts: new Map(), countDue: 0, // the other worktrees' changed files by path, and when they're counted again
  lanes: { list: newLane(), file: newLane(), counts: newLane() },
});

// The picked file, if it's drawn: in a narrow view, the list hides it.
export const picked = (c, s) => { const d = s.diffs.get(ENTRY); return c.narrow && s.level !== "diff" ? undefined : d.files[d.fi]; };

// A new list. The picked file keeps its lines until they're read again. If it's gone, the next one is picked.
function relist(s, { oid, branch, limited, files }) {
  const d = s.diffs.get(ENTRY), was = d.files[d.fi], at = new Map(files.map((f, i) => [f.path, i]));
  const next = was && d.files.slice(d.fi).find((f) => at.has(f.file));
  const fi = !was ? -1 : next ? at.get(next.file) : files.length - 1;
  if (was && files[fi]?.path !== was.file) s.scroll[ENTRY] = 0;
  if (!files.length) s.level = "list";
  Object.assign(s, { oid, branch, limited, read: true });
  const listed = files.map((f) => (f.path === was?.file ? { ...was, letter: f.letter, untracked: f.untracked } : listedFile(f)));
  Object.assign(d, { fi, files: listed, order: fileOrder(listed) });
}

// A file's answer. An error keeps what it showed, and the same answer changes nothing, so find keeps its place.
function putDiff(d, file, got) {
  const f = d.files.find((x) => x.file === file);
  if (!f) return; // it's left the list meanwhile
  const next = got.error ? { ...f, error: got.error } : { ...f, ...blank(f.letter), ...got };
  if (f.error === next.error && f.text === next.text && f.say === next.say) return;
  d.files = d.files.map((x) => (x === f ? next : x));
}

export const changesReads = {
  // Reads it again, for Refresh and Try again: the pane's folder too.
  refreshChanges(cx) {
    this.changesPane.folder = null;
    if (this.changesPane.cur) this.changesPane.cur.countDue = 0;
    this.syncChanges(cx);
    this.readChanges("list", cx);
  },

  // Shows that worktree, on Changes' tab. It's set before the tab is picked, so the one before it isn't read.
  openChanges(_s, to, cx) {
    this.pinWorktree(to, cx);
    this.pickTab("changes", cx);
  },

  // Sets which worktree Changes shows, until the focused pane moves to another repo or worktree. It picks no tab.
  pinWorktree({ root, machine }, cx) {
    this.changesPane.pin = { root, machine: machine ?? null, from: this.focusInfo() };
    this.setWorktree(cx);
  },

  // The worktree that goes with ⤢, for the window to pin: one that's pinned here, or was found in the folder the focused
  // pane is in now, or the one that's shown if no pane is focused. Any other may be one the pane has left, and the window
  // would stay on it: it follows the pane instead. A pane whose folder isn't known (a mod's has none) counts as moved.
  worktreeToSend() {
    const c = this.changesPane, f = this.focusInfo(), at = focused();
    const same = f ? keyOf(f.machine, f.dir) === c.homeOf : !at?.pane && !at?.terminal; // a layout's terminal has no pane
    return c.pin || same ? c.cur?.id : null;
  },

  // ---- keeping it up to date ----

  // Another tab that uses the pane's worktree (changesPane.cur) shows, or stops showing. Changes follows it anyway, while
  // it's on. Nothing but the pane's folder is read for this.
  followWorktree(on, cx) { this.followOn = on; this.syncChanges(cx); },

  // Drawn: its tab is chosen, the panel shows it, with no window over it (yields), in a Herdr window that's in sight.
  followLive() { return Boolean(this.changesOn || this.followOn) && this.shown() && !this.yields() && herdrWindow()?.visible !== false; },

  // Asked just before anything starts, and after each wait: whether a tab that follows the worktree is drawn. If none is,
  // the pane's folder is asked about again once one is. The 1 s timer may be up to a second late to notice. Changes'
  // visit ends then too, or once only another tab follows it.
  followMayRun() {
    const live = this.followLive();
    if (!live) this.changesPane.folder = null;
    if (!live || !this.changesOn) this.endVisit();
    return live;
  },

  staysOn(visit) { return this.followMayRun() && this.changesPane.visit === visit; },

  // Called by each draw, every second, and when the worktree changes: while no tab that follows it is drawn, nothing
  // runs, and only Changes has visits. A visit is one stay on one worktree: an answer asked for in another is dropped.
  // One that still isn't ready when its next read is due has lost its wait, so it's started again.
  syncChanges(cx) {
    const c = this.changesPane;
    if (!this.followMayRun()) return;
    this.followFocus(cx);
    if (!this.changesOn) return;
    const due = Date.now() >= c.visit?.due;
    if ((c.visit?.s ?? null) !== c.cur || (due && !c.visit.ready)) {
      this.endVisit();
      if (c.cur) this.startVisit(cx);
    } else if (due) this.readChanges("list", cx);
  },

  startVisit(cx) {
    const c = this.changesPane, newFolder = c.folder !== null && c.folder !== c.homeOf;
    if (newFolder && c.lanes.folder.busy && !c.pin) return; // the pane moved while it was hidden: this may not be its worktree
    const visit = (c.visit = { s: c.cur, due: Date.now() + EVERY_MS, ready: false, soon: false, watch: null });
    cx.spawn(async (cx) => {
      await cx.sleep(FRAME_MS);
      if (!this.staysOn(visit)) return;
      visit.ready = true;
      if (visit.s.id.machine == null) this.watchVisit(visit, cx); // before the read, so no change falls between them
      this.readChanges("list", cx);
    });
  },

  endVisit() {
    const { visit } = this.changesPane;
    this.changesPane.visit = null;
    visit?.watch?.cancel();
  },

  // On this computer only (Herdr can't watch another machine's folders). If it can't watch this one (too many
  // folders), it's still read every 10 s.
  watchVisit(visit, cx) {
    const c = this.changesPane;
    cx.spawn(async (cx) => {
      try {
        while (this.staysOn(visit)) {
          visit.watch = watchFolder(visit.s.id.repo);
          if (!(await visit.watch).length) return; // cancelled
          if (c.visit === visit) this.readSoon(visit, cx);
        }
      } catch { visit.watch = null; }
    });
  },

  // One read for all the changes within 150 ms of the first.
  readSoon(visit, cx) {
    if (visit.soon) return;
    visit.soon = true;
    cx.spawn(async (cx) => {
      await cx.sleep(SOON_MS);
      visit.soon = false;
      if (this.changesPane.visit === visit) this.readChanges("list", cx);
    });
  },

  // Asks which worktree the focused pane is in: when its folder changes, and again (folder is null) on Refresh, on Try
  // again and each time Changes is shown.
  followFocus(cx) {
    const c = this.changesPane, f = this.focusInfo(), folder = f && keyOf(f.machine, f.dir);
    if (!f || folder === c.folder) return;
    c.folder = folder;
    this.checkFolder(cx);
  },

  // While another check waits, this one's answer is old, even for the same folder.
  checkFolder(cx) {
    const c = this.changesPane, { folder } = c, lane = c.lanes.folder;
    if (folder !== null) this.inLane(c, "folder", () => this.followMayRun() && !lane.again, (current, cx) => this.readFolder(folder, current, cx), cx);
  },

  // A pin ends when that's another worktree than when it was set, but only if the folder, or the repo found there, isn't
  // the same as at the last check. Its one or two commands wait their turn while the log's are running (log-live.js
  // gitBusy), and the lane isn't lost while they wait.
  async readFolder(folder, current, cx) {
    const c = this.changesPane, [machine, dir] = JSON.parse(folder), lane = c.lanes.folder, mine = lane.token;
    c.asked = folder;
    await cx.sleep(FRAME_MS);
    const { pin } = c, from = pin?.from, fromHere = !from || keyOf(from.machine, from.dir) === folder;
    mine.wants = fromHere ? 1 : 2;
    while (this.gitBusy() > AT_ONCE) { await cx.sleep(FRAME_MS); if (!current()) return; lane.since = Date.now(); }
    Object.assign(mine, { busy: mine.wants, wants: 0 });
    const here = topOf(current, { dir, machine }), there = !from ? {} : fromHere ? here : topOf(current, from);
    const [home, was] = await Promise.all([here, there]).finally(() => { mine.busy = 0; });
    if (!current()) return;
    if (home.error) return this.showError(c, "folder", home.error, cx);
    const same = c.homeOf === folder && c.home.root === home.root;
    const moved = !same && home.root && keyOf(home.machine, home.root) !== keyOf(was.machine, was.root);
    Object.assign(c, { home, homeOf: folder, pin: pin && c.pin === pin && moved ? null : c.pin });
    this.setWorktree(cx);
  },

  // Shows the chosen worktree, or else the focused pane's.
  setWorktree(cx) {
    const c = this.changesPane, to = c.pin ?? c.home, key = to?.root ? keyOf(to.machine, to.root) : null;
    if (key && !c.states.has(key)) c.states.set(key, worktreeState(to));
    const cur = key ? c.states.get(key) : null;
    if (cur !== c.cur) {
      this.dropFind();
      Object.assign(c, { cur, bar: null, picking: false });
      this.logLeave(); // the log's Go to (log-view.js)
    }
    this.syncChanges(cx);
    if (this.followLive()) cx.notify();
  },

  // Find ends though nobody closed it. Its box lets go of the keyboard if it has it (else blur() does nothing), and the
  // view doesn't take it: it may be in a terminal.
  dropFind() {
    const c = this.changesPane;
    if (c.finding) c.findQ.blur();
    Object.assign(c, { finding: false, findHit: null, inFind: false, typing: false });
  },

  // ---- one read at a time ----

  // Starts a read in its owner's lane (a worktree's "list" or "file", or changesPane's "folder"), or has it wait for the
  // one that's running. Only the lane's current token may change what's shown, end busy or start the one that waits.
  // wanted: what else must be true for a command to start, and for its answer to count.
  inLane(owner, kind, wanted, read, cx) {
    const lane = owner.lanes[kind], token = {}, current = () => lane.token === token && wanted();
    if (lane.busy) return void (lane.again = true);
    Object.assign(lane, { busy: true, again: false, token, since: Date.now() });
    cx.spawn(async (cx) => {
      try { await read(current, cx); }
      catch (e) { if (current()) this.showError(owner, kind, why(e, "Git's answer couldn't be read"), cx); }
      finally { if (lane.token === token) this.freeLane(owner, kind, cx); }
    });
  },

  freeLane(owner, kind, cx) {
    const c = this.changesPane, lane = owner.lanes[kind];
    Object.assign(lane, { busy: false, token: null });
    if (lane.again && owner === c) this.checkFolder(cx);
    else if (lane.again && owner === c.visit?.s) this.readChanges(kind, cx);
    if (this.followLive()) cx.notify();
  },

  // Every second, drawn or not. Herdr ends a command after LIMIT_MS, so a lane that's still busy 5 s later has lost its
  // read: it never answers, or its turn was cut short, which skips `finally` too. (abs: the clock can be set back.)
  endLostReads(cx) {
    const c = this.changesPane;
    for (const owner of [c, ...c.states.values()]) for (const [kind, lane] of Object.entries(owner.lanes)) {
      if (!lane.busy || Math.abs(Date.now() - lane.since) <= LOST_MS) continue;
      this.showError(owner, kind, LOST, cx);
      if (kind === "counts") owner.countDue = Date.now() + COUNT_MS;
      this.freeLane(owner, kind, cx);
    }
  },

  // Says why a read failed, and keeps what was there. The folder's worktree is only kept if it was found in that folder.
  showError(owner, kind, error, cx) {
    const c = this.changesPane;
    if (kind === "list") owner.error = error;
    else if (kind === "folder") {
      Object.assign(c, { home: { ...(c.homeOf === c.asked ? c.home : null), error }, homeOf: c.asked });
      this.setWorktree(cx);
    } else if (kind === "file" && owner.showing) putDiff(owner.diffs.get(ENTRY), owner.showing.file, { error });
  },

  // Reads the "list", the picked "file" or the other worktrees' "counts". Before the visit is ready, nothing: it reads them once it is.
  readChanges(kind, cx) {
    const { visit } = this.changesPane;
    if (!visit?.ready) return;
    if (kind === "list") visit.due = Date.now() + EVERY_MS;
    const read = (current, cx) => this[{ list: "readList", file: "readPicked", counts: "readCounts" }[kind]](visit.s, current, cx);
    this.inLane(visit.s, kind, () => this.staysOn(visit), read, cx);
  },

  async readList(s, current, cx) {
    const [status, trees] = await Promise.all([ask(current, s.id, STATUS), ask(current, s.id, WORKTREES)]);
    if (!current()) return;
    const error = status.error ?? (complete(status.stdout, { nul: true }) && !tooMany(status.stdout) ? null : "Too many changes to show here.");
    const treesError = trees.error ?? (complete(trees.stdout) ? null : "Too many worktrees to show here.");
    Object.assign(s, { error, treesError });
    if (!treesError) {
      const found = parseWorktrees(trees.stdout), kept = found.filter((w) => !w.bare && !w.prunable);
      Object.assign(s, { mainTree: found[0]?.path ?? null, worktrees: firstWith(kept, s.id.repo, MAX_TREES), treesTotal: kept.length });
    }
    if (!treesError && Date.now() >= s.countDue) this.readChanges("counts", cx);
    if (error) return;
    const list = parseChanges(status.stdout);
    if (longNames(list.files)) return void (s.error = "These files' names are too long to show here.");
    relist(s, list);
    if (!picked(this.changesPane, s)) this.dropFind();
    if (!this.showPicked(cx) && s.showing) this.readChanges("file", cx);
  },

  // Four at a time. One that can't be read, or whole, has no count.
  async readCounts(s, current, cx) {
    const began = Date.now(), others = s.worktrees.filter((w) => w.path !== s.id.repo).slice(0, MOST_COUNTED), counts = new Map();
    s.countDue = Infinity;
    try {
      for (let i = 0; i < others.length; i += AT_ONCE) {
        const some = others.slice(i, i + AT_ONCE), got = await Promise.all(some.map((w) => ask(current, { ...s.id, repo: w.path }, COUNT)));
        if (!current()) return;
        s.lanes.counts.since = Date.now(); // each four commands have their own time
        got.forEach((r, j) => {
          if (r.error || !complete(r.stdout, { nul: true }) || tooMany(r.stdout)) return;
          const { changed, fresh, conflicts } = parseStatus(r.stdout);
          counts.set(some[j].path, changed + fresh + conflicts);
        });
      }
      s.counts = counts;
    } finally { s.countDue = Date.now() + Math.max(COUNT_MS, SHARE * (Date.now() - began)); }
  },

  // A file is read once it's picked and drawn. When another one is, its diff is forgotten, so it's never shown out of
  // date. Returns whether it's reading one now.
  showPicked(cx) {
    const c = this.changesPane, { s } = c.visit, d = s.diffs.get(ENTRY), file = picked(c, s)?.file ?? null;
    if (file === (s.showing?.file ?? null)) return false;
    s.showing = file == null ? null : { file };
    d.files = d.files.map((f) => ({ ...f, ...blank(f.letter) }));
    if (file != null) this.readChanges("file", cx);
    return file != null;
  },

  // With no command to wait for, it waits anyway: a draw may have asked for it, and a redraw can't be asked for in one.
  async readPicked(s, current, cx) {
    const f = picked(this.changesPane, s), { showing } = s, of = f && { ...f, path: f.file }, plan = f && diffOf(of, s.oid);
    if (!plan?.args) await cx.sleep(0);
    if (!f) return;
    let got = plan;
    try {
      if (!plan.say) got = drawnDiff(of, plan, await run(current, s.id, plan.args));
    } catch (e) { got = { error: why(e) }; }
    if (current() && s.showing === showing) putDiff(s.diffs.get(ENTRY), f.file, got);
  },
};
