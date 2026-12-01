// Changes: which worktree it shows, its reads of Git, and keeping what it shows up to date. Methods of PrReview, which
// changes-view.js adds with its own.
import { exec, watchFolder, window as herdrWindow } from "herdr";
import { READ, parseWorktrees } from "./git-read.js";
import { parseChanges, diffOf, drawnDiff, firstLine } from "./changes-lib.js";

export const ENTRY = "changes"; // a worktree's one entry, where PR review's states have each PR's
const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames"];
const WORKTREES = ["worktree", "list", "--porcelain"];
const LIMIT_MS = 10000, EVERY_MS = 10000, SOON_MS = 150;

// ---- reading ----

const read = ({ repo, machine }, args) => exec("git", [...READ, ...args], { cwd: repo, on: machine, timeout: LIMIT_MS });
const why = (e) => firstLine(e?.message ?? e, "Git couldn't be run");

// What Git answers, with `error` (its own first line, or Herdr's when it can't be run) if it failed.
async function ask(id, args) {
  try {
    const r = await read(id, args);
    return r.code === 0 ? r : { ...r, error: firstLine(r.stderr, `Git stopped with code ${r.code}`) };
  } catch (e) { return { error: why(e) }; }
}

// The worktree a folder is in: { root, machine }, { none } outside any repo, or { error }.
async function topOf({ dir, machine }) {
  const r = await ask({ repo: dir, machine }, ["rev-parse", "--show-toplevel"]);
  if (!r.error) return { root: r.stdout.replace(/\n$/, ""), machine };
  return /not a git repository/i.test(r.stderr ?? "") ? { none: "This folder isn't a git repository." } : { error: r.error };
}

// ---- a worktree's state ----

const keyOf = (machine, path) => JSON.stringify([machine ?? null, path]);
export const baseName = (path) => path.split("/").filter(Boolean).pop() ?? path;
export const oneLine = (path) => path.replace(/[\x00-\x1f\x7f]/g, (ch) => JSON.stringify(ch).slice(1, -1));
const blank = (letter) => ({ status: { A: "added", D: "deleted" }[letter] ?? "modified", rows: [], binary: false, additions: 0, deletions: 0,
  colsAt: null, text: null, say: null, error: null });
// A listed file: `file` is its path exactly, `path` is that as it's shown.
const listedFile = ({ path, letter, untracked }) => ({ file: path, path: oneLine(path), letter, untracked, ...blank(letter) });

// The fields diff-view.js reads, and Changes' own. info: jump() needs it set. sel: lines can't be selected here.
const worktreeState = ({ root, machine }) => ({
  id: { repo: root, machine }, name: baseName(root), info: {}, entry: ENTRY, level: "list", scroll: {},
  get sel() { return null; }, set sel(_lines) {},
  diffs: new Map([[ENTRY, { files: [], order: [], fi: -1 }]]),
  read: false, error: null, oid: null, branch: null, limited: false, worktrees: [], mainTree: null, treesError: null,
  showing: null, // { file }: the pick whose diff is kept; each pick is its own
  lanes: { list: { busy: false, again: false }, file: { busy: false, again: false } },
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
  Object.assign(d, { fi, order: files.map((_, i) => i),
    files: files.map((f) => (f.path === was?.file ? { ...was, letter: f.letter, untracked: f.untracked } : listedFile(f))) });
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
  // Reads it again, for Refresh and Try again.
  refreshChanges(cx) {
    const c = this.changesPane;
    if (c.home?.error) c.folder = null; // asks about the pane's folder again
    this.syncChanges(cx);
    this.readChanges("list", cx);
  },

  // Shows that worktree until the focused pane moves to another repo or worktree. It only sets which one shows.
  openChanges(_s, { root, machine }, cx) {
    this.changesPane.pin = { root, machine: machine ?? null, from: this.focusInfo() };
    this.setWorktree(cx);
  },

  // ---- keeping it up to date ----

  // Drawn: its tab is chosen, the panel shows it, with no window over it (yields), in a Herdr window that's in sight.
  changesLive() { return Boolean(this.changesOn) && this.shown() && !this.yields() && herdrWindow()?.visible !== false; },

  // Called by each draw, every second, and when the worktree changes: while Changes isn't drawn, nothing runs. A visit
  // is one stay on one worktree: an answer asked for in another is dropped.
  syncChanges(cx) {
    const c = this.changesPane;
    if (!this.changesLive()) return this.endVisit();
    this.followFocus(cx);
    if ((c.visit?.s ?? null) !== c.cur) {
      this.endVisit();
      if (c.cur) this.startVisit(cx);
    } else if (!c.visit) return;
    else if (Date.now() >= c.visit.due) this.readChanges("list", cx);
  },

  startVisit(cx) {
    const c = this.changesPane;
    if (c.asking && !c.pin) return; // the pane moved while it was hidden: this may not be its worktree
    c.visit = { s: c.cur, due: 0, soon: false, watch: null };
    if (c.cur.id.machine == null) this.watchVisit(c.visit, cx); // before the read, so no change falls between them
    this.readChanges("list", cx);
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
        while (c.visit === visit) {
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

  // Asks which worktree the focused pane is in, once each time its folder changes. A pin ends when that's another one
  // than when it was set.
  followFocus(cx) {
    const c = this.changesPane, f = this.focusInfo(), folder = f && keyOf(f.machine, f.dir);
    if (!f || folder === c.folder) return;
    Object.assign(c, { folder, asking: true });
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host calls started before a copy's first frame never resolve
      const pin = c.pin, [home, was] = await Promise.all([topOf(f), pin?.from ? topOf(pin.from) : {}]);
      if (c.folder !== folder) return;
      const moved = home.root && keyOf(home.machine, home.root) !== keyOf(was.machine, was.root);
      Object.assign(c, { home, asking: false, pin: pin && c.pin === pin && moved ? null : c.pin });
      this.setWorktree(cx);
    });
  },

  // Shows the chosen worktree, or else the focused pane's.
  setWorktree(cx) {
    const c = this.changesPane, to = c.pin ?? c.home, key = to?.root ? keyOf(to.machine, to.root) : null;
    if (key && !c.states.has(key)) c.states.set(key, worktreeState(to));
    const cur = key ? c.states.get(key) : null;
    if (cur !== c.cur) {
      this.dropFind();
      Object.assign(c, { cur, bar: null, picking: false });
    }
    this.syncChanges(cx);
    if (this.changesLive()) cx.notify();
  },

  // Find ends though nobody closed it. Its box lets go of the keyboard if it has it (else blur() does nothing), and the
  // view doesn't take it: it may be in a terminal.
  dropFind() {
    const c = this.changesPane;
    if (c.finding) c.findQ.blur();
    Object.assign(c, { finding: false, findHit: null, inFind: false, typing: false });
  },

  // Reads the "list" or the picked "file". In a worktree, each has at most one read running and one waiting.
  readChanges(kind, cx) {
    const c = this.changesPane, { visit } = c, lane = visit?.s.lanes[kind];
    if (!visit) return;
    if (kind === "list") visit.due = Date.now() + EVERY_MS;
    if (lane.busy) return void (lane.again = true);
    Object.assign(lane, { busy: true, again: false });
    cx.spawn(async (cx) => {
      try { await (kind === "list" ? this.readList(visit, cx) : this.readPicked(visit)); } finally { lane.busy = false; }
      if (lane.again && c.visit?.s === visit.s) this.readChanges(kind, cx);
      if (c.visit === visit) cx.notify();
    });
  },

  async readList(visit, cx) {
    const c = this.changesPane, { s } = visit;
    const [status, trees] = await Promise.all([ask(s.id, STATUS), ask(s.id, WORKTREES)]);
    if (c.visit !== visit) return;
    Object.assign(s, { error: status.error ?? null, treesError: trees.error ?? null });
    if (!trees.error) {
      const found = parseWorktrees(trees.stdout);
      Object.assign(s, { mainTree: found[0]?.path ?? null, worktrees: found.filter((w) => !w.bare && !w.prunable) });
    }
    if (status.error) return;
    relist(s, parseChanges(status.stdout));
    if (!picked(c, s)) this.dropFind();
    if (!this.showPicked(cx) && s.showing) this.readChanges("file", cx);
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

  async readPicked(visit) {
    const c = this.changesPane, { s } = visit, f = picked(c, s), { showing } = s;
    if (!f) return;
    const of = { ...f, path: f.file }, plan = diffOf(of, s.oid);
    let got = plan;
    try {
      if (!plan.say) {
        const answer = await read(s.id, plan.args), drawn = drawnDiff(of, plan, answer);
        got = drawn.say ? drawn : { ...drawn, text: answer.stdout };
      }
    } catch (e) { got = { error: why(e) }; }
    if (c.visit === visit && s.showing === showing) putDiff(s.diffs.get(ENTRY), f.file, got);
  },
};
