// Agent graph: every live terminal as repo -> worktree (branch + PR) -> agent -> sub-agent.
// Live data re-renders; git facts (30 s) and `gh pr list` (60 s) are cached per cwd / repo. In-process sub-agents
// (Claude Code's Task/Agent, omp's task) come from subagents.py: with each refresh, and every 5 s while one works.
// props().panel: lives in the emergence layout's right panel (block "graph") instead of a popup.

import { View } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, panes, spaces, focused, exec, run, theme, props, closeOverlay, openOverlay, setShared, shared, home, layout, appHome, nextCommand } from "herdr";
import { buildTree, layout as graphLayout, parseRevParse, prsByBranch, mrsAsPRs, cleanTitle, RANK, sidebarCursor, openOnActive, graphTerminals, kin,
  subItems, isFolded, harnessOf, subRequests, overlaps, metered, fold, foldables, refold, worktreeOwners, GONE, historySince, trackSessions, endedItems, ctxDue, ctxRequests, shellItems, writingShells } from "./lib.js";
import { windowDetails } from "./details.js";
import { holder } from "./keyboard.js";
import { scan, contexts } from "./subagents.js";
import * as trails from "./trails.js";
import { placeRows, columns } from "./trails-lib.js";
import { lanes, failures, GROUP_ID } from "./rows.js";
import { record } from "./history.js";
import { header } from "./header.js";
import * as map from "./map.js";
import * as said from "./facts.js";
import { shellMark, shellsCard, shellCard } from "./shells-view.js";
import * as dock from "./dock.js";
import { windowSize, zoom } from "./window-fit.js";

const GIT_TTL = 30000, PR_TTL = 60000, SUB_FAST = 5000;
const { key } = said;
const noTerminal = (d) => !!d.group || !!d.ended || Array.isArray(d.agents); // a row that folds others, an ended agent, a worktree: Enter / a click folds it

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const panelShows = (block) => { const p = find(layout(), "panel"); return !!p && !p.hidden && find(p, "panel-body")?.active === block; };

// A folder gone from disk (a worktree deleted outside the sidebar, its terminal still there): GONE, so it draws no card.
async function facts(on, cwd) {
  try {
    if ((await exec("test", ["-d", cwd], { on })).code === 1) return GONE;
    const r = await exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--abbrev-ref", "HEAD"], { cwd, on });
    const f = r.code === 0 ? parseRevParse(r.stdout) : null;
    if (f?.branch) {
      // Stops Git using a folder that a repo's ordinary files also make a Git folder: its author's config could name a
      // download program, which this would run. Git older than 2.38 isn't protected.
      const ab = await exec("git", ["-c", "safe.bareRepository=explicit", "rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on });
      if (ab.code === 0) [f.ahead, f.behind] = ab.stdout.trim().split(/\s+/).map(Number);
    }
    return f;
  } catch {
    return null;
  }
}

// The repo's PRs by branch: GitHub's through gh, GitLab's merge requests through glab (by the origin remote).
async function pulls(on, cwd) {
  try {
    const url = (await exec("git", ["remote", "get-url", "origin"], { cwd, on })).stdout ?? "";
    if (!/github/i.test(url)) { // GitLab, else (GitHub Enterprise, an ssh alias) gh below
      const r = await exec("glab", ["mr", "list", "--all", "-P", "100", "-F", "json"], { cwd, on }).catch(() => null); // no glab here: gh
      if (r?.code === 0) return prsByBranch(mrsAsPRs(JSON.parse(r.stdout)));
    }
    const r = await exec("gh", ["pr", "list", "--state", "all", "--limit", "100", "--json", "number,state,isDraft,headRefName,title,url,reviewDecision"], { cwd, on });
    return r.code === 0 ? prsByBranch(JSON.parse(r.stdout)) : null;
  } catch {
    return null;
  }
}

export default class AgentGraph extends View {
  init(_props, cx) {
    if (props()?.detail || props()?.shell) { this.detail = windowDetails(cx); return; } // a sub-agent's or a script's window: its own view
    setShared("agent-graph.historyOffered", true); // Emergence settings shows Sub-agent history once this reads it
    this.sessions = shared("agent-graph.ended") ?? {}; // agents' sessions, so an ended one keeps its sub-agents (lib trackSessions)
    this.panel = props()?.panel === true;
    this.git = new Map(); // machine|cwd -> { at, v: facts | null }
    this.prs = new Map(); // machine|common -> { at, v: Map | null }
    this.busy = false;
    this.loaded = false;
    this.activeOnly = null; // Active | All: decided each time the panel opens (lib openOnActive), then the person's
    this.mode = ["map", "graph"].includes(localStorage.getItem("pick")) ? "map" : "trails"; // the person's pick, kept ("graph" and "list": saved before Trails)
    this.range = [1, 3, 12].find((h) => String(h) === localStorage.getItem("range")) ?? 1; // hours Trails shows
    this.view = null; // { x, y, z } once the person pans or zooms; null = fitted
    this.offsets = new Map(JSON.parse(localStorage.getItem("offsets") || "[]")); // node id -> { x, y } the person dragged it by
    this.sel = null;
    this.folds = refold(JSON.parse(localStorage.getItem("folds") || "{}")); // card id -> folded (true) / open (false) the person chose
    this.owners = new Map(); // worktree card id -> the sub-agent working there (render, lib worktreeOwners)
    this.subs = {}; // subagents.py's last answer: address -> { edited, subagents }
    this.subsJSON = "{}";
    this.subsLoop = false;
    this.subsRead = false; // read since this opening
    this.h = cx.focus_handle();
    if (this.panel) { // the keyboard: opened, windows closing, dialogs, pane.go's focus (shared/keyboard.js)
      this.kb = holder({ id: "graph", panel: true, handle: this.h, shown: () => this.shown() }, cx);
      cx.spawn(async () => { for (;;) this.kb.command(await nextCommand()); });
      // A hidden panel isn't drawn, so render can't see that it was: without this, only its first showing is an opening.
      cx.timer.every(500, () => { if (!this.shown()) this.wasShown = false; this.note(); });
    }
    if (!this.panel) {
      this.h.focus();
      cx.timer.after(300, () => this.h.focus());
    }
    // The first render refreshes (and again whenever a hidden panel comes back).
    cx.timer.every(GIT_TTL, (cx) => { if (this.shown()) this.refresh(cx); });
  }

  // A panel copy stays alive while hidden; it skips git / gh work until shown.
  shown() {
    return !this.panel || panelShows("graph");
  }

  // Each agent's changes of state as they happen, hidden or not, for Trails' lines (history.js): Herdr keeps none.
  note() {
    const was = shared("agent-graph.trail") ?? {};
    const now = record(was, (agents() ?? []).map((a) => ({ id: a.address, agent: true, status: a.status, since: a.since })), Date.now(), !this.noted);
    this.noted = true;
    if (now !== was) setShared("agent-graph.trail", now);
  }

  // Every live terminal, flattened from agents / panes / spaces.
  items() {
    const ag = new Map(agents().map((a) => [a.address, a]));
    const pane = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p]));
    const tabs = new Map(spaces().flatMap((s) => s.tabs.map((t) => [t.id, { label: `${s.name} / ${t.name}`, space: s.id }])));
    const sideSlots = (find(layout(), "side-slots")?.children ?? []).map((c) => c.id);
    return graphTerminals(terminals(), sideSlots).map((x) => {
      const a = ag.get(x.address), machine = x.address.includes("/") ? x.address.split("/")[0] : null;
      const lbl = x.labels?.["herdr.tab"];
      // A sub-agent without a pane reports to its parent: its done is the parent's news.
      let s = a?.status ?? (x.status === "error" ? "blocked" : x.status === "done" ? "idle" : x.status);
      const cwd = pane.get(x.address)?.cwd ?? x.foreground?.cwd ?? x.cwd ?? null;
      const agent = !!(a || x.report || x.program?.agent);
      const program = a?.program ?? x.program;
      const tab = tabs.get(a?.tab ?? (lbl && machine ? `${machine}/${lbl}` : lbl));
      return {
        id: x.address, parent: x.parent ?? null, machine, cwd, agent, program,
        pid: x.foreground?.pid ?? x.pid ?? null, harness: harnessOf(a?.app, program?.key),
        status: s in RANK ? s : "idle",
        name: cleanTitle(a?.title || x.title || x.name) || (agent ? program?.name : cwd?.split("/").filter(Boolean).pop()) || x.address,
        kind: agent ? null : x.foreground?.name ?? program?.name ?? "terminal",
        tab: tab?.label ?? null, space: tab?.space ?? null, since: a?.since ?? null,
      };
    });
  }

  refresh(cx, force = false) {
    this.pollSubs(cx); // also while one is busy: an opening waits for this read
    // busy = start time; a refresh hung past a minute no longer blocks the next one.
    if (this.busy && Date.now() - this.busy < 60000) return;
    const me = this.busy = Date.now();
    const items = this.everyone(); // ended agents' folders too: they sit in their worktree
    cx.spawn(async (cx) => {
      try {
        await cx.sleep(16); // host calls made before a copy's first frame never resolve
        const now = Date.now(), stale = (c, ttl) => force || !c || now - c.at >= ttl;
        const cwds = new Map(items.filter((i) => i.cwd).map((i) => [key(i.machine, i.cwd), i]));
        for (const s of subItems(items, this.subs)) if (s.sub?.worktree) cwds.set(key(s.machine, s.sub.worktree), { machine: s.machine, cwd: s.sub.worktree });
        await Promise.all([...cwds].filter(([k]) => stale(this.git.get(k), GIT_TTL))
          .map(async ([k, i]) => this.git.set(k, { at: now, v: await facts(i.machine, i.cwd) })));
        this.loaded = true;
        cx.notify();
        const repos = new Map();
        for (const [k, i] of cwds) {
          const v = this.git.get(k)?.v;
          if (v?.common) repos.set(key(i.machine, v.common), { on: i.machine, top: v.top });
        }
        await Promise.all([...repos].filter(([k]) => stale(this.prs.get(k), PR_TTL))
          .map(async ([k, r]) => this.prs.set(k, { at: now, v: await pulls(r.on, r.top) })));
      } finally {
        if (this.busy === me) this.busy = 0;
        cx.notify();
      }
    });
  }

  // In-process sub-agents: read once per refresh, then every 5 s while something works and the graph shows; one loop
  // at a time, never spinning ↻ (busy). No timer of its own: it lives in the refresh's task.
  pollSubs(cx) {
    if (this.subsLoop) return;
    this.subsLoop = true;
    cx.spawn(async (cx) => {
      try {
        for (let i = 0; i < 100 && !this.loaded; i++) await cx.sleep(50); // git tops first: files show worktree-relative
        for (;;) {
          const due = !this.subsRead; // a read begun before this opening doesn't count
          await this.readSubs(cx);
          if (due) { this.subsRead = true; cx.notify(); }
          if (ctxDue(this.shown(), this.ctxAt, Date.now())) await this.readContext(cx, this.items(), this.subs);
          if (!this.shown() || (this.subsRead && !this.lively())) break;
          for (let ms = 0; ms < SUB_FAST && this.subsRead; ms += 250) await cx.sleep(250); // an opening is read at once
          if (!this.shown()) break;
        }
      } finally {
        this.subsLoop = false;
      }
    });
  }

  lively() {
    return this.items().some((i) => i.status === "working") || Object.values(this.subs).some((a) => a.subagents?.some((s) => s.running))
      || writingShells(this.subs, Date.now()) !== ""; // a shell writing: its blink stops on time
  }

  // One subagents.py run for this computer's claude and omp agents; redraws only when its answer changed. A failed run
  // keeps the last answer.
  async readSubs(cx) {
    // From the shared record each time: another copy (the panel, a window) may have saved sessions this one never saw.
    const saved = shared("agent-graph.ended") ?? {};
    this.sessions = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v.endedAt == null && this.sessions[k] ? { ...v, name: this.sessions[k].name } : v]));
    const top = (i) => this.git.get(key(i.machine, i.cwd))?.v?.top ?? null, items = this.items();
    const req = subRequests(items, top, this.sessions);
    let agents = {};
    if (req.length) {
      const o = await scan(req);
      if (!o.agents) return; // a failed run keeps the last answer
      agents = o.agents;
    }
    // Sessions seen running are remembered; one that stops is an ended agent, kept for the Sub-agent history window.
    const t = trackSessions(this.sessions, items, agents, top, Date.now(), historySince(7, Date.now())); // kept the longest window; shown by the setting
    this.sessions = t.sessions;
    if (t.save) setShared("agent-graph.ended", t.sessions);
    const json = JSON.stringify(agents), writing = writingShells(agents, Date.now());
    if (json === this.subsJSON && writing === this.writing) return; // also when a shell just went quiet: its blink stops
    this.subsJSON = json;
    this.writing = writing;
    this.subs = agents;
    cx.notify();
  }

  // Each live agent's context, how full it is, in pollSubs' loop: one run for them all; a failed one keeps
  // the last answer.
  async readContext(cx, items, agents) {
    this.ctxAt = Date.now();
    const req = ctxRequests(items, agents), c = req.length ? await contexts(req) : {};
    if (!c) return;
    this.ctx = c;
    cx.notify();
  }

  dismiss() {
    if (!this.panel) closeOverlay(props().overlay);
  }

  // A sub-agent has no terminal of its own: its agent's.
  // From the panel, the panel comes along to the agent's space (tabs-plus: shared "panel.carry").
  focusAgent(n) {
    if (this.panel) setShared("panel.carry", { id: "graph", at: Date.now() });
    run("agent.focus", { terminal: n.owner ?? n.id });
    this.dismiss();
  }

  // A sub-agent or a script opens its details in the panel (dock.js), a second time closes them; one it can't read
  // (OpenCode's, another machine's) goes to its agent instead.
  open(n, cx) {
    if (noTerminal(n)) return this.toggle(n); // an ended agent, a history card, a worktree: nothing to go to
    if (!n.sub && !n.shell) return this.focusAgent(n);
    if (this.dock?.id === n.id) return this.closeDock();
    this.openDock(n, cx);
  }

  // Unfolds what hides a row: its group, its agent, its worktree.
  reveal(id) {
    const ids = [];
    for (let p = this.up?.get(id); p; p = this.up.get(p)) if (isFolded({ id: p }, this.folds) && (this.onMap || this.up.get(p))) ids.push(p); // Trails shows a minimised worktree's rows anyway
    if (ids.length) this.setFold(ids, false);
    this.want = id; // the next draw brings it into view
  }

  everyone() { return [...this.items(), ...endedItems(this.sessions, this.subs, 0)]; }

  // Cross-mod deep link: pr-review picks this up (if < 30 s old) and selects the PR.
  // With a PRs panel in the layout (emergence) that panel takes it; otherwise the pr-review window.
  openPr(w) {
    setShared("pr-review.open", { repo: w.top, machine: w.machine, number: w.pr.number, at: Date.now() });
    if (!find(layout(), "prs")) run("mod.open", { name: "pr-review" }); // it re-opens itself centred, replacing any open one
    else if (!panelShows("prs")) run("tabs-plus.prs");
    this.dismiss();
  }

  // Every checkout of a repo in Herdr's own Open worktree dialog: filter, then Enter goes to it (a space).
  worktrees(r) {
    openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { folder: r.worktrees[0].top, machine: r.machine, action: "open" } });
    this.dismiss();
  }

  // Folding a card (or all of them: ids) is remembered in this copy's localStorage.
  setFold(ids, folded) {
    this.folds = { ...this.folds, ...Object.fromEntries(ids.map((id) => [id, folded])) };
    localStorage.setItem("folds", JSON.stringify(this.folds));
  }

  // Enter or a click on a card with no terminal of its own (a worktree, a history card) folds or opens it.
  toggle(d) {
    if (d.foldable) this.setFold([d.id], !d.folded);
  }

  // The large popup (mod.open) closing gives the keyboard back to the side panel showing (emergence.back).
  async close() {
    if (this.detail) return this.detail.close();
    this.closeDock();
    if (!this.panel && props()?.overlay && !this.handoff) setShared("emergence.back", Date.now());
  }

  render(cx) {
    if (this.detail) return this.detail.render(cx);
    const t = theme();
    this.Z = zoom();
    if (this.raw) this.size = { width: this.raw.width / this.Z, height: this.raw.height / this.Z };
    const place = this.dock && this.size ? dock.dockPlace(this.size) : null; // where the open details go
    this.area = this.size && { width: this.size.width - (place?.side ? place.w : 0), height: this.size.height - (place && !place.side ? place.h : 0) }; // what's left for the agents
    const shown = this.shown();
    const opening = shown && !this.wasShown; // a popup's first render, or a hidden panel shown again
    if (opening) this.refresh(cx);
    if (opening) this.folds = refold(this.folds); // earlier sub-agents start folded every time (lib refold)
    if (this.panel) this.kb.tick(cx);
    this.wasShown = shown;
    const items = this.items();
    if (opening || this.activeOnly === null) this.activeOnly = openOnActive(items); // however it was opened: the same rule
    if (opening || !openOnActive(items)) this.nudge = true; // the Active count may light again (lib activeNudge)
    if (shown && !this.busy && [...items, ...endedItems(this.sessions, this.subs, 0)].some((i) => i.cwd && !this.git.has(key(i.machine, i.cwd)))) this.refresh(cx);
    const cursor = sidebarCursor(shared("inbox.cursor"), shared("spaces.cursor")); // where the sidebar's keyboard is
    const foc = focused()?.terminal ?? null;
    this.now = Date.now();
    this.ov = overlaps(this.subs, this.now); // files two live writers both have uncommitted (lib)
    const since = historySince(shared("agent-graph.history"), Date.now());
    const withEnded = [...items, ...endedItems(this.sessions, this.subs, since)]; // ended agents with sub-agents in the window
    const subs = [...subItems(withEnded, this.subs, since), ...shellItems(items, this.subs)]; // shells: live agents only
    this.owners = worktreeOwners(withEnded, subs); // worktree card id -> the sub-agent working there (lib)
    const whole = buildTree(metered(withEnded, this.subs), (m, c) => this.git.get(key(m, c))?.v ?? null, (m, c) => this.prs.get(key(m, c))?.v ?? undefined,
      { activeOnly: this.activeOnly, cursor, focused: foc, subs }); // marks here: lib
    Object.assign(this, kin(whole)); // kin, up: what the open details step through, and what hides a row (lib)
    // Minimising a worktree is the Map's: Trails has no row of its own for one, so it shows what's in it.
    const places = new Set(whole.flatMap((r) => r.worktrees.map((w) => w.id)));
    const tree = fold(whole, this.mode === "map" ? this.folds : Object.fromEntries(Object.entries(this.folds).filter(([id]) => !places.has(id)))); // totals on every card; folded ones without their subtree (lib)
    if (opening) this.subsRead = false;
    this.changes = record(shared("agent-graph.trail") ?? {}, items, this.now);
    const M = this.mode === "map" && this.moved(graphLayout(tree)); // with the person's dragged offsets
    const placed = !M && placeRows(lanes(tree), columns(this.area?.width ?? 0));
    this.onMap = M || null;
    const picks = M ? M.nodes.filter((n) => n.kind !== "repo").sort((a, b) => a.y - b.y || a.x - b.x)
      : placed.rows.map((r) => ({ data: r.d ?? r.lane.a }));
    this.allFolds = foldables(whole).filter((id) => M || !places.has(id));
    this.anyOpen = picks.some((n) => n.data.foldable && !n.data.folded);
    if (!picks.some((n) => n.data.id === this.sel)) this.sel = (picks.find((n) => n.data.here) ?? picks.find((n) => n.data.id === foc) ?? picks.find((n) => !noTerminal(n.data)) ?? picks[0])?.data.id ?? null;

    // A popup is as tall as its content (mod.json height is the cap): size to the window. A panel fills its block.
    const root = this.panel
      ? v_flex().size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
        .on_mouse_down("left", () => this.h.focus())
      : v_flex().w_full().h(windowSize().height * 0.88).bg(t.surface);
    return root.id("ag-root").text_size(13).text_color(t.foreground)
      .track_focus(this.h)
      .on_key_down((e, cx) => {
        const k = e.key, i = picks.findIndex((n) => n.data.id === this.sel), m = e.modifiers;
        if (m.platform || m.control || m.alt) return; // ⌘R, ⌘= … belong to the app
        if (this.dock && this.inDock) { this.dock.view.key(e, cx); cx.notify(); return; } // the details have the keys
        if (k === "escape" && this.dock) this.closeDock();
        else if (k === "escape") return this.panel ? run("tabs-plus.back") : this.dismiss(); // the panel: back to the terminal
        else if (k === "f") this.nextFailure(picks, cx);
        else if (k === "0" && M) this.view = null;
        else if ((k === "-" || k === "=" || k === "+") && M && this.fitted && this.size) this.zoomAt(k === "-" ? 0.8 : 1.25, this.size.width / 2, this.size.height / 2);
        else if (k === "r" && M) { this.offsets.clear(); localStorage.removeItem("offsets"); this.view = null; }
        else if (k === "a") { this.activeOnly = !this.activeOnly; this.view = null; this.nudge = false; }
        else if ((k === "left" || k === "right") && picks[i]?.data.foldable && picks[i].data.folded !== (k === "left")) this.setFold([this.sel], k === "left");
        else if (k === "left" && GROUP_ID.test(this.up.get(this.sel) ?? "")) { this.sel = this.want = this.up.get(this.sel); this.setFold([this.sel], true); } // from inside a group: folds it
        else if ((k === "down" || k === "up") && picks.length) {
          const n = picks[(i + (k === "down" ? 1 : picks.length - 1)) % picks.length].data;
          this.sel = this.want = n.id;
          if (this.dock && (n.sub || n.shell)) this.openDock(n, cx); // the open details go along
        } else if (k === "enter" && this.dock && this.dock.id === this.sel) this.inDock = true; // again: into its details
        else if (k === "enter" && i >= 0 && noTerminal(picks[i].data)) this.toggle(picks[i].data);
        else if (k === "enter" && i >= 0) this.open(picks[i].data, cx);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(this.header(t, items))
      .child(this.measure((place?.side ? h_flex().items_stretch() : v_flex()).id("ag-body").flex_1().min_h(0).on_mouse_down("left", () => { this.inDock = false; }))
        .child(!M && tree.length && this.area ? this.trails(t, placed) : this.canvas(t, items, tree, M))
        .when(!!place, (el) => el.child(this.dockView(t, cx, place))));
  }

  // The body reports its size (logical px times zoom); fitting and the header's width breakpoints read it.
  measure(el) {
    return el.on_size_change((s, cx) => {
      const r = this.raw;
      if (r && Math.abs(s.width - r.width) < 0.5 && Math.abs(s.height - r.height) < 0.5) return;
      this.raw = { width: s.width, height: s.height };
      cx.notify();
    });
  }

  // Trails or the Map. The row whose details are open stays in view, else the selected one if you can see it, else the
  // first one you can.
  setMode(mode) {
    const seen = this.onMap ? this.nodesShown() : this.rowsShown();
    this.want = this.dock?.id ?? (seen.includes(this.sel) ? this.sel : seen[0] ?? this.sel);
    this.mode = mode;
    localStorage.setItem("pick", mode);
  }

  setRange(hours) {
    this.range = hours;
    localStorage.setItem("range", String(hours));
  }

  // F: the next sub-agent with a failed step, its Steps open at it, whatever it's folded into.
  nextFailure(picks, cx) {
    const at = (id) => { const i = picks.findIndex((n) => n.data.id === id); return i < 0 ? Infinity : i; };
    const bad = [...this.kin].sort(([a], [b]) => at(a) - at(b) || 0).flatMap(([, kids]) => kids).filter((k) => failures(k));
    if (bad.length) this.openDock(bad[(bad.findIndex((k) => k.id === (this.dock?.id ?? this.sel)) + 1) % bad.length], cx, "steps");
  }
}

// The rest of its methods, each kept in the file of what it draws.
Object.assign(AgentGraph.prototype, map, trails, said, dock, { header, shellMark, shellsCard, shellCard });
