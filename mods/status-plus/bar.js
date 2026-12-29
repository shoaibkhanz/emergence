// The status bar: Herdr 0.1.15's workspace-status (MIT), plus on the left the focused pane's branch and what it still
// holds (a click opens Changes), and on the right the focused agent's model and context (context.py; a click on the
// meter or the command `status-plus.context` opens the context popup) and this Mac's CPU, memory, disk and (on battery)
// battery in words, each opening the System popup (popup.js, this mod opened as a popup) on its tab. lib.js parses,
// decides and fits the words to the width; this file polls and draws. Nothing animates; it re-renders only when a shown
// number or colour changes.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window as herdrWindow, keys, exec, home, openOverlay, shared, focused, terminals, appHome, nextCommand } from "herdr";
import { parseVmStat, memUsed, parseSysctl, parseDf, parseBattery, parseIostat, barSegments, ctxHarness, barFit, barWords, leftWords } from "./lib.js";
import { parseStatus, READ } from "./git-read.js"; // shared/git-read.js
import { needYou, subAgents } from "./waiting.js";
import { windowSize, zoom } from "./window-fit.js";
import { readCard } from "./card.js";

const FAST_MS = 5000; // vm_stat, sysctl, iostat; the agent's context
const SLOW_MS = 60000; // df, pmset
const FOCUS_MS = 500; // how soon a change of focused terminal reads that agent's context
const CPU_ARGS = ["-n", "0", "-w", "4", "-c", "2"]; // the Mac's CPU over 4 s of every 5
const CPU_SAMPLES = 2; // the bar's CPU is the mean of the last two samples (10 s)
const EXEC = { timeout: 4000 }, CPU_EXEC = { timeout: 8000 };
const GIT_EXEC = { timeout: 8000 };
const AHEAD_MS = 5000; // how long a card's read made ahead of a click is still used
const OPEN_MS = 1500; // a card whose log takes longer opens without it, and fills in
const METER_W = 84;
// Names from a repo are drawn without the characters that could disguise them.
const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, "");
const POPUP = { width: 480, height: 640, share: 0.8 }; // a centred dialog, as the port card; at most 80% of the window high

export const levelInk = (t) => ({ ok: t.muted, warn: t.working, near: t.accent, crit: t.blocked, off: t.dim }); // near: the context meter's orange

// A command's stdout, or null when it's missing, failed or timed out (that number then isn't shown).
async function run_(cmd, args, opts = EXEC) {
  const r = await exec(cmd, args, opts).catch(() => null);
  return r?.code === 0 ? r.stdout : null;
}

const isOn = () => shared("status.system") !== false; // Emergence settings: off, nothing is shown or polled
const ctxOn = () => shared("status.context") !== false; // the same, for the agent's context

// context.py's answer for a terminal: null for a pane with no Claude Code, omp, Codex or pi, or on another machine (its pids are
// that machine's); { harness, error } when it couldn't be read.
function requestOf(term) {
  const t = terminals().find((x) => x.address === term), h = ctxHarness(t, agents().find((a) => a.address === term));
  if (!t || !h || t.machine != null || term.includes("/")) return null;
  return { harness: h, pid: t.foreground?.pid ?? t.pid, cwd: t.foreground?.cwd ?? null };
}

async function readContext(term, request) {
  if (!request) return null;
  const h = request.harness, req = JSON.stringify(request);
  const r = await exec("python3", ["-B", `${appHome()}/mods/status-plus/context.py`, "--json", req], EXEC).catch(() => null);
  try {
    return r?.code === 0 ? JSON.parse(r.stdout) : { harness: h, error: "context.py didn't answer" };
  } catch {
    return { harness: h, error: "context.py's answer didn't parse" };
  }
}

export class Bar {
  constructor(cx) {
    this.cpus = []; // the last CPU_SAMPLES totals
    this.term = null; // the last focused terminal, whose branch the left side names
    this.width = Infinity;
    this.fast(cx);
    this.load(cx);
    this.slow(cx);
    this.git(cx);
    cx.timer.every(FAST_MS, (cx) => this.git(cx));
    cx.timer.every(FAST_MS, (cx) => this.fast(cx));
    cx.timer.every(FAST_MS, (cx) => this.load(cx));
    cx.timer.every(SLOW_MS, (cx) => this.slow(cx));
    cx.timer.every(FAST_MS, (cx) => this.context(cx));
    cx.timer.every(FOCUS_MS, (cx) => this.watch(cx));
    cx.spawn(async () => {
      for (let c; (c = await nextCommand()) != null;) if (c === "context" || c === "model") this.openCard(c, cx);
    });
  }

  // The context card, for the answer the bar shows (none when it shows none, or "–").
  openContext(cx) { this.openCard("context", cx); }

  // A card's read of the log, begun when the pointer reaches the words that open it.
  readAhead(card) {
    const { request, term } = this.ctx ?? {}, a = this.ahead;
    if (a?.card === card && a.term === term && Date.now() - a.at < AHEAD_MS) return a.read;
    this.ahead = { card, term, at: Date.now(), read: request ? readCard(card, request) : Promise.resolve(null) };
    return this.ahead.read;
  }

  // Opened once its log is read, so it opens at its full size instead of growing into it.
  openCard(popup, cx) {
    const { answer, request, term } = this.ctx ?? {};
    if (this.opening || !this.segs().ctx || !answer || answer.error) return;
    this.opening = true;
    const late = new Promise((ok) => cx.timer.after(OPEN_MS, () => ok(null)));
    cx.spawn(async () => {
      const read = await Promise.race([this.readAhead(popup), late]);
      this.opening = false;
      const status = agents().find((a) => a.address === term)?.status;
      openOverlay({ mod: "status-plus", kind: "window", key: "status-card", // one key: a card takes the other's place
        props: { popup, answer, request, read, live: status === "working" || status === "blocked" } });
    });
  }

  // The focused terminal's context, kept with that terminal; with a panel or mod pane (no terminal) focused, the last
  // terminal's, still read.
  async context(cx) {
    const term = focused()?.terminal ?? this.ctx?.term;
    if (this.ctxBusy || !ctxOn() || !term) return;
    this.ctxBusy = true;
    try {
      const request = requestOf(term);
      this.ctx = { term, request, answer: await readContext(term, request) };
      this.changed(cx);
    } finally {
      this.ctxBusy = false;
    }
  }

  // The branch of the focused pane's folder, what isn't committed and what is on no remote. Not a repo, or git failed:
  // null, and the space's own branch is named alone.
  async git(cx) {
    const address = focused()?.terminal ?? this.term, t = address && terminals().find((x) => x.address === address);
    const cwd = t?.foreground?.cwd ?? t?.cwd;
    this.term = address ?? null;
    if (!cwd || this.gitting === address) return;
    this.gitting = address;
    const run = async (args) => {
      const r = await exec("git", [...READ, "-C", cwd, ...args], { ...GIT_EXEC, on: t.machine ?? undefined }).catch(() => null);
      return r?.code === 0 ? r.stdout : null;
    };
    try {
      const text = await run(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]);
      const s = text == null ? null : parseStatus(text);
      let unpushed = s?.ahead ?? 0;
      // No upstream to be ahead of: count the commits no remote has, in a repo that has a remote.
      if (s?.oid && !text.includes("# branch.ab ") && (await run(["for-each-ref", "--count=1", "refs/remotes"]))?.trim())
        unpushed = Number((await run(["rev-list", "--count", "HEAD", "--not", "--remotes"]))?.trim()) || 0;
      if (this.term === address) this.repo = s && { term: address, branch: s.branch, left: leftWords(s.changed + s.fresh + s.conflicts, unpushed) };
      this.changed(cx);
    } finally {
      if (this.gitting === address) this.gitting = null;
    }
  }

  // Read at once when the focused terminal changes; switched off, forget the context, so switching on reads afresh.
  watch(cx) {
    const at = focused()?.terminal;
    if (at && at !== this.term) this.git(cx);
    if (!ctxOn()) {
      if (this.ctx) { this.ctx = null; this.changed(cx); }
      return;
    }
    const term = focused()?.terminal;
    if (term && term !== this.ctx?.term) this.context(cx);
  }

  async fast(cx) {
    if (this.busy || !isOn()) return;
    this.busy = true;
    try {
      const [vm, sys] = await Promise.all([
        run_("vm_stat", []),
        run_("sysctl", ["-n", "hw.memsize", "hw.ncpu", "kern.memorystatus_vm_pressure_level"]),
      ]);
      const s = sys && parseSysctl(sys), v = vm && parseVmStat(vm);
      this.mem = s && v ? { used: memUsed(v), total: s.total, pressure: s.pressure } : null;
      this.changed(cx);
    } finally {
      this.busy = false;
    }
  }

  // The Mac's CPU. Apart from fast(), since iostat answers only when its 4 s are over.
  async load(cx) {
    if (this.loading || !isOn()) return;
    this.loading = true;
    try {
      const cpu = parseIostat(await run_("iostat", CPU_ARGS, CPU_EXEC));
      this.cpus = cpu == null ? [] : [...this.cpus, cpu].slice(-CPU_SAMPLES);
      this.changed(cx);
    } finally {
      this.loading = false;
    }
  }

  async slow(cx) {
    if (!isOn()) return;
    const [df, batt] = await Promise.all([run_("df", ["-k", home()]), run_("pmset", ["-g", "batt"])]);
    this.disk = df && parseDf(df);
    this.battery = batt && parseBattery(batt);
    this.changed(cx);
  }

  segs() {
    const cpu = this.cpus.length ? this.cpus.reduce((a, b) => a + b, 0) / this.cpus.length : null;
    return barSegments({ system: isOn(), context: ctxOn() }, { cpu, mem: this.mem, disk: this.disk, battery: this.battery },
      this.ctx, focused()?.terminal ?? null);
  }

  // Everything the bar says, before it's fitted to the width.
  data() {
    const space = spaces().find((s) => s.active), repo = this.repo?.term === this.term ? this.repo : null;
    // With the sub-agents an agent started itself, as the Inbox counts them, so nobody who needs you is left out.
    const list = agents(), known = new Set(list.map((a) => a.address));
    const branch = repo?.branch ?? space?.branch;
    return { ...this.segs(), machine: space?.machine ? clean(space.machine) : null, branch: branch ? clean(branch) : null,
      left: repo?.left ?? null, agents: list.length + subAgents(terminals(), known).length, needs: needYou(list, terminals()), ...this.hint() };
  }

  // Re-render only when what the bar shows changes.
  changed(cx) {
    const sig = JSON.stringify([this.segs(), this.repo, this.width]);
    if (sig !== this.sig) { this.sig = sig; cx.notify(); }
  }

  // The palette key as actually bound, not a hardcoded one; without a binding the hint stays useful ("commands")
  // instead of lying. (Herdr's own.)
  hint() {
    const mac = herdrWindow()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return { hint: key ? `${key}  commands` : "commands", key: key ?? "commands" };
  }

  // tabs: the popup offers its own only when the bar doesn't show all three figures.
  open(tab, tabs) {
    const h = Math.min(POPUP.height, Math.round(windowSize().height * POPUP.share));
    openOverlay({ mod: "status-plus", kind: "window", key: "status-popup", width: POPUP.width, height: h, props: { popup: true, tab, tabs } });
  }

  render(cx) {
    if (isOn() && this.off) cx.timer.after(0, (cx) => { this.fast(cx); this.load(cx); this.slow(cx); }); // back on: fresh numbers at once
    this.off = !isOn();
    const t = theme(), d = this.data(), w = barWords(d, barFit(d, this.width)), c = d.ctx;
    const ink = levelInk(t), strong = (level) => (level === "ok" ? t.foreground : ink[level]);
    const label = (icon, text) => h_flex().gap(6).items_center().flex_none().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const word = (text, color) => div().flex_none().when(Boolean(color), (el) => el.text_color(color)).child(text);
    const button = (id, onClick) => h_flex().id(id).h(22).px(8).gap(6).items_center().rounded(6)
      .when(Boolean(onClick), (el) => el.cursor_pointer().hover((x) => x.bg(t.raised).text_color(t.foreground)).on_click(onClick));
    const figures = ["cpu", "mem", "disk"].every((id) => w.system.some((s) => s.id === id));
    const meter = () => div().w(METER_W).h(2).flex_none().rounded(1).bg(t.selected)
      .child(div().h_full().rounded(1).bg(c.level === "ok" ? t.foreground : ink[c.level]).w(Math.round(METER_W * c.fill)));
    return h_flex().id("status-plus").size_full().px(8).gap(4).items_center().bg(t.chrome).text_size(12).text_color(t.muted)
      .whitespace_nowrap().overflow_hidden()
      .on_size_change((size, cx) => {
        const width = Math.round(size.width / zoom());
        if (width !== this.width) { this.width = width; this.changed(cx); }
      })
      .when(Boolean(w.machine), (el) => el.child(div().px(6).child(label("server", w.machine)))) // this computer goes without saying
      .when(Boolean(w.branch), (el) => el.child(button("status-branch", () => run("tabs-plus.git-changes")).min_w(0)
        .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none())
        .child(div().min_w(0).truncate().text_color(t.foreground).child(w.branch))
        .when(Boolean(w.left), (x) => x.child(word(w.left)))))
      .child(h_flex().px(6).gap(6).items_center().flex_none().child(div().size(6).rounded(3).bg(t.dim)).child(w.agents)
        .when(Boolean(w.needs), (el) => el.child(word(w.needs, t.blocked))))
      .child(div().flex_1())
      .when(Boolean(w.here), (el) => el.child(word(w.here, t.dim)))
      .when(Boolean(w.model), (el) => el.child(button("status-model", c?.level !== "off" ? (_e, cx) => this.openCard("model", cx) : null).flex_none().on_hover((on) => { if (on && c?.level !== "off") this.readAhead("model"); })
        .child(word(w.model, t.foreground)).when(Boolean(w.effort), (x) => x.child(word(w.effort)))))
      .when(Boolean(c), (el) => el.child(button("sys-ctx", c?.level !== "off" ? (_e, cx) => this.openContext(cx) : null).flex_none().on_hover((on) => { if (on && c?.level !== "off") this.readAhead("context"); })
        .when(c?.level !== "off" && Boolean(c?.share), (x) => x.child(meter()))
        .child(word(w.share, strong(c?.level))).when(Boolean(w.to), (x) => x.child(word(w.to)))))
      .children(w.system.map((s) => button(`sys-${s.id}`, () => this.open(s.id === "battery" ? "cpu" : s.id, !figures)).flex_none()
        .child(word(s.label)).child(word(s.value, strong(s.level)))
        .when(Boolean(s.tail), (x) => x.child(word(s.tail)))))
      .child(div().id("palette").px(6).flex_none().text_color(t.dim).cursor_pointer().on_click(() => run("app.palette")).child(w.hint));
  }
}
