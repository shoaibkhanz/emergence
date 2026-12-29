// The System popup: the CPU, Memory and Disk cards. Each: the total, one bar split into the agents and everything
// else, then by agent with what runs under it, and lower the top processes with who started them. Opened by the bar
// (bar.js) on the figure clicked, with tabs only when the bar can't show all three (props.tabs; ←/→ always switch);
// polls only while open. By-agent rows go to the agent; a process that listens on a port has a chip that opens that
// port's card in Ports (shared "ports.open"). Disk measures each worktree once,
// one at a time, and keeps the sizes five minutes (shared "system.du").
// Every close gives the keyboard back to where it was (shared emergence.over), unless a row took it elsewhere.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, props, theme, terminals, panes, agents, run, shared, setShared } from "herdr";
import { holdKeyboard } from "./dialog.js";
import { parseVmStat, memUsed, parseSysctl, parseSwap, parseDf, parseProcs, cpuSample, localTerminals, chainOwner, byAgent,
  parseIostat, withMem, cpuRest, topProcs, level, fmtBytes, fmtDisk, worktreePaths, parseDu, portsByPid, splitAgents, chipPort, agentProcs } from "./lib.js";
import { parseWorktrees } from "./git-read.js"; // shared/git-read.js
import { tilde } from "./tilde.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { cpuInfo, memInfo, diskInfo } from "./metric-info.js";
import { parseTop, TOP_ARGS, TOP_MS } from "./top-mem.js"; // shared/top-mem.js

const FIRST_MS = 1000; // the second sample comes quickly, so CPU shows within a second
const FAST_MS = 5000;
const DU_KEEP_MS = 5 * 60 * 1000;
const DU_TIMEOUT_MS = 30000;
const TOP_N = 8;
const ROW_H = 32;
const COL = { name: 140, owner: 120, value: 72 }; // fixed columns, so names, bars and values line up down the list
// Emergence's dialog standard (RECIPE "Dialogs"): 24px padding, 16px gaps, a 22px title row with the Esc chip, 32px
// buttons of which only the one Enter presses is filled; widths 440 / 560 / 680. Type is Herdr's (no font set).
const PAD = 24, GAP = 16;
const EXEC = { timeout: 4000 }, LONG = { timeout: 8000 };
const TABS = [["cpu", "CPU"], ["mem", "Memory"], ["disk", "Disk"]];

async function out(cmd, args, opts = EXEC) {
  const r = await exec(cmd, args, opts).catch(() => null);
  return r?.code === 0 ? r.stdout : null;
}

const basename = (p) => (p ?? "").split("/").filter(Boolean).pop() ?? "";
const pct = (v) => (v >= 10 ? `${Math.round(v)}%` : `${v.toFixed(1)}%`);

export class Popup {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    this.tab = props()?.tab ?? "cpu";
    this.tabbed = props()?.tabs !== false; // the bar shows all three figures: each card is opened from its own
    this.cur = 0; // the keyboard's row among the actionable ones
    this.info = false; // the ⓘ card, open (i)
    this.ports = new Map();
    const du = shared("system.du")?.at > Date.now() - DU_KEEP_MS ? shared("system.du") : null;
    this.sizes = du?.sizes ?? null;
    this.trees = du?.trees ?? {}; // path -> { name, main }: its branch, or the repo's name for the repo itself
    this.poll(cx);
    this.load(cx, 1); // the same second the first two samples are taken in
    cx.timer.after(FIRST_MS, (cx) => this.poll(cx));
    cx.timer.every(FAST_MS, (cx) => { this.poll(cx); this.load(cx, 4); });
    this.footprints(cx);
    cx.timer.every(TOP_MS, (cx) => this.footprints(cx));
    out("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]).then((t) => { this.ports = portsByPid(t); cx.notify(); });
    out("df", ["-k", home()]).then((t) => { this.disk = t && parseDf(t); cx.notify(); });
    if (this.tab === "disk") this.measure(cx);
  }

  async poll(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      const [ps, vm, sys, swap] = await Promise.all([
        out("ps", ["-axo", "pid=,ppid=,time=,comm="]), out("vm_stat", []),
        out("sysctl", ["-n", "hw.memsize", "hw.ncpu", "kern.memorystatus_vm_pressure_level"]), out("sysctl", ["-n", "vm.swapusage"]),
      ]);
      this.sys = sys && parseSysctl(sys);
      const v = vm && parseVmStat(vm);
      this.vm = v;
      this.mem = this.sys && v ? { used: memUsed(v), total: this.sys.total, pressure: this.sys.pressure, swap: swap && parseSwap(swap) } : null;
      if (ps && this.sys) {
        const next = { at: Date.now(), procs: parseProcs(ps) };
        this.cpu = cpuSample(this.sample, next, this.sys.cores) ?? this.cpu;
        this.sample = next;
      }
      cx.notify();
    } finally {
      this.busy = false;
    }
  }

  // The whole Mac's CPU, measured over `secs`.
  async load(cx, secs) {
    if (this.loading) return;
    this.loading = true;
    this.total = parseIostat(await out("iostat", ["-n", "0", "-w", String(secs), "-c", "2"], LONG));
    this.asked = true;
    this.loading = false;
    cx.notify();
  }

  // Each process's memory, only while the Memory tab shows (top-mem.js says what a read costs).
  async footprints(cx) {
    if (this.tab !== "mem" || this.topping) return;
    this.topping = true;
    const top = await out("top", TOP_ARGS, LONG);
    if (top) this.foot = parseTop(top);
    this.topping = false;
    cx.notify();
  }

  // Every worktree of the repos this computer's terminals are in, measured one at a time (du is slow on big trees).
  async measure(cx) {
    if (this.sizes || this.measuring) return;
    this.measuring = true;
    this.sizes = {};
    const dirs = [...new Set(terminals().filter((t) => t.state === "live" && t.machine == null && !String(t.address).includes("/"))
      .map((t) => t.foreground?.cwd ?? t.cwd).filter(Boolean))];
    const lists = await Promise.all(dirs.map((d) => out("git", ["-C", d, "worktree", "list", "--porcelain"])));
    this.trees = Object.fromEntries(lists.flatMap((l) => parseWorktrees(l ?? "").map((w, i) =>
      [w.path, { name: i === 0 ? basename(w.path) : w.branch ?? basename(w.path), main: i === 0 }])));
    const paths = [...new Set(lists.flatMap((l) => worktreePaths(l)))];
    this.paths = paths;
    cx.notify();
    for (const p of paths) {
      const kb = parseDu(await out("du", ["-sk", p], { timeout: DU_TIMEOUT_MS }));
      this.sizes = { ...this.sizes, [p]: kb ?? "big" };
      cx.notify();
    }
    setShared("system.du", { at: Date.now(), sizes: this.sizes, trees: this.trees });
    this.measuring = false;
  }

  async close() { this.dialog.closed(); } // status-plus/main.js forwards Herdr's close hook (this copy isn't the View)

  goTo(address) {
    run("agent.focus", { terminal: address });
    run("pane.focus", { terminal: address });
    this.dialog.dismiss(true);
  }

  openPort(pid, port) {
    setShared("ports.open", { key: `${pid}:${port}`, port, at: Date.now() });
    this.dialog.dismiss(true);
  }

  switchTab(k, cx) {
    this.tab = k;
    this.cur = 0;
    this.info = false;
    if (k === "disk") this.measure(cx);
    this.footprints(cx);
    cx.notify();
  }

  key(e, cx) {
    const acts = this.acts ?? [];
    const i = TABS.findIndex(([k]) => k === this.tab);
    if (e.key === "escape" && this.info) { this.info = false; cx.notify(); }
    else if (e.key === "escape") this.dialog.dismiss();
    else if (e.key === "i") { this.info = !this.info; cx.notify(); }
    else if (e.key === "left" || e.key === "right") this.switchTab(TABS[(i + (e.key === "left" ? -1 : 1) + TABS.length) % TABS.length][0], cx);
    else if (e.key === "up" || e.key === "down") { this.cur = Math.max(0, Math.min(acts.length - 1, this.cur + (e.key === "up" ? -1 : 1))); cx.notify(); }
    else if (e.key === "enter") acts[this.cur]?.();
    else return;
    cx.stop_propagation();
  }

  // The program's mark, as Ports and the inbox draw it.
  mark(t, p) {
    if (!p?.icon) return div().size(14).flex_none().rounded(7).border(1).border_color(t.dim);
    if (p.tint && p.tile) return h_flex().size(14).flex_none().rounded(4).bg(p.tile).items_center().justify_center()
      .child(svg(p.icon).size(9).text_color(p.color ?? t.foreground));
    return p.tint ? svg(p.icon).size(14).flex_none().text_color(t.foreground) : image(p.icon).w(14).h(14).flex_none().rounded(4);
  }

  render() {
    const t = theme(), tab = this.tab;
    const ink = { ok: t.muted, warn: t.working, crit: t.blocked };
    const terms = new Map(terminals().map((x) => [x.address, x]));
    const paneOf = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p]));
    const agentOf = new Map(agents().map((a) => [a.address, a]));
    const where = (address) => paneOf.get(address)?.branch || basename(paneOf.get(address)?.cwd ?? terms.get(address)?.foreground?.cwd) || address;
    const byPid = localTerminals(terminals());
    const rowKeys = new Set(shared("ports.rows") ?? []); // chips only for ports Ports has a row for (it opens the card)
    const procs = withMem(this.sample?.procs ?? new Map(), this.foot ?? new Map()), cpuBy = this.cpu?.byPid ?? new Map();
    const acts = [];
    const act = (fn) => { acts.push(fn); return acts.length - 1; };
    const ringed = (i) => i === this.cur;
    const label = TABS.find(([k]) => k === tab)[1];

    const tabs = () => h_flex().h(28).p(2).gap(2).flex_none().rounded(8).bg(t.raised)
      .children(TABS.map(([k, name]) => h_flex().id(`sys-tab-${k}`).flex_1().h_full().items_center().justify_center().rounded(6).text_size(12)
        .cursor_pointer().when(tab === k, (el) => el.bg(t.background).text_color(t.foreground).font_medium())
        .when(tab !== k, (el) => el.text_color(t.muted).hover((x) => x.text_color(t.foreground)))
        .on_click((_e, cx) => this.switchTab(k, cx)).child(name)));

    const about = infoDot(t, { mod: "status-plus", id: tab, open: this.info, onOpen: (open, cx) => { this.info = open; cx.notify(); },
      info: tab === "cpu" ? cpuInfo(this.total) : tab === "mem" ? memInfo(this.vm) : diskInfo(this.disk) });
    // The total, then one bar: `parts` of the whole as [share 0-1, colour].
    const headline = (big, caption, parts, lvl) => v_flex().gap(10).flex_none()
      .child(h_flex().items_baseline().gap(8)
        .child(div().text_size(17).font_semibold().text_color(lvl === "ok" ? t.foreground : ink[lvl]).child(big))
        .child(div().text_size(13).text_color(t.muted).child(caption)).child(about))
      .child(h_flex().h(10).w_full().gap(2).rounded(5).overflow_hidden().bg(t.selected)
        .children(parts.map(([share, color]) => div().h_full().flex_none().bg(color).w(`${Math.max(0, Math.min(100, share * 100))}%`))));
    const key = (color, text) => h_flex().gap(6).items_center().child(div().size(9).rounded(2).bg(color)).child(div().child(text));
    const bar = (share, color) => div().flex_1().min_w(30).h(8)
      .child(div().h_full().rounded(3).bg(color).w(`${Math.max(0, Math.min(100, share * 100))}%`));

    const section = (name, cols = []) => h_flex().flex_none().pt(16).pb(4).px(10).gap(10).items_center().text_size(12).font_semibold().text_color(t.foreground)
      .child(div().flex_1().child(name))
      .children(cols.map(([text, w, align]) => div().w(w).flex_none().font_normal().text_color(t.dim).when(align !== "left", (el) => el.text_right()).child(text)));
    const row = (id, i, children, onClick) => h_flex().id(id).h(ROW_H).px(10).gap(10).flex_none().items_center().rounded(8).text_size(13)
      .when(!!onClick, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(() => onClick()))
      .when(i != null && ringed(i), (el) => el.bg(t.selected))
      .children(children);
    // A row with a second line under it (what runs under an agent, a worktree's path).
    const tall = (id, i, children, under, onClick) => v_flex().id(id).px(10).py(6).gap(2).flex_none().rounded(8).text_size(13)
      .when(!!onClick, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(() => onClick()))
      .when(i != null && ringed(i), (el) => el.bg(t.selected))
      .child(h_flex().gap(10).items_center().children(children))
      .when(Boolean(under), (el) => el.child(under));
    const cell = (text, w, color = t.foreground) => div().w(w).flex_none().text_right().truncate().text_size(12).text_color(color).child(text);
    const quiet = (text) => div().px(10).h(ROW_H).flex().flex_none().items_center().text_size(12).text_color(t.dim).child(text);
    const note = (text, color = t.muted) => div().px(10).pt(8).flex_none().text_size(12).text_color(color).child(text);

    let head, list;
    if (tab === "disk") {
      const d = this.disk, sizes = this.sizes ?? {};
      const items = (this.paths ?? Object.keys(sizes)).map((p) => [p, sizes[p]]).sort((a, b) => (typeof b[1] === "number" ? b[1] : -1) - (typeof a[1] === "number" ? a[1] : -1));
      const most = Math.max(1, ...items.map(([, kb]) => (typeof kb === "number" ? kb : 0)));
      const lvl = d ? level("disk", d.free / d.size) : "ok";
      head = d ? headline(`${fmtDisk(d.free * 1024)} free`, `of ${fmtDisk(d.size * 1024)}`, [[1 - d.free / d.size, ink[lvl]]], lvl) : headline("…", "", [], "ok");
      list = [section("Your worktrees", [["Size", COL.value]]),
        ...(items.length ? items.map(([p, kb]) => {
          const tree = this.trees[p];
          return tall(`du-${p}`, null, [
            svg(`mods/workspace-chrome/${tree?.main ? "folder" : "branch"}.svg`).size(14).flex_none().text_color(t.muted),
            div().w(COL.name).flex_none().truncate().text_color(t.foreground).child(tree?.name ?? basename(p)),
            bar(typeof kb === "number" ? kb / most : 0, t.muted),
            cell(kb == null ? "…" : kb === "big" ? "too big" : fmtDisk(kb * 1024), COL.value, kb == null || kb === "big" ? t.dim : t.foreground),
          ], div().pl(24).whitespace_nowrap().overflow_hidden().text_ellipsis_start().text_size(11.5).text_color(t.dim).child(tilde(p, home())));
        }) : [quiet(this.measuring ? "Finding worktrees…" : "No worktrees in your open terminals")])];
    } else {
      const k = tab === "cpu" ? "cpu" : "mem";
      const all = byAgent(procs, cpuBy, byPid), { shown, rest } = splitAgents(all.rows, all.rest, k);
      const total = this.total, others = k === "cpu" ? (total == null ? rest.cpu : cpuRest(total, shown)) : rest.mem;
      const measuring = k === "cpu" ? !this.cpu : !this.foot;
      const fmt = (v) => (k === "cpu" ? pct(v) : fmtBytes(v * 1024));
      const mine = all.rows.reduce((n, r) => n + r[k], 0), under = agentProcs(procs, cpuBy, byPid, k);
      // The whole bar: the Mac's used share, the agents' part of it first (the two reads can disagree: never more).
      const used = k === "cpu" ? (total ?? 0) / 100 : this.mem ? this.mem.used / this.mem.total : 0;
      const ours = Math.min(used, measuring ? 0 : k === "cpu" ? mine / 100 : this.mem ? (mine * 1024) / this.mem.total : 0);
      const lvl = k === "cpu" ? (total == null ? "ok" : level("cpu", total)) : this.mem ? level("mem", this.mem.pressure) : "ok";
      const parts = [[ours, t.foreground], [used - ours, lvl === "ok" ? t.dim : ink[lvl]]];
      head = tab === "cpu"
        ? (total != null ? headline(pct(total), `of ${this.sys?.cores ?? "?"} cores`, parts, lvl) : headline("–", this.asked ? "iostat gave no figure" : "measuring", [], "ok"))
        : (this.mem ? headline(`${fmtBytes(this.mem.used)} of ${fmtBytes(this.mem.total)}`, "in use", parts, lvl) : headline("…", "", [], "ok"));
      const most = Math.max(1e-9, others, ...shown.map((r) => r[k]));
      const agentRows = shown.map((r) => {
        const i = act(() => this.goTo(r.address)), what = (under.get(r.address) ?? []).map(([name, v]) => `${name} ${fmt(v)}`).join(", ");
        return tall(`ag-${r.address}`, i, [
          this.mark(t, agentOf.get(r.address)?.program ?? terms.get(r.address)?.program),
          div().w(COL.name).flex_none().truncate().text_color(t.foreground).child(where(r.address)),
          bar(measuring ? 0 : r[k] / most, t.foreground), cell(fmt(r[k]), COL.value),
        ], what && div().pl(24).truncate().text_size(12).text_color(t.muted).child(what), () => this.goTo(r.address));
      });
      const procRows = measuring ? [] : topProcs(procs, cpuBy, k, TOP_N).map((p) => {
        const owner = chainOwner(p.pid, procs, byPid), port = chipPort(p.pid, this.ports.get(p.pid), rowKeys);
        const i = port ? act(() => this.openPort(p.pid, port)) : null;
        return row(`pr-${p.pid}`, i, [
          h_flex().flex_1().min_w(0).gap(8).items_center()
            .child(div().min_w(0).truncate().text_color(t.foreground).child(basename(p.comm)))
            .when(!!port, (el) => el.child(h_flex().id(`pr-port-${p.pid}`).flex_none().h(18).px(5).items_center().rounded(4).border(1).border_color(t.border)
              .text_size(11).text_color(t.muted).cursor_pointer().hover((x) => x.text_color(t.foreground))
              .tooltip("Open its port card").on_click((_e, cx) => { cx.stop_propagation(); this.openPort(p.pid, port); }).child(`:${port}`))),
          div().w(COL.owner).flex_none().truncate().text_size(12).text_color(t.dim).child(owner ? where(owner) : "—"),
          cell(k === "cpu" ? pct(cpuBy.get(p.pid) ?? 0) : fmtBytes(p.mem * 1024), COL.value),
        ], port ? () => this.openPort(p.pid, port) : null);
      });
      const swap = this.mem?.swap != null ? ` ${fmtBytes(this.mem.swap)} is swapped to disk, and the figures below count it.` : "";
      list = [
        h_flex().flex_none().px(10).pt(10).gap(16).items_center().text_size(12).text_color(t.muted)
          .child(key(t.foreground, "Your agents")).child(key(lvl === "ok" ? t.dim : ink[lvl], "Everything else")),
        ...(k === "mem" && this.mem ? [note(`Pressure is ${this.mem.pressure}.${swap}`, lvl === "ok" ? t.muted : ink[lvl])] : []),
        ...(k === "cpu" && lvl !== "ok" ? [note("This Mac's cores are nearly all busy.", ink[lvl])] : []),
        section("By agent"),
        ...(agentRows.length ? agentRows : [quiet(measuring ? "Measuring…" : "No agent is using much")]),
        row("ag-rest", null, [div().size(14).flex_none(), div().w(COL.name).flex_none().text_color(t.dim).child("Everything else"),
          bar(measuring ? 0 : others / most, t.input), cell(measuring ? "…" : fmt(others), COL.value, t.dim)]),
        section("Top processes", [["Started by", COL.owner, "left"], [k === "cpu" ? "CPU" : "Memory", COL.value]]),
        ...procRows,
      ];
    }
    this.acts = acts;
    this.cur = Math.min(this.cur, Math.max(0, acts.length - 1));

    // A centred dialog of fixed size (as the port card): header, headline, then the lists scroll inside.
    return v_flex().id("system-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(PAD).gap(GAP).rounded(10).bg(t.popover).text_size(13)
      .child(h_flex().flex_none().h(28).gap(12).items_center()
        .child(div().flex_1().when(this.tabbed, (el) => el.child(tabs()))
          .when(!this.tabbed, (el) => el.text_size(15).font_semibold().text_color(t.foreground).child(label)))
        .child(this.dialog.escChip(t)))
      .child(head)
      .child(v_flex().id(`sys-list-${tab}`).flex_1().min_h(0).mx(-10).overflow_y_scrollbar().children(list));
  }
}
