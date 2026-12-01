// Changes: what a worktree hasn't committed, read-only. Its files, and the picked one's diff. They're methods of
// PrReview, which main.js adds. Nothing here writes to Git: every command goes through read().
//
// The diff is drawn by diff-view.js, whose methods, and the handlers they leave in what they draw, keep find, the
// scrollbars, sizes and more on `this`. Here they're called on this.changesPane instead: an object that inherits from
// the view, with its own copy of everything they write, so PR review's never changes (initChanges).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle, Scrollbar, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { agents, exec, panes, watchFolder, window as herdrWindow } from "herdr";
import { READ, parseWorktrees } from "./git-read.js";
import { parseChanges, agentsIn, diffOf, drawnDiff, firstLine } from "./changes-lib.js";
import { icon, NARROW } from "./ui.js";

const ENTRY = "changes"; // a worktree's one entry, where PR review's states have each PR's
const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames"];
const WORKTREES = ["worktree", "list", "--porcelain"];
const LIMIT_MS = 10000, EVERY_MS = 10000, SOON_MS = 150, CHECK_MS = 1000;
const LIST_W = 330, ROW_H = 30;
const WORD = { A: "Added", D: "Deleted", M: "Modified", U: "Conflict" };
const INK = { A: "done", D: "idle", M: "working", U: "blocked" }; // the theme's status colours
const URGENT = { blocked: "Needs you", working: "Working", done: "Done" }; // the most urgent first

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
const baseName = (path) => path.split("/").filter(Boolean).pop() ?? path;
const oneLine = (path) => path.replace(/[\x00-\x1f\x7f]/g, (ch) => JSON.stringify(ch).slice(1, -1));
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
const picked = (c, s) => { const d = s.diffs.get(ENTRY); return c.narrow && s.level !== "diff" ? undefined : d.files[d.fi]; };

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

// ---- drawing ----

// An agent's state, as the sidebar marks it.
const mark = (t, state) => (state === "blocked" ? div().size(7).rounded(4).flex_none().bg(t.blocked)
  : svg(`mods/workspace-chrome/${state === "working" ? "spinner" : "check"}.svg`).size(12).flex_none().text_color(t[state]));
const statusLetter = (t, f) => div().w(14).flex_none().text_size(12).font_semibold().text_color(t[INK[f.letter]]).child(f.letter);

// No handlers: Herdr refuses them in a virtual list's rows (the list has on_item_click).
function listRow(t, f, on) {
  const at = f.path.replace(/\/$/, "").lastIndexOf("/"), folder = f.path.slice(0, Math.max(0, at));
  return h_flex().id(`change-${f.file}`).w_full().h(ROW_H).flex_none().px(16).gap(8).items_center().cursor_pointer()
    .tooltip(`${f.path}\n${WORD[f.letter]}${f.untracked ? ", not tracked" : ""}`)
    .when(on, (el) => el.bg(t.selected)).hover((x) => x.bg(on ? t.selected : t.hover))
    .child(statusLetter(t, f))
    .when(f.letter === "U", (el) => el.child(div().flex_none().text_size(11).text_color(t.blocked).child(WORD.U)))
    .child(div().min_w(0).truncate().child(f.path.slice(at + 1)))
    .when(Boolean(folder), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(folder)));
}

export const changesView = {
  // Once, in init(). Each field diff-view.js's methods write on `this` has a copy here (heights and expanded are only for
  // comments, which Changes never has). In a list with no PR list beside it, 760 px has room for the diff too (side).
  initChanges(cx) {
    const view = this, findQ = InputState.new({ placeholder: "Find in this file" });
    const c = (this.changesPane = Object.assign(Object.create(view), {
      cur: null, finding: false, findQ, findHit: null, findMemo: null, findEvery: false, inFind: false, typing: false,
      marks: null, hx: 0, codeW: undefined, diffW: undefined, diffH: undefined, bar: null, reveal: false, dragging: false,
      narrow: false, railOpen: false, treeScroll: VirtualListScrollHandle.new(),
      // Changes' own. home: the focused pane's worktree (topOf), from its folder; asking: not known yet. pin: a chosen
      // worktree. visit: the shown worktree while it's kept up to date. picking: the worktree picker is open.
      states: new Map(), folder: null, asking: false, home: null, pin: null, visit: null, picking: false, pickAt: 0, pickScroll: ScrollHandle.new(),
      // expand() would ask the forge for an uncommitted file's lines, or the branch being compared: no hidden lines here.
      canExpand: () => false,
      // Only the picked file is read, so there's no "All files" (the conversation's find has none either).
      findBar(t, d) { return view.findBar.call(this, t, { ...d, pane: "talk" }); },
      line(...args) { return view.line.apply(this, args).cursor_default(); },
      stepFile(s, d, by) {
        const fi = d.fi < 0 ? 0 : Math.max(0, Math.min(d.fi + by, d.files.length - 1));
        if (fi === d.fi) return;
        d.fi = fi;
        s.scroll[ENTRY] = 0;
        if (!this.narrow) s.level = "diff"; // made narrow, it still shows
        this.treeScroll.scroll_to_item(fi);
      },
    }));
    findQ.on("focus", () => { c.typing = c.inFind = true; });
    findQ.on("blur", () => { c.typing = c.inFind = false; });
    findQ.on("change", (_e, cx) => { c.jump(0); cx.notify(); });
    findQ.on("submit", (e, cx) => { c.jump(e?.shift ? -1 : 1); cx.notify(); });
    cx.timer.every(CHECK_MS, (cx) => this.syncChanges(cx));
  },

  // Its tab is chosen, or another is.
  showChanges(on, cx) { this.changesOn = on; this.syncChanges(cx); },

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

  // ---- keys ----

  // A key pressed while Changes shows. Returns whether it's one of its own, and done; the rest are for whoever's next.
  changesKey(e, cx) {
    const used = this.changesPane.picking ? this.worktreeKey(e.key, cx) : this.fileKey(e);
    if (used) { cx.stop_propagation(); cx.notify(); }
    return used;
  },

  fileKey({ key, modifiers }) {
    const c = this.changesPane, s = c.cur, d = s?.diffs.get(ENTRY), file = s && picked(c, s);
    if (key === "f" && modifiers.platform && file) c.openFind(s);
    else if (key === "escape" && c.finding) c.closeFind();
    else if (key === "escape" && c.narrow && file) this.backToFiles();
    else if (c.typing || !d?.files.length) return false; // the find box's own keys
    else if (key === "up" || key === "down") c.stepFile(s, d, key === "down" ? 1 : -1);
    else if (key === "enter" && c.narrow && !file) c.pickFile(s, d, Math.max(0, d.fi));
    else return false;
    return true;
  },

  backToFiles() {
    const c = this.changesPane;
    c.cur.level = "list";
    if (c.finding) c.closeFind();
  },

  worktreeKey(key, cx) {
    const c = this.changesPane, { worktrees } = c.cur, n = worktrees.length;
    if (key === "escape") c.picking = false;
    else if (key === "enter" && n) this.pickWorktree(worktrees[Math.min(c.pickAt, n - 1)], cx);
    else if ((key === "up" || key === "down") && n) {
      c.pickAt = (Math.min(c.pickAt, n - 1) + (key === "down" ? 1 : n - 1)) % n;
      c.pickScroll.scroll_to_item(c.pickAt);
    } else return false;
    return true;
  },

  toggleWorktrees(cx) {
    const c = this.changesPane, { id, worktrees } = c.cur;
    c.picking = !c.picking;
    if (!c.picking) return;
    if (c.finding) c.closeFind();
    c.pickAt = Math.max(0, worktrees.findIndex((w) => w.path === id.repo));
    this.handle.focus(); // for its keys
    this.readChanges("list", cx); // the worktrees there are now
  },

  pickWorktree({ path }, cx) {
    const c = this.changesPane;
    c.picking = false;
    this.openChanges(c.cur, { root: path, machine: c.cur.id.machine }, cx);
  },

  // ---- drawing ----

  // All of Changes, for under the panel's or the window's header. A drag on a scrollbar follows the pointer anywhere.
  drawChanges(t, cx) {
    const c = this.changesPane;
    c.narrow = (this.width ?? NARROW) < NARROW;
    this.syncChanges(cx);
    const s = c.cur;
    if (!s) return this.noWorktree(t);
    if (c.visit) this.showPicked(cx);
    const f = picked(c, s), error = s.read && (s.error ?? (f && (f.say ?? f.text) != null ? f.error : null));
    return v_flex().id("changes").flex_1().min_w(0).h_full()
      .on_window_mouse_move((e, cx) => {
        if (c.bar && e.pressed_button === "left") c.barMove(e, cx);
        else c.bar = null; // let go outside the window
      })
      .on_window_mouse_up("left", () => { c.bar = null; })
      .child(this.changesHead(t, s))
      .when(c.picking, (el) => el.child(this.worktreePicker(t, s)))
      .when(Boolean(error), (el) => el.child(h_flex().flex_none().px(16).py(8).gap(12).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(error)).child(this.tryAgain(t))))
      .child(this.changesBody(t, s));
  },

  tryAgain(t) { return this.button(t, "changes-retry", "Try again", (cx) => this.refreshChanges(cx)); },

  noWorktree(t) {
    const { home, asking } = this.changesPane;
    if (home?.error) return this.quiet(t, home.error, this.tryAgain(t));
    return this.quiet(t, home?.none ?? (asking ? "Loading changes…" : "Focus a terminal in a git repository to see its changes."));
  },

  // The worktree (its name opens the picker) and its branch; then how many files, and who's still working here.
  changesHead(t, s) {
    const c = this.changesPane, { repo, machine } = s.id, n = s.diffs.get(ENTRY).files.length;
    const working = agentsIn(repo, machine, agents(), panes(), s.worktrees.map((w) => w.path)).filter((a) => a.status === "working");
    const who = working.length > 1 ? `${working.length} agents are` : `${working[0]?.program?.name ?? "An agent"} is`;
    const quiet = (text) => div().min_w(0).truncate().text_size(12).text_color(t.muted).child(text);
    return v_flex().flex_none().px(8).py(8).gap(4).border_b(1).border_color(t.border)
      .child(h_flex().min_w(0).gap(8).items_center()
        .child(h_flex().id("changes-worktree").min_w(0).h(26).px(8).gap(6).items_center().rounded(6).cursor_pointer()
          .bg(c.picking ? t.selected : t.raised).hover((x) => x.bg(t.hover)).tooltip(`${oneLine(repo)}\nShow another worktree`)
          .on_click((_e, cx) => { this.toggleWorktrees(cx); cx.notify(); })
          .child(this.treeIcon(t, s, repo))
          .child(div().min_w(0).truncate().font_medium().child(oneLine(s.name)))
          .child(icon("chevron-down").size(12).flex_none().text_color(t.dim)))
        .when(s.read, (el) => el.child(quiet(s.oid ? s.branch ?? "detached HEAD" : "No commits yet"))))
      .when(s.read || working.length > 0, (el) => el.child(h_flex().min_w(0).px(8).gap(12).items_center()
        .when(s.read, (x) => x.child(quiet(s.limited ? "Showing the first 1,000 files" : `${n} file${n === 1 ? "" : "s"}`)))
        .when(working.length > 0, (x) => x.child(h_flex().min_w(0).gap(6).items_center().child(mark(t, "working")).child(quiet(`${who} still working here`))))));
  },

  // As in the sidebar: the repo's own folder, or a worktree linked to it.
  treeIcon(t, s, path) { return icon(!s.mainTree || s.mainTree === path ? "folder-git-2" : "git-branch").size(14).flex_none().text_color(t.dim); },

  worktreePicker(t, s) {
    const c = this.changesPane, all = agents(), where = panes(), tops = s.worktrees.map((w) => w.path);
    const row = (w, i) => {
      const here = agentsIn(w.path, s.id.machine, all, where, tops), state = Object.keys(URGENT).find((k) => here.some((a) => a.status === k));
      return h_flex().id(`changes-worktree-${i}`).h(ROW_H).mx(6).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer().tooltip(oneLine(w.path))
        .when(i === Math.min(c.pickAt, tops.length - 1), (el) => el.bg(t.selected)).hover((x) => x.bg(t.hover))
        .on_click((_e, cx) => { this.pickWorktree(w, cx); cx.notify(); })
        .child(div().w(12).flex_none().text_size(12).text_color(t.accent).child(w.path === s.id.repo ? "✓" : ""))
        .child(this.treeIcon(t, s, w.path))
        .child(div().min_w(0).truncate().child(oneLine(baseName(w.path))))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(w.branch ?? "detached HEAD"))
        .when(Boolean(state), (el) => el.child(mark(t, state)).child(div().flex_none().text_size(12).text_color(t.muted).child(URGENT[state])));
    };
    const none = s.treesError ?? (tops.length ? null : "Loading worktrees…");
    return v_flex().flex_none().mx(8).mt(8).max_w(480).rounded(8).overflow_hidden().bg(t.surface).border_1().border_color(t.border).shadow_lg()
      .child(v_flex().id("changes-worktrees").max_h(264).py(6).overflow_y_scrollbar().track_scroll(c.pickScroll).children(s.worktrees.map(row)))
      .when(Boolean(none), (el) => el.child(div().px(14).pb(8).text_size(12).text_color(t.muted).child(none)));
  },

  // Wide: the files beside the picked one. Narrow: the files, or the picked one with a way back.
  changesBody(t, s) {
    const c = this.changesPane, d = s.diffs.get(ENTRY), f = picked(c, s);
    if (!s.read) return s.error ? this.quiet(t, s.error, this.tryAgain(t)) : this.quiet(t, "Loading changes…");
    if (!d.files.length) return this.quiet(t, "No changes");
    if (c.narrow && !f) return this.changesList(t, s, d);
    const file = f ? this.changesFile(t, s, d, f) : this.quiet(t, "Pick a file to see its changes.");
    if (!c.narrow) return h_flex().flex_1().min_h(0).child(this.changesList(t, s, d)).child(file);
    return v_flex().flex_1().min_h(0)
      .child(h_flex().h(36).flex_none().px(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(this.iconBtn("changes-back", "chevron-left", "Back to the files  Esc", () => this.backToFiles()))
        .child(statusLetter(t, f)).child(div().text_size(12).text_color(t.muted).child(WORD[f.letter])))
      .child(file);
  },

  changesList(t, s, d) {
    const c = this.changesPane;
    return v_flex().id("changes-list").h_full().min_h(0)
      .when(c.narrow, (el) => el.flex_1().min_w(0)).when(!c.narrow, (el) => el.w(LIST_W).flex_none().border_r(1).border_color(t.border))
      .child(div().relative().flex_1().min_h(0)
        .child(v_virtual_list("changes-files", d.files.length, ROW_H, (i) => d.files[i].file,
          ({ start, end }) => d.files.slice(start, end).map((f, i) => listRow(t, f, start + i === d.fi)))
          .size_full().track_scroll(c.treeScroll)
          .on_item_click((file, cx) => { // named, not numbered: the list may have changed since it was drawn
            const fi = d.files.findIndex((f) => f.file === file);
            if (fi >= 0) c.pickFile(s, d, fi);
            cx.notify();
          }))
        .child(Scrollbar.vertical("changes-files").absolute().inset_0()));
  },

  // The picked file: PR review's header, find and lines, drawn with Changes' own state (c), or what's said instead.
  changesFile(t, s, d, f) {
    const c = this.changesPane;
    const say = f.say ?? (f.text != null ? null : f.error ?? "Loading diff…");
    return v_flex().flex_1().min_w(0).min_h(0).h_full().child(c.fileHead(t, s, d))
      .when(c.finding, (el) => el.child(c.findBar(t, d)))
      .child(say ? this.quiet(t, say, f.error && !f.say ? this.tryAgain(t) : null) : c.diff(t, s, d, c.layout(s, d)));
  },
};
