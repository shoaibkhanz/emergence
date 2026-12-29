// Jump (⌘E): your last few sessions, then every space as the sidebar nests them (lib jumpRows), a line a row: a
// repo's main checkout, its worktree spaces under it, then its worktrees nothing has open. A space with one session is
// one row (↵ goes to the session); with more, its sessions sit under it. The session you showed before this one is
// picked (tabs-plus records the order in shared "jump.recent"), so ⌘E ↵ goes back and again comes forth.
// Each session shows what its agent is on (the terminal title it sets) and how long it has been in its state.
// A session waiting for you shows its question in the preview, and with the box empty its choices answer by number.
// Type to filter: every word, anywhere in a row (names, branch, agent, what it's on, its state: "needs you"; its folder
// counts least); matches keep their parents. A branch name nothing has offers a new worktree for it, in your repo.
// ↑/↓ to pick, ↵ to go (a worktree opens as a space), Esc to leave.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { agents, spaces, panes, focused, exec, run, theme, props, shared, setShared, openOverlay, home, nextCommand, layout, readTextFile, writeTextFile, appHome, hc, notify } from "herdr";
import { holdKeyboard, dialogButton } from "./dialog.js";
import { askOf, answer } from "./question.js";
import { jumpRows, rowKey, selected, step } from "./lib.js";
import { parseQuery, SOURCES } from "./query.js";
import { previewOf } from "./preview.js";
import { readCommits, matchCommits, windowed, LIMIT } from "./commits.js";
import { wordsOf } from "./fuzzy.js";
import { findFzf, buildIndex, searchOlder, findById } from "./older.js";
import { READ, SAFE } from "./git-read.js";
import { commitWebUrl } from "./web-url.js";
import { DIR as drawingsDir, WANT, wantRecord } from "./handoff.js";
import { fitWindow } from "./window-fit.js";
import { parseIndex, prepDrawings, matchDrawings, pngOf, pngSize, pictureFit, toRead, drawingOf, withFolder } from "./drawings.js";
import { LIST, listed, eachAtMost } from "./drawing-files.js";
import { showInPanel, openWindow } from "./open.js";
import { tried } from "./tried.js";
import { tilde } from "./tilde.js";

const ago = (ms) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const ROW_H = 34, INDENT = 16, MOVE_TWICE_MS = 80;
const SHOWN_COMMITS = 200; // c: rows drawn: Jump draws every row it has
const SKETCH_W = 216, SKETCH_H = 132; // a drawing's sketch (144 × 88), as the drawings window draws it
const REAL_W = 400, REAL_H = 240, PANE_AROUND = 44, PANE_TEXT_H = 240; // its real PNG (up to 640 px), fitted to the pane: beside the list (gap, margin, padding, border), above its title, lines and what ↵ does
const POPUP = { width: 920, height: 600 }, POPUP_SHARE = { width: 0.92, height: 0.88 }, LIST_SHARE = 0.555; // the list beside the preview (the design's 1.25 : 1)
const alpha = (c, a) => c.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
const STATE_W = 62, TAIL_LINES = 12, READ_AGAIN_MS = 5000; // a waiting agent can ask a second question without a pause // ⌘E: this big, or less of a small window
const ASK_PAUSE_MS = 300, ASK_LOOK_MS = 500, ASK_LOOKS = 10; // a drawing's missing picture: asked for after this pause, looked for 5 s
const READS_AT_ONCE = 6, READ_MAX = 1_000_000; // drawings the index doesn't have yet: read like the window's scan, up to readTextFile's 1 MiB
const MIXED_COMMITS = 3; // commits under the sessions when nothing narrows to one place
const OLDER_PAUSE_MS = 250; // typing paused this long: the older commits are searched (older.js)

const past = (a) => (a === "now" ? a : `${a} ago`);
// A screen or a title is another program's text: no control or direction-changing characters in what's drawn.
const clean = (x) => String(x ?? "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "");
const tailOf = (screen) => clean(screen).trimEnd().split("\n").slice(-TAIL_LINES);
// The waiting session on a row, or null: its agent's address, and a key that changes when it waits anew.
const waitingOn = (r) => {
  const x = r?.kind === "tab" ? r : r?.tab;
  return x?.tb.status === "blocked" && x.asker ? { address: x.asker, key: `${x.asker} ${x.tb.changed_at ?? ""}`, name: x.tb.name } : null;
};
// What ctrl-y and the preview's second button copy: [the button's words, the text], or null.
const copyOf = (r) => {
  if (r?.kind === "commit") return ["Copy ID", r.oid];
  if (r?.kind === "drawing") return ["Copy path", r.file];
  const branch = ["tab", "space", "wt"].includes(r?.kind) ? (r.tab ?? r).branch ?? r.wt?.branch : null;
  return branch ? ["Copy branch", branch] : null;
};
const GO = { tab: "Go to agent", wt: "Open", commit: "Show in Git log", drawing: "Open drawing", new: "Start worktree", more: "Show them" };
const goLabel = (r) => (r.kind === "space" ? (r.tab ? goLabel(r.tab) : "Go to space") : r.kind === "tab" && !r.who ? "Go to session" : GO[r.kind]);

const find = (node, id) => (node?.id === id ? node : node?.children?.map((c) => find(c, id)).find(Boolean) ?? null);
const panelShows = (block) => { const p = find(layout(), "panel"); return !!p && !p.hidden && find(p, "panel-body")?.active === block; };
// A subject as runs of [text, lit], lit: the letters c: matched (commits.js matchCommits).
function runsOf(full, fullLit) {
  const { text: subject, lit } = windowed(full, fullLit), on = new Set(lit), runs = [];
  for (let i = 0; i < subject.length; i++) {
    if (runs.length && runs.at(-1)[1] === on.has(i)) runs.at(-1)[0] += subject[i];
    else runs.push([subject[i], on.has(i)]);
  }
  return runs;
}

// The checkouts of every repo a terminal is in, each repo once, newest commit first, read in parallel:
// { path, branch, machine, repo, key (machine + git common dir: one per repo), main (the repo's own), at (last commit, ms) }.
async function worktrees() {
  const dirs = new Map(panes().filter((p) => p.terminal && p.cwd).map((p) => {
    const machine = spaces().find((s) => s.tabs.some((t) => t.id === p.tab))?.machine ?? null;
    return [`${machine ?? ""}\n${p.cwd}`, { cwd: p.cwd, machine }];
  }));
  const git = (cwd, machine, ...args) => exec("git", args, { cwd, on: machine ?? undefined }).catch(() => ({ code: 1 }));
  const commons = await Promise.all([...dirs.values()].map(async ({ cwd, machine }) => {
    const r = await git(cwd, machine, "rev-parse", "--path-format=absolute", "--git-common-dir");
    return r.code === 0 ? { cwd, machine, key: `${machine ?? ""}\n${r.stdout.trim()}` } : null;
  }));
  const repos = [...new Map(commons.filter(Boolean).map((c) => [c.key, c])).values()];
  const lists = await Promise.all(repos.map(async ({ cwd, machine, key }) => {
    const [list, refs] = await Promise.all([git(cwd, machine, "worktree", "list", "--porcelain"),
      // The option stops Git using a folder that a repo's ordinary files also make a Git folder: its author's config
      // could name a download program, which this would run. Git older than 2.38 isn't protected. Its cost: from inside
      // a real bare repo Git refuses too, so its worktrees stay listed, but with no dates (0), not newest first.
      git(cwd, machine, ...SAFE, "for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads")]);
    if (list.code !== 0) return [];
    const when = new Map((refs.stdout ?? "").trim().split("\n").map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) * 1000 || 0]));
    const out = [];
    let repo = null;
    list.stdout.trim().split(/\n\n+/).forEach((block, n) => {
      const lines = block.split("\n"), path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
      if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) return;
      repo ??= path.split("/").pop();
      const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
      out.push({ path, machine, repo, key, branch, main: n === 0, at: when.get(branch) ?? 0 }); // git lists the main checkout first
    });
    return out;
  }));
  return lists.flat().sort((a, b) => b.at - a.at);
}

export default class Jump extends View {
  init(_props, cx) {
    this.input = InputState.new({ placeholder: "An agent, branch, commit or drawing" });
    this.input.on("change", (_e, cx) => { this.sel = null; cx.notify(); });
    this.input.on("submit", (e, cx) => { const l = this.list(); this.go(l.rows[selected(l, this.sel)], cx, e?.secondary === true); }); // ⌘↵: in a window
    this.dialog = holdKeyboard(cx, () => this.input.focus()); // the keyboard goes back where it was when this closes
    tried("jump");
    this.sel = null; // the highlighted row's key (lib rowKey), from ↑/↓; null: jumpRows' pick
    this.scrolled = null; // the row last scrolled to
    this.expanded = new Set(); // repos whose unopened worktrees are all shown ("N more" ↵)
    this.wts = [];
    this.commits = null; // c:'s one read (readOnce): null until c: is typed, then { reading } | { top, commits, machine, remote } | { error }
    this.older = null; // past the newest LIMIT (older.js): null (none, or fewer), { building } | { file, fzf, run } | { error }
    this.olderHits = null; // the last search: { text, commits } | { text, error }
    this.olderRun = null; // the text being searched, one at a time; null: none
    this.scroll = ScrollHandle.new();
    this.asks = new Map(); // waitingOn's key -> { ask, tail } off its screen; read only for the row you're on
    this.reading = new Set();
    this.looking = null; // the waiting session picked, or null
    this.drawn = null; // { key, ask }: the question in the preview now, which the number keys answer
    this.sending = null; // the key being answered
    this.wrong = null; // { key, text }: why the last answer didn't go
    this.closed = false;
    cx.timer.every(READ_AGAIN_MS, (cx) => { if (this.looking && !this.closed && !this.sending) this.read(this.looking, cx); });
    cx.spawn(async (cx) => { await cx.sleep(16); this.wts = await worktrees(); cx.notify(); }); // host calls before the first frame never resolve
    // keys.json "mod:jump" sends ctrl-j/k here as jump:down / jump:up, where the global pane.go would take them first
    cx.spawn(async (cx) => { for (let c; (c = await nextCommand()) != null;) this.command(c, cx); }); // Herdr always answers a command; nothing (a test's stand-in) ends it
  }

  // A search left in the box is kept for ctrl-r ("jump.last"), with the row it was on.
  async close() {
    const query = this.input.value();
    if (query.trim()) setShared("jump.last", { query, sel: this.sel });
    this.closed = true;
    this.dialog.closed();
  }

  // keys.json "mod:jump": ctrl-j/k as jump.down/up. One press may also reach on_key_down: within MOVE_TWICE_MS of the
  // same move from there, it's that press again.
  command(c, cx) {
    const by = c === "down" ? 1 : c === "up" ? -1 : 0;
    if (!by || (this.keyed?.by === by && Date.now() - this.keyed.at < MOVE_TWICE_MS)) return;
    this.commanded = { by, at: Date.now() };
    this.move(by, cx);
  }

  // ↓/↑ and ctrl-j/k: the next row that goes somewhere (lib step), wrapping.
  move(by, cx) {
    const { rows, pick } = this.list(), at = selected({ rows, pick }, this.sel);
    if (rows.length) this.sel = rowKey(rows[step(rows, at, by)]);
    cx.notify();
  }

  // ctrl-r: the last search and its row, as they were when Jump last closed. set_value doesn't fire "change".
  restore(cx) {
    const last = shared("jump.last");
    if (!last?.query) return;
    this.input.set_value(last.query); // the cursor after it, so typing goes on; set_value doesn't fire "change"
    this.input.set_selected_range({ start: last.query.length, end: last.query.length });
    this.sel = last.sel ?? null;
    cx.notify();
  }

  // The sessions (a tab each, in space order), then the list (lib jumpRows) and the row ↵ goes to first. "s:"
  // (query.js) searches what Jump has always shown.
  list() {
    const q = parseQuery(this.input.value());
    if (q.source === "c") return this.commitList(q.text);
    if (q.source === "d") return this.drawingList(q.text);
    if (q.source === null && q.text.trim()) { // typed, no prefix: the sessions, then a few commits under them
      const l = this.sessionList(q.text), rows = [...l.rows, ...this.someCommits(q.text), ...this.someDrawings(q.text)];
      const none = !l.rows[l.pick] || ["label", "repo"].includes(l.rows[l.pick].kind); // no session to go to: the first commit or drawing
      return { ...l, rows, pick: none ? Math.max(0, rows.findIndex((r) => r.kind === "commit" || r.kind === "drawing")) : l.pick };
    }
    return this.sessionList(q.text);
  }

  sessionList(text) {
    const all = panes(), ags = agents(), here = focused()?.tab, sp = spaces();
    const tabs = sp.flatMap((s) => s.tabs.map((tb) => {
      const p = all.find((x) => x.tab === tb.id && x.terminal && x.cwd), mine = ags.filter((a) => a.tab === tb.id);
      const lead = mine.find((a) => a.status === tb.status) ?? mine[0]; // the agent the tab's state is from
      return { kind: "tab", s, tb, asker: mine.find((a) => a.status === "blocked")?.address, cwd: p?.cwd, branch: p?.branch, program: (lead ?? p)?.program, on: lead?.title, here: tb.id === here,
        state: tb.status, who: [...new Set(mine.map((a) => a.program?.name ?? "agent"))].join(" · ") };
    }));
    return jumpRows({ spaces: sp, tabs, wts: this.wts, recent: shared("jump.recent") ?? [], query: text, expanded: this.expanded,
      archived: new Set(Object.keys(shared("spaces.archived") ?? {})) });
  }

  // Typed with no prefix: the best MIXED_COMMITS of the newest list, under a heading, then how to see them all.
  someCommits(text) {
    const c = this.commits, hits = c?.commits?.length ? matchCommits(c.commits, text) : [];
    if (!hits.length) return [];
    const rows = hits.slice(0, MIXED_COMMITS).map(({ commit, lit }) => ({ ...commit, kind: "commit", lit, top: c.top, machine: c.machine, depth: 0 }));
    return [{ kind: "label", text: "Commits" }, ...rows, ...(hits.length > MIXED_COMMITS ? [{ kind: "label", text: `c: shows all ${hits.length}` }] : [])];
  }

  // Typed with no prefix: the best MIXED_COMMITS drawings, under a heading, then how to see them all.
  someDrawings(text) {
    const hits = this.drawings?.drawings?.length ? matchDrawings(this.drawings.drawings, text) : [];
    if (!hits.length) return [];
    const rows = hits.slice(0, MIXED_COMMITS).map(({ drawing, lit, found }) => ({ ...drawing, kind: "drawing", lit, found, depth: 0 }));
    return [{ kind: "label", text: "Drawings" }, ...rows, ...(hits.length > MIXED_COMMITS ? [{ kind: "label", text: `d: shows all ${hits.length}` }] : [])];
  }

  // The drawings, read once: the first time d:, or text with no prefix, is typed (render calls this). Excalidraw's
  // index, then the folder's listing; drawings the index doesn't have as they are now are read here, READS_AT_ONCE at a
  // time, each up to readTextFile's 1 MiB (a bigger one, with pasted images, by its name until the window reads it).
  readDrawingsOnce(cx) {
    const q = parseQuery(this.input.value());
    if (this.drawings || !(q.source === "d" || (q.source === null && q.text.trim()))) return;
    this.drawings = { reading: true };
    cx.spawn(async (cx) => {
      const dir = drawingsDir(appHome()), readText = async (path) => { try { return await readTextFile(path); } catch { return null; } };
      const parsed = parseIndex(await readText(`${dir}/index.json`), dir);
      const ls = await exec("sh", ["-c", LIST, "sh", dir]).catch(() => null), listing = ls?.code === 0 ? listed(ls.stdout) : null;
      const fresh = [];
      await eachAtMost(listing ? toRead(parsed, listing) : [], READS_AT_ONCE, async (f) => {
        fresh.push(drawingOf(f, f.size <= READ_MAX ? await readText(`${dir}/${f.name}`) : null, dir));
      });
      const got = withFolder(parsed, listing, fresh);
      prepDrawings(got.drawings);
      const pngs = got.drawings.length ? await exec("ls", ["-1", `${dir}/.previews`]).catch(() => null) : null;
      this.pngs = pngs?.code === 0 ? pngs.stdout.split("\n").filter(Boolean) : []; // the real previews (pngOf)
      this.drawings = got;
      cx.notify();
    });
  }

  // A drawing's real preview: its PNG (pngOf) and size (read from the file's header the first time it's shown, so
  // render never waits); null until then, or with none, and the preview shows the sketch.
  realOf(r, cx) {
    const file = r?.kind === "drawing" && this.pngs ? pngOf(this.pngs, r) : null;
    this.shown = r?.kind === "drawing" ? `${r.name}|${r.sum}` : null;
    if (!file) { if (this.shown && r.sum && this.pngs) this.askPicture(r, cx); return null; }
    this.sizes ??= new Map();
    const got = this.sizes.get(file);
    if (got !== undefined) return typeof got === "object" ? { file, ...got } : null;
    this.sizes.set(file, "reading");
    cx.spawn(async (cx) => {
      const od = await exec("od", ["-An", "-tu1", "-N24", `${appHome()}/${file}`]).catch(() => null);
      this.sizes.set(file, (od?.code === 0 && pngSize(od.stdout)) || "none");
      cx.notify();
    });
    return null;
  }

  // No picture for this version yet (made by an agent, or edited since the drawings window drew it): once it's been
  // shown ASK_PAUSE_MS, ask Excalidraw for one (handoff.js WANT), once per version, and look for it a few times.
  askPicture({ name, sum }, cx) {
    const key = `${name}|${sum}`;
    if ((this.asked ??= new Set()).has(key)) return;
    this.asked.add(key);
    cx.timer.after(ASK_PAUSE_MS, (cx) => {
      if (this.shown !== key) return this.asked.delete(key); // moved on: ask again if it comes back
      cx.spawn((cx) => this.fetchPicture(name, sum, cx));
    });
  }
  // The ask itself (want.json), then a look for the picture every ASK_LOOK_MS, ASK_LOOKS times.
  async fetchPicture(name, sum, cx) {
    const dir = drawingsDir(appHome());
    const path = WANT(appHome()), was = await readTextFile(path).catch(() => null); // over what's there only, as open.js does
    await writeTextFile(path, wantRecord(name, sum), was ?? null).catch(() => {});
    for (let i = 0; i < ASK_LOOKS; i++) {
      await cx.sleep(ASK_LOOK_MS);
      const ls = await exec("ls", ["-1", `${dir}/.previews`]).catch(() => null), names = ls?.code === 0 ? ls.stdout.split("\n").filter(Boolean) : null;
      if (names && pngOf(names, { name, sum })) { this.pngs = names; return cx.notify(); }
    }
    this.asked.delete(`${name}|${sum}`); // never came (another ask replaced it, or no panel yet): ask again next time
  }

  // d:'s list: the matches (drawings.js), at most SHOWN_COMMITS; else one line saying why there are none.
  drawingList(text) {
    const d = this.drawings, say = (line) => ({ rows: [{ kind: "label", text: line }], pick: 0, shown: 0, total: 0, noun: "drawings" });
    if (!d || d.reading) return say("Reading drawings…");
    if (!d.drawings.length) return say("No drawings yet");
    const hits = matchDrawings(d.drawings, text);
    const rows = hits.slice(0, SHOWN_COMMITS).map(({ drawing, lit, found }) => ({ ...drawing, kind: "drawing", lit, found, depth: 0 }));
    return { rows, pick: Math.max(0, rows.findIndex((r) => r.kind === "drawing")), shown: hits.length, total: d.drawings.length, noun: "drawings" };
  }

  // The focused repo's commits, and origin's address for ⌘O, read once: the first time c:, or text with no prefix,
  // is typed (render calls this).
  readOnce(cx) {
    const q = parseQuery(this.input.value());
    if (this.commits || !(q.source === "c" || (q.source === null && q.text.trim()))) return;
    const f = focused(), machine = spaces().find((s) => s.id === f?.space)?.machine ?? null;
    const cwd = f?.cwd ?? panes().find((p) => p.tab === f?.tab && p.terminal && p.cwd)?.cwd; // a panel has the keyboard: the tab's terminal
    if (!cwd) { this.commits = { error: "No repo here" }; return; }
    this.commits = { reading: true };
    const git = (args, cwd) => exec("git", [...READ, ...args], { cwd, on: machine ?? undefined }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    cx.spawn(async (cx) => {
      const [got, origin] = await Promise.all([readCommits(git, cwd).catch(() => ({ error: "Git couldn't read the log" })), git(["remote", "get-url", "origin"], cwd)]);
      this.commits = { ...got, machine, remote: origin.code === 0 ? origin.stdout.trim() : null };
      cx.notify();
      if (got.more && parseQuery(this.input.value()).source === "c") await this.buildOlder(got, machine, cx);
    });
  }

  // c: only, never a plain search: the whole history's file, when c: is typed after the read (render calls this).
  buildOlderOnce(cx) {
    const c = this.commits;
    if (this.older || !c?.more || parseQuery(this.input.value()).source !== "c") return;
    this.older = { building: true };
    cx.spawn((cx) => this.buildOlder(c, c.machine, cx));
  }

  // The newest list is full, so there may be more: the whole history's file, in the background (older.js).
  async buildOlder({ top, head, heads }, machine, cx) {
    this.older = { building: true };
    cx.notify();
    // exec's own 30 s limit: a longer timeout gets the whole view "interrupted" in Herdr (seen live, 2026-12-08)
    const run = (cmd, args) => exec(cmd, args, { cwd: top, on: machine ?? undefined });
    const fzf = await findFzf(run), built = await buildIndex(run, { top, head, heads, fzf });
    this.older = built.error ? { error: built.error } : { file: built.file, fzf, run };
    cx.notify();
  }

  // Once typing has paused, the older commits for what's typed (render calls this). One search at a time: when it ends,
  // the next draw searches the text typed by then, and an answer for other text is never shown (olderRows).
  searchOlderSoon(cx) {
    const o = this.older, q = parseQuery(this.input.value()), text = q.text.trim();
    if (!o?.file || q.source !== "c" || this.olderRun != null || !wordsOf(text).length || this.olderHits?.text === text) return;
    this.olderRun = text;
    cx.spawn(async (cx) => {
      await cx.sleep(OLDER_PAUSE_MS);
      if (parseQuery(this.input.value()).text.trim() === text) {
        const recent = new Set(this.commits.commits.map((c) => c.oid));
        const [one, got] = await Promise.all([findById(o.run, text), searchOlder(o.run, { file: o.file, fzf: o.fzf, typed: text, recent })]);
        const byId = one && !recent.has(one.oid) && !got.commits?.some((c) => c.oid === one.oid) ? [one] : [];
        this.olderHits = got.error && !byId.length ? { text, error: got.error } : { text, commits: [...byId, ...(got.commits ?? [])], more: got.more === true };
      }
      this.olderRun = null;
      cx.notify();
    });
  }

  // The "Older commits" heading and its rows, or one line saying where it's at; none while there's nothing to search.
  olderRows(text) {
    const o = this.older, h = this.olderHits, t = text.trim(), say = (line) => [{ kind: "label", text: "Older commits" }, { kind: "label", text: line }];
    if (!o || !wordsOf(t).length) return [];
    if (o.error || o.building) return say(o.error ?? "Reading older commits…");
    if (h?.text !== t) return say("Searching older commits…");
    const more = h.more ? [{ kind: "label", text: "More may match: type more" }] : []; // older.js stopped at its line cap
    if (h.error || (!h.commits.length && !more.length)) return say(h.error ?? "No older commits match");
    const { top, machine } = this.commits;
    return [{ kind: "label", text: "Older commits" }, ...h.commits.map((c) => ({ ...c, kind: "commit", older: true, top, machine, depth: 0 })), ...more];
  }

  // c:'s list: the matches (commits.js), at most SHOWN_COMMITS; else one line saying why there are none.
  commitList(text) {
    const c = this.commits, say = (line) => ({ rows: [{ kind: "label", text: line }], pick: 0, shown: 0, total: 0, noun: "commits" });
    if (!c || c.reading) return say("Reading commits…");
    if (c.error) return say(c.error);
    if (!c.commits.length) return say("No commits yet");
    const hits = matchCommits(c.commits, text);
    const rows = hits.slice(0, SHOWN_COMMITS).map(({ commit, lit }) => ({ ...commit, kind: "commit", lit, top: c.top, machine: c.machine, depth: 0 }));
    if (hits.length > SHOWN_COMMITS) rows.push({ kind: "label", text: `${hits.length - SHOWN_COMMITS} more: keep typing` });
    const all = [...rows, ...this.olderRows(text)];
    return { rows: all, pick: Math.max(0, all.findIndex((r) => r.kind === "commit")), shown: hits.length, total: c.commits.length, noun: "commits" };
  }

  // A waiting agent's screen: its question and the last lines.
  read(w, cx) {
    if (this.reading.has(w.key)) return;
    this.reading.add(w.key);
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host calls before the first frame never resolve
      let screen = null;
      try { const r = await hc(["read", w.address]); if (r.code === 0) screen = r.stdout; } catch {} // the preview says what it knows
      this.reading.delete(w.key);
      this.asks.set(w.key, { ask: screen === null ? null : askOf(screen), tail: screen === null ? [] : tailOf(screen) });
      cx.notify();
    });
  }

  // The choice numbered n (from 0) of the question shown, answered in the agent's own terminal (shared/question.js).
  pick(w, n, cx) {
    const ask = this.drawn?.key === w.key ? this.drawn.ask : null;
    if (this.sending || !ask?.choices.some((c) => c.n === n)) return;
    this.sending = w.key;
    this.wrong = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const got = await answer({ hc, sleep: (ms) => cx.sleep(ms) }, w.address, ask, n);
      this.sending = null;
      if (got === "sent") {
        notify({ title: `Answered ${w.name}` });
        if (!this.closed) this.dialog.dismiss();
        return;
      }
      this.wrong = { key: w.key, text: got === "changed" ? "It asks something else now" : "Couldn't answer it here" };
      if (got === "changed") this.read(w, cx);
      cx.notify();
    });
  }

  // ctrl-1 to ctrl-9 answer the waiting session you're on. A digit alone is always typed: a search can start with one.
  numberKey(e, cx) {
    const m = e.modifiers ?? {};
    if (!m.control || m.platform || m.alt || m.shift || !/^[1-9]$/.test(e.key)) return;
    const l = this.list(), w = waitingOn(l.rows[selected(l, this.sel)]);
    const choice = w && this.drawn?.key === w.key ? this.drawn.ask.choices[e.key - 1] : null; // as the Inbox numbers them
    if (!choice) return;
    cx.stop_propagation();
    if (!e.is_held) this.pick(w, choice.n, cx);
  }

  // A segment: the same words under another prefix.
  scope(key, cx) {
    const text = parseQuery(this.input.value()).text, value = key ? `${key}:${text}` : text;
    this.input.set_value(value); // doesn't fire "change"
    this.input.set_selected_range({ start: value.length, end: value.length });
    this.sel = null;
    this.input.focus();
    cx.notify();
  }

  // What the key line says in place of the keys, until the row or text changes ("Copied …").
  say(r, text, cx) {
    this.said = { key: r ? rowKey(r) : null, query: this.input.value(), text };
    cx.notify();
  }

  // ctrl-y: a commit's whole ID, or a session's branch.
  copy(cx) {
    const l = this.list(), r = l.rows[selected(l, this.sel)], text = copyOf(r)?.[1];
    if (!text) return;
    cx.write_to_clipboard(text);
    this.say(r, `Copied ${r.kind === "commit" ? text.slice(0, 7) : r.kind === "drawing" ? r.name : text}`, cx);
  }

  // ⌘O: a commit's page on the web, from origin's address (shared/web-url.js); ⌘E stays open, as for ctrl-y.
  openWeb(cx) {
    const l = this.list(), r = l.rows[selected(l, this.sel)];
    if (r?.kind !== "commit") return this.say(r, "⌘O opens a commit's page", cx);
    const url = commitWebUrl(this.commits?.remote, r.oid);
    if (url) cx.open_url(url);
    else this.say(r, "No web address for this repo", cx);
  }

  go(r, cx, window = false) {
    if (!r || r.kind === "label" || r.kind === "repo") return; // a heading only names what's under it
    if (r.kind === "more") { this.expanded.add(r.key); this.sel = null; cx?.notify(); return; }
    if (r.kind === "drawing") { // as the drawings window opens one: the work first, then ⌘E closes
      cx.spawn(async () => {
        const inPanel = !window && (await showInPanel(r.file)); // the Excalidraw panel (open.json), else its big window
        if (!inPanel) openWindow(r.file);
        else setShared("emergence.back", Date.now()); // the panel takes the keyboard, as after the drawings window
        this.dialog.dismiss(true);
      });
      return;
    }
    this.dialog.dismiss(true); // went: a row was picked, so the keyboard follows it
    if (r.kind === "commit") { // pr-review's git.goto picks it in the Git log; with no Git panel in the layout, its window opens
      setShared("git.goto", { repo: r.top, machine: r.machine, oid: r.oid, at: Date.now(), ...(r.older ? { start: true } : {}) }); // older: the log starts at it
      // An open Git window takes git.goto itself: opening one again would replace it, and what's being written in it.
      if (window || !find(layout(), "prs")) { if (!shared("pr-review.window")) run("mod.open", { name: "pr-review" }); }
      else if (!panelShows("prs")) run("tabs-plus.prs");
      return;
    }
    if (r.kind === "tab" || r.tab) run("tab.select", { id: (r.tab ?? r).tb.id });
    else if (r.kind === "space") run("space.select", { id: r.s.id });
    else if (r.kind === "wt") run("space.new", { folder: r.path, machine: r.machine ?? "" });
    else openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: r.space.id, folder: r.cwd, action: "new", branch: r.branch } });
  }

  render(cx) {
    this.readOnce(cx);
    this.readDrawingsOnce(cx);
    this.buildOlderOnce(cx);
    this.searchOlderSoon(cx);
    const t = theme(), l = this.list(), { rows } = l, at = selected(l, this.sel), noun = l.noun ?? "spaces", query = parseQuery(this.input.value());
    this.looking = waitingOn(rows[at]);
    if (this.looking && !this.asks.has(this.looking.key)) this.read(this.looking, cx);
    const c = this.said, said = c && c.query === this.input.value() && c.key === (rows[at] ? rowKey(rows[at]) : null) ? c.text : null;
    const box = fitWindow(POPUP, POPUP_SHARE), list = Math.round(box.width * LIST_SHARE);
    // A heading the list itself has none for: what's typed, c:, d:, and the new worktree at its end.
    const head = (r, i) => (r.kind === "new" ? "Start something new" : i ? null
      : r.kind === "commit" ? `${String(r.top ?? "").split("/").pop()}'s commits` : r.kind === "drawing" ? "Drawings"
      : r.kind !== "label" && (query.source === null || query.source === "s") && query.text.trim() ? "Agents and worktrees" : null);
    // The list's children are its rows, so scroll_to_item(at) finds the row: a heading sits in its row's child.
    if (rows[at] && rowKey(rows[at]) !== this.scrolled) { this.scrolled = rowKey(rows[at]); this.scroll.scroll_to_item(at); } // it follows its row as the list shifts
    const heading = (text) => div().h(28).px(18).pt(10).text_size(12).text_color(t.dim).truncate().child(text);
    const dim = (x) => div().flex_none().text_size(12).text_color(t.dim).child(x);
    const mark = (p) => (p?.icon ? (p.tint ? svg(p.icon).size(16).text_color(t.muted) : image(p.icon).size(16)) : null);
    // What a session shows at the right: words in red (needs you), a ring (working), a tick (finished), else words.
    const state = (r) => {
      const st = r.tb.status, since = st === "working" ? r.tb.working_since : r.tb.changed_at, how = since ? ago(since) : null;
      if (r.here) return dim("you're here");
      if (!st) return dim(r.who);
      if (st === "blocked") return div().flex_none().text_size(12).font_medium().text_color(t.blocked).child(how ? `Needs you ${how}` : "Needs you");
      const words = (x) => h_flex().flex_none().gap(6).items_center().text_size(12).text_color(t.muted).child(x);
      if (st === "working") return words(how ?? "working").child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
      if (st === "done") return words(how ? past(how) : "finished").child(div().text_color(t.done).child("✓"));
      return dim(how ? `idle ${how}` : "idle");
    };
    // Its columns: mark, name, where it is (cut), then the state at the right.
    const titleW = (r) => Math.max(80, Math.round((list - 16 - 20 - 16 - 30 - STATE_W - (r.depth ?? 0) * INDENT) * 0.6));
    const shell = (r, on) => h_flex().h(ROW_H).mx(8).pr(10).pl(10 + (r.depth ?? 0) * INDENT).gap(10).items_center()
      .rounded(8).cursor_pointer().when(on, (x) => x.bg(t.selected)).when(!on, (x) => x.hover((h) => h.bg(t.hover)));
    const lead = (icon) => div().size(16).flex_none().flex().items_center().justify_center().when(Boolean(icon), (x) => x.child(icon));
    const end = (x) => h_flex().flex_none().min_w(STATE_W).justify_end().when(Boolean(x), (y) => y.child(x));
    const line = (r, on, icon, name, where, right) => shell(r, on).child(lead(icon))
      .child(div().w(titleW(r)).flex_none().truncate().text_size(13).text_color(r.dim ? t.dim : t.foreground).when(Boolean(r.here), (x) => x.font_semibold()).child(clean(name)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(clean([...new Set(where.filter(Boolean))].join(", "))))
      .child(end(right));
    // A name with its matched letters bright; the last run truncates.
    const litName = (r, text, lit, plain) => h_flex().w(titleW(r)).flex_none().overflow_hidden().text_size(13)
      .children(runsOf(text, lit).map(([part, on], i, all) => div().when(i < all.length - 1, (x) => x.flex_none()).when(i === all.length - 1, (x) => x.flex_1().min_w(0).truncate())
        .text_color(on || plain ? t.foreground : t.muted).when(on, (x) => x.font_semibold()).child(part)));
    const row = (r, i) => {
      const on = i === at;
      if (r.kind === "label") return heading(r.text);
      if (r.kind === "commit") return shell(r, on).child(lead(svg("mods/pr-review/git-commit.svg").size(16).text_color(t.muted)))
        .child(litName(r, r.subject, r.lit, false))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(clean(r.author)))
        .child(end(dim(past(ago(Date.parse(r.at))))));
      if (r.kind === "drawing") return shell(r, on).child(lead(svg("mods/tabs-plus/excalidraw.svg").size(16).text_color(t.muted)))
        .child(litName(r, r.title, r.lit, !r.lit.length))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(r.found ? `“${clean(r.found)}”` : "")) // found by the words inside
        .child(end(r.modified > 0 ? dim(past(ago(r.modified))) : null));
      if (r.kind === "repo") return line(r, false, null, r.repo, [r.machine, "not open"], null);
      if (r.kind === "more") return line(r, on, null, `${r.count} worktrees not open`, [], on ? dim("↵ show them") : null);
      if (r.kind === "new") return line(r, on, div().text_size(14).text_color(t.accent).child("+"), r.branch ? "New worktree" : "New worktree…", [r.branch, `from ${r.repo}`], null); // …: Herdr asks its name
      if (r.kind === "wt") return line(r, on, svg("mods/agent-graph/branch.svg").size(16).text_color(t.muted), r.branch ?? "detached",
        [r.repo !== r.branch ? r.repo : null, tilde(r.path, home())], dim(on ? "↵ open as space" : r.at > 0 ? `committed ${ago(r.at)}` : "not open"));
      const off = (branch, ...names) => (branch && branch !== "main" && !names.includes(branch) ? branch : null);
      if (r.kind === "tab") return line(r, on, mark(r.program), r.on || r.tb.name,
        [r.on ? r.tb.name : null, off(r.branch, r.tb.name, r.on), (r.recent || r.needs) && r.s.name !== r.tb.name ? r.s.name : null, r.s.machine, r.on ? null : tilde(r.cwd, home())], state(r));
      const s = r.tab; // a space: one session's row, or the heading over its sessions
      const name = s?.on || r.s.name;
      return line(r, on, s ? mark(s.program) : svg(r.wt && !r.wt.main ? "mods/agent-graph/branch.svg" : "mods/workspace-chrome/folder.svg").size(14).text_color(t.dim),
        name, [s?.on ? r.s.name : null, off(r.wt?.branch, r.s.name, name), r.s.machine], s ? state(s) : r.here ? dim("you're here") : null);
    };
    const stop = (_e, cx) => cx.stop_propagation();
    const segments = h_flex().flex_none().p(2).rounded(8).bg(t.raised).children([[null, "All"], ...SOURCES.map((x) => [x.key, x.label[0].toUpperCase() + x.label.slice(1)])].map(([key, label]) => {
      const on = query.source === key;
      return div().id(`jump-scope-${key ?? "all"}`).h(24).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(12).border_1()
        .border_color(on ? t.border : t.raised).when(on, (x) => x.bg(t.background)).text_color(on ? t.foreground : t.muted)
        .hover((h) => h.text_color(t.foreground)).when(Boolean(key), (x) => x.tooltip(`Or type ${key}: before your words`))
        .on_mouse_down("left", stop).on_click((_e, cx) => this.scope(key, cx)).child(label);
    }));
    return v_flex().id("jump").w(box.width).h(box.height).bg(t.popover).rounded(14).text_size(13)
      .on_key_down((e, cx) => { // ctrl keys read from the modifiers: GPUI spells chords its own way
        const ctrl = e.modifiers?.control && !e.modifiers?.platform && !e.modifiers?.alt && !e.modifiers?.shift;
        const cmd = e.modifiers?.platform && !e.modifiers?.control && !e.modifiers?.alt && !e.modifiers?.shift;
        if (e.key === "escape") return this.dialog.dismiss();
        const by = e.key === "down" || (ctrl && e.key === "j") ? 1 : e.key === "up" || (ctrl && e.key === "k") ? -1 : 0;
        if (by && !(this.commanded?.by === by && Date.now() - this.commanded.at < MOVE_TWICE_MS)) { this.keyed = { by, at: Date.now() }; this.move(by, cx); }
        if (by) cx.stop_propagation();
        else if (ctrl && e.key === "r") { cx.stop_propagation(); this.restore(cx); }
        else if (ctrl && e.key === "y") { cx.stop_propagation(); this.copy(cx); }
        else if (cmd && e.key === "o") { cx.stop_propagation(); this.openWeb(cx); }
        else this.numberKey(e, cx);
      })
      .child(h_flex().h(58).flex_none().pl(20).pr(14).gap(12).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/workspace-chrome/search.svg").size(16).flex_none().text_color(t.dim))
        .child(Input.new(this.input).id("jump-input").flex_1().h_full().text_size(16).text_color(t.foreground))
        .child(segments)
        .child(this.dialog.escChip(t)))
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(v_flex().id("jump-list").w(list).flex_none().h_full().pt(4).pb(12).border_r_1().border_color(t.border).overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map((r, i) => v_flex().flex_none()
            .when(Boolean(head(r, i)), (x) => x.child(heading(head(r, i))))
            .child(div().id(`jump-${i}`).on_click((_e, cx) => this.go(r, cx)).child(row(r, i)))))
          .when(!rows.length, (x) => x.child(div().p(16).text_size(13).text_color(t.muted).child("Nothing matches."))))
        .child(this.preview(t, rows[at], this.realOf(rows[at], cx), { width: box.width - list - PANE_AROUND, height: box.height - PANE_TEXT_H })))
      .child(h_flex().h(30).flex_none().px(20).gap(12).items_center().border_t_1().border_color(t.border).text_size(11.5).text_color(t.dim)
        .child(div().flex_none().child(query.text.trim() ? `${l.shown} of ${l.total} ${noun}` : `${l.total} ${noun}`))
        .child(div().flex_1())
        .child(div().min_w(0).truncate().child(said ?? `↑↓ · ↵ go · ⌘↵ window · ctrl-y copy${rows[at]?.kind === "commit" ? " · ⌘O web" : ""} · ctrl-r last search`)));
  }

  // The question of the waiting session picked: its choices by number, and why an answer didn't go.
  question(t, w, ask) {
    const busy = this.sending === w.key;
    return v_flex().flex_none().mt(8).p(12).gap(4).rounded(10).bg(alpha(t.blocked, 0.13)) // as the Inbox's open card
      .child(div().pb(4).text_size(14).font_medium().text_color(t.foreground).child(clean(ask.text)))
      .children(ask.choices.map((c, i) => h_flex().id(`jump-answer-${i}`).p(6).gap(9).items_start().rounded(7).role("button").accessibility_label(clean(c.label))
        .when(!busy, (x) => x.cursor_pointer().hover((h) => h.bg(alpha(t.blocked, 0.16))))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.pick(w, c.n, cx))
        .child(div().h(20).min_w(20).flex_none().flex().items_center().justify_center().rounded(5).bg(alpha(t.foreground, 0.1)).text_size(11).child(String(i + 1)))
        .child(div().flex_1().min_w(0).text_color(busy ? t.dim : t.foreground).child(clean(c.label)))))
      .when(ask.choices.length > 0 && !busy, (x) => x.child(div().text_size(12).text_color(t.muted).child("Click one, or press ctrl and its number.")))
      .when(!ask.choices.length, (x) => x.child(div().text_size(12).text_color(t.muted).child("Answer it in its terminal.")))
      .when(busy, (x) => x.child(div().text_size(12).text_color(t.muted).child("Sending…")))
      .when(this.wrong?.key === w.key, (x) => x.child(div().text_size(12).text_color(t.blocked).child(this.wrong?.text ?? "")));
  }

  // The pane beside the list (preview.js): the highlighted row's title and a few lines, a waiting agent's question and
  // screen, and buttons for ↵ and ctrl-y.
  preview(t, r, real, room = { width: Infinity, height: Infinity }) {
    const p = previewOf(r, { ago, tilde: (p) => tilde(p, home()) }), fit = real ? pictureFit(real, { width: Math.min(REAL_W, room.width), height: Math.min(REAL_H, room.height) }) : null;
    const w = waitingOn(r), got = w ? this.asks.get(w.key) : null, copy = copyOf(r);
    this.drawn = got?.ask ? { key: w.key, ask: got.ask } : null;
    const button = (id, label, main, press) => div().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(dialogButton(t, id, label, main, false, press));
    return v_flex().flex_1().min_w(0).h_full().when(Boolean(p), (x) => x
      .child(v_flex().id("jump-preview").flex_1().min_h(0).overflow_y_scrollbar().px(20).pt(18).gap(5)
        .when(Boolean(real), (y) => y.child(image(real.file).w(fit.width).h(fit.height).flex_none()))
        .when(!real && Boolean(p?.image), (y) => y.child(image(p.image).w(SKETCH_W).h(SKETCH_H).flex_none()))
        .child(div().flex_none().text_size(16).font_semibold().text_color(t.foreground).child(clean(p?.title)))
        .children((p?.lines ?? []).map((line) => div().flex_none().text_size(12).text_color(t.muted).truncate().child(clean(line))))
        .when(Boolean(got?.ask), (y) => y.child(this.question(t, w, got.ask)))
        .when(Boolean(got?.tail.length), (y) => y.child(v_flex().flex_none().mt(10).text_size(12).text_color(t.muted).font_family("Geist Mono")
          .children(got.tail.map((line) => div().flex_none().min_h(18).truncate().child(line))))))
      .child(h_flex().flex_none().px(20).pt(12).pb(14).gap(8)
        .child(button("jump-go", goLabel(r) ?? "Go", true, (_e, cx) => this.go(r, cx)))
        .when(Boolean(copy), (y) => y.child(button("jump-copy", copy?.[0], false, (_e, cx) => this.copy(cx))))));
  }
}
