// System's numbers, as pure functions over recorded command output: memory, pressure, swap, disk, battery, the Mac's
// CPU (iostat) and each process's (two `ps` samples). main.js runs the commands and draws; lib.test.js pins every parser and rule.
import { ctxMeter, kTok } from "./ctx-meter.js";
import { harnessOf } from "./harness.js"; // shared/harness.js

const MB = 1024 * 1024;
const PRESSURE = { 1: "normal", 2: "warn", 4: "critical" };

// ---- Parsers ----

// `vm_stat` -> page counts, at the page size its first line states (16384 on Apple silicon, not 4096).
export function parseVmStat(text) {
  const page = Number(/page size of (\d+) bytes/.exec(text ?? "")?.[1]);
  if (!page) return null;
  const pages = (label) => Number(new RegExp(`^${label}:\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0);
  return { page, app: pages("Anonymous pages") - pages("Pages purgeable"), wired: pages("Pages wired down"), compressed: pages("Pages occupied by compressor") };
}

// Activity Monitor's "Memory Used": app memory (anonymous pages, less what can be purged), wired and compressed. Never
// the file cache, which macOS gives back when it's needed.
export const memUsed = (vm) => (vm.app + vm.wired + vm.compressed) * vm.page;

// `sysctl -n hw.memsize hw.ncpu kern.memorystatus_vm_pressure_level` -> { total, cores, pressure }.
export function parseSysctl(text) {
  const [total, cores, level] = (text ?? "").trim().split(/\s+/).map(Number);
  if (!total || !cores) return null;
  return { total, cores, pressure: PRESSURE[level] ?? "normal" };
}

// `sysctl -n vm.swapusage` -> bytes used.
export function parseSwap(text) {
  const m = /used = ([\d.]+)([MG])/.exec(text ?? "");
  return m ? Math.round(Number(m[1]) * (m[2] === "G" ? 1024 * MB : MB)) : null;
}

// `df -k <path>` -> { size, free } in KB, from the last line (size, used, available are fields 2–4).
export function parseDf(text) {
  const last = (text ?? "").trim().split("\n").pop() ?? "";
  const f = last.trim().split(/\s+/);
  const size = Number(f[1]), free = Number(f[3]);
  return size > 0 && Number.isFinite(free) ? { size, free } : null;
}

// `pmset -g batt` -> { onBattery, percent }, or null without a battery.
export function parseBattery(text) {
  const pct = /(\d+)%/.exec(text ?? "");
  if (!pct) return null;
  return { onBattery: /'Battery Power'/.test(text), percent: Number(pct[1]) };
}

// `iostat -n 0 -w <s> -c 2` -> the whole Mac's CPU (0–100) over its last line's interval: all but idle. ps can't say
// it: it misses the kernel, and whatever starts and ends between two looks (half the work while tests run). Its
// columns (user, system, idle) are 3 wide and may touch.
export function parseIostat(text) {
  const m = /^[ \d]{3}[ \d]{3}([ \d]{3}) /.exec((text ?? "").trimEnd().split("\n").pop());
  return m?.[1].trim() ? 100 - Number(m[1]) : null;
}

// ps's cumulative CPU time (m:ss.cc, h:mm:ss[.cc], d-hh:mm:ss) -> seconds.
export function parseCpuTime(s) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec((s ?? "").trim());
  if (!m) return null;
  const [, d = 0, h = 0, min, sec] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec);
}

// `ps -axo pid=,ppid=,time=,comm=` -> Map pid -> { pid, ppid, cpu (s), comm }. comm is last: on macOS
// it's a full path that may hold spaces.
export function parseProcs(text) {
  const out = new Map();
  for (const line of (text ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
    const cpu = m && parseCpuTime(m[3]);
    if (!m || cpu == null) continue;
    const pid = Number(m[1]);
    out.set(pid, { pid, ppid: Number(m[2]), cpu, comm: m[4].trim() });
  }
  return out;
}

// Those processes with each one's footprint (KB, from top-mem.js) as mem.
export const withMem = (procs, kb) => new Map([...procs].map(([pid, p]) => [pid, { ...p, mem: kb.get(pid) ?? 0 }]));

// ---- CPU ----

// CPU between two samples ({ at: ms, procs }): each pid's CPU time grown over the wall time and the cores, as a share
// of the whole machine (0–100). `ps -ax` lists every process, so a pid missing from the last sample started since,
// and all its time is this interval's (as is a reused pid's, whose time went down). One pid never counts more than the
// whole interval. Null on the first poll or when no time passed.
// Children that start and exit between two polls are never seen: the Mac's own total comes from parseIostat.
export function cpuSample(prev, next, cores) {
  if (!prev || !next || next.at <= prev.at || !cores) return null;
  const capacity = ((next.at - prev.at) / 1000) * cores;
  const byPid = new Map();
  let total = 0;
  for (const [pid, p] of next.procs) {
    const before = prev.procs.get(pid);
    const grown = before && p.cpu >= before.cpu ? p.cpu - before.cpu : p.cpu;
    if (grown <= 0) continue;
    const pct = (Math.min(grown, capacity) / capacity) * 100;
    byPid.set(pid, pct);
    total += pct;
  }
  return { total: Math.min(100, total), byPid };
}

// ---- Who uses it ----

const MAX_HOPS = 64;
const GB = 1024 * MB;
const VISIBLE = { cpu: 1, memKB: 100 * 1024 }; // a By-agent row: at least 1% CPU or 100 MB

// Shell and foreground pids of this computer's live terminals -> the top-level agent's address (a sub-agent counts for
// the agent that started it). Remote terminals carry a machine and a "<machine>/" address; their pids are another
// machine's.
export function localTerminals(terminals) {
  const local = (terminals ?? []).filter((t) => t.state === "live" && t.machine == null && !String(t.address ?? "").includes("/"));
  const out = new Map();
  for (const t of local) {
    const top = t.parent ?? t.address;
    if (t.pid) out.set(t.pid, top);
    if (t.foreground?.pid) out.set(t.foreground.pid, top);
  }
  return out;
}

// The first terminal on a process's parent chain, or null.
export function chainOwner(pid, procs, byPid) {
  const seen = new Set();
  for (let p = pid, hops = 0; p > 1 && hops < MAX_HOPS && !seen.has(p); hops++) {
    if (byPid.has(p)) return byPid.get(p);
    seen.add(p);
    p = procs.get(p)?.ppid;
  }
  return null;
}

// Every process's CPU (cpu: Map pid -> %) and memory (KB) summed into its owning agent; the rest apart.
export function byAgent(procs, cpu, byPid) {
  const sums = new Map(), rest = { cpu: 0, mem: 0 };
  for (const [pid, p] of procs) {
    const address = chainOwner(pid, procs, byPid), c = cpu?.get(pid) ?? 0;
    if (!address) { rest.cpu += c; rest.mem += p.mem ?? 0; continue; }
    const s = sums.get(address) ?? { address, cpu: 0, mem: 0 };
    sums.set(address, { ...s, cpu: s.cpu + c, mem: s.mem + (p.mem ?? 0) });
  }
  return { rows: [...sums.values()], rest };
}

// The rows worth showing, largest first by the tab's own measure ("cpu": ≥ 1%, "mem": ≥ 100 MB).
const worth = (r, key) => (key === "cpu" ? r.cpu >= VISIBLE.cpu : r.mem >= VISIBLE.memKB);
export const visibleAgents = (rows, key) => rows.filter((r) => worth(r, key)).sort((a, b) => b[key] - a[key]);

// The By-agent rows for a tab, and "Everything else" with the agents left out added in, so the rows add up.
export function splitAgents(rows, rest, key) {
  const left = rows.filter((r) => !worth(r, key));
  return { shown: visibleAgents(rows, key),
    rest: left.reduce((acc, r) => ({ cpu: acc.cpu + r.cpu, mem: acc.mem + r.mem }), { ...rest }) };
}

// The CPU tab's "Everything else": the Mac's total less the agents shown, so the kernel and short-lived processes are in it.
export const cpuRest = (total, shown) => Math.max(0, total - shown.reduce((sum, r) => sum + r.cpu, 0));

// The port a process's chip opens: the first of its ports Ports has a row for (rowKeys: "pid:port"), else none.
export const chipPort = (pid, ports, rowKeys) => (ports ?? []).find((port) => rowKeys.has(`${pid}:${port}`));

// The n processes using the most CPU (cpu: Map pid -> %) or memory.
export function topProcs(procs, cpu, key, n = 8) {
  const value = (p) => (key === "cpu" ? cpu?.get(p.pid) ?? 0 : p.mem ?? 0);
  return [...procs.values()].sort((a, b) => value(b) - value(a)).slice(0, n);
}

// Each agent's processes by name, the largest first by the tab's measure ("cpu": %, from 0.5; "mem": KB, from 20 MB):
// Map address -> [[name, value]], at most `n` each.
export function agentProcs(procs, cpu, byPid, key, n = 3) {
  const least = key === "cpu" ? 0.5 : 20 * 1024, sums = new Map();
  for (const [pid, p] of procs) {
    const address = chainOwner(pid, procs, byPid), value = key === "cpu" ? cpu?.get(pid) ?? 0 : p.mem ?? 0;
    if (!address || !value) continue;
    const name = p.comm.split("/").pop(), of = sums.get(address) ?? new Map();
    sums.set(address, of.set(name, (of.get(name) ?? 0) + value));
  }
  return new Map([...sums].map(([address, of]) => [address, [...of].filter(([, v]) => v >= least).sort((a, b) => b[1] - a[1]).slice(0, n)]));
}

// ---- The bar ----

const LEVELS = {
  cpu: (v) => (v >= 80 ? "warn" : "ok"),
  mem: (v) => ({ warn: "warn", critical: "crit" })[v] ?? "ok", // memory pressure, never "used"
  disk: (v) => (v < 0.05 ? "crit" : v < 0.1 ? "warn" : "ok"), // fraction free
  battery: (v) => (v < 10 ? "crit" : v < 20 ? "warn" : "ok"),
};
export const level = (kind, value) => LEVELS[kind](value);

export const fmtBytes = (b) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.round(b / MB)} MB`);
// Disks count in thousands, as Finder and Disk Utility do (memory doesn't).
export const fmtDisk = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

// Disk in the bar: whole GB, as a person reads it at a glance.
const freeDisk = (b) => (b >= 1e10 && b < 1e12 ? `${Math.round(b / 1e9)} GB` : fmtDisk(b));

// What the bar says about this Mac, in words and numbers: CPU ("–" until two samples), memory and disk, and battery
// (only on battery). value and tail are drawn apart (the tail is quieter); short is the value once the tail is given up.
// A part whose command failed (null) isn't shown.
export function segments({ cpu, mem, disk, battery }) {
  const out = [{ id: "cpu", label: "CPU", value: cpu == null ? "–" : `${Math.round(cpu)}%`, level: cpu == null ? "ok" : level("cpu", cpu) }];
  if (mem) {
    const used = (mem.used / GB).toFixed(1), total = `${Math.round(mem.total / GB)} GB`;
    out.push({ id: "mem", label: "Memory", value: used, tail: `of ${total}`, short: `${used} GB`, level: level("mem", mem.pressure) });
  }
  if (disk) out.push({ id: "disk", label: "Disk", value: freeDisk(disk.free * 1024), tail: "free", level: level("disk", disk.free / disk.size) });
  if (battery?.onBattery) out.push({ id: "battery", label: "Battery", value: `${battery.percent}%`, level: level("battery", battery.percent) });
  return out;
}

// What the branch still holds, from parseStatus and the count of commits on no remote: in words, and the short form.
export function leftWords(changed, unpushed) {
  const long = [changed > 0 && `${changed} not committed`, unpushed > 0 && `${unpushed} not pushed`].filter(Boolean);
  if (!long.length) return null;
  return { long: long.join(", "), short: [changed > 0 && `±${changed}`, unpushed > 0 && `↑${unpushed}`].filter(Boolean).join(" ") };
}

// ---- Fitting the bar ----

// What the bar gives up as it narrows, first to last; whole words and figures go, none is cut. Only past the last may
// the branch's name be shortened. CPU, the context meter and "needs you" never go.
export const GIVE_UP = ["to", "effort", "of", "hint", "disk", "mem", "left", "battery", "agents", "model"];

// The words the bar draws once `gone` (a Set of GIVE_UP names) is given up. d: { machine, branch, left, agents, needs,
// ctx, system, hint, key }.
export function barWords(d, gone) {
  const has = (k) => !gone.has(k), c = d.ctx;
  return {
    machine: d.machine ?? null, here: d.machine ? "This Mac" : null, branch: d.branch ?? null,
    left: d.branch && d.left ? (has("left") ? d.left.long : d.left.short) : null,
    agents: has("agents") ? `${d.agents} agent${d.agents === 1 ? "" : "s"}` : `${d.agents}`,
    needs: d.needs > 0 ? `${d.needs} need${d.needs === 1 ? "s" : ""} you` : null,
    model: c && has("model") ? c.name : null, effort: c?.effort && has("effort") && has("model") ? `${c.effort} effort` : null,
    share: c ? c.share ?? c.text ?? null : null, to: c?.share && has("to") ? "to compacting" : null,
    system: d.system.filter((s) => has(s.id)).map((s) => (has("of") ? s : { ...s, tail: null, value: s.short ?? s.value })),
    hint: has("hint") ? d.hint : d.key,
  };
}

// The words' width in px, estimated (a mod can't measure text): Geist 12 is about 6.4 px a character.
const CHAR = 6.4, PAD = 16, GAP = 4, ICON = 20, METER = 91;
export function barWidth(w) {
  const text = (...s) => s.filter(Boolean).join(" ").length * CHAR;
  const item = (extra, ...s) => (s.some(Boolean) ? PAD + GAP + extra + text(...s) : 0);
  return PAD + item(ICON, w.machine) + item(0, w.here) + item(ICON, w.branch, w.left) + item(ICON, w.agents, w.needs)
    + item(0, w.model, w.effort) + item(w.share ? METER : 0, w.share, w.to)
    + w.system.reduce((n, s) => n + item(0, s.label, s.value, s.tail), 0) + item(0, w.hint);
}

export function barFit(d, width) {
  const gone = new Set();
  for (const step of GIVE_UP) {
    if (barWidth(barWords(d, gone)) <= width) break;
    gone.add(step);
  }
  return gone;
}

// ---- The focused agent's context (context.py reads it) ----

const CTX_READ = ["claude", "omp", "codex", "pi"]; // the harnesses context.py reads; OpenCode: not yet
const CTX_NAMES = { claude: "Claude", omp: "omp", codex: "Codex", pi: "pi" };
export const CTX_DOTS = 32; // the meter: 2 rows × 16 columns, filled column by column
export function ctxHarness(term, agent) {
  const h = harnessOf(agent?.app, term?.program?.key);
  return CTX_READ.includes(h) ? h : null;
}

// context.py's answer -> the model and its context meter: the name and effort, the share of the compaction point
// ("69%", with `fill` 0-1 for the bar) and the level (ctx-meter.js). Without a point, the tokens used; "–" and dim
// ("off") with the reason when it wasn't read.
export function ctxSegment(c) {
  if (!c) return null;
  const agent = CTX_NAMES[c.harness];
  if (c.error) return { id: "ctx", name: agent, lit: 0, text: "–", level: "off", tip: `${agent}: ${c.error}` };
  const seg = { id: "ctx", name: c.name || agent, effort: c.effort ?? null, lit: 0 };
  const { short, long, win, ...meter } = ctxMeter(c, CTX_DOTS / 2, agent);
  const tip = c.point ? `${c.estimate ? "~" : ""}${kTok(Math.max(0, c.point - c.used))} left before it compacts` : "Where it compacts is unknown";
  const share = c.point ? { share: short, fill: Math.min(1, c.used / c.point) } : { text: short, fill: 0 };
  return { ...seg, ...meter, ...share, tip: `${tip}. Click for details.` };
}

const CTX_TITLES = { claude: "Claude Code", omp: "omp", codex: "Codex", pi: "pi" };

// context.py's answer -> the context popup's header: the harness and model, the level (the bar's) and what set the point.
export function ctxDetail(c) {
  return { title: CTX_TITLES[c.harness], model: c.model ?? "model unknown", level: ctxSegment(c).level, setBy: c.set_by ?? c.source ?? "unknown" };
}

// The popup's legend, a [kind, label, value] for each part of the grid: used (with its share of the point), what's left
// before the point and the window past it ("~" on an estimate). Without a point, what's left in the window.
export function ctxLegend(c) {
  const about = c.estimate ? "~" : "", used = ["used", "Used", c.point ? `${kTok(c.used)} · ${Math.round(100 * c.used / c.point)}%` : kTok(c.used)];
  if (!c.point) return [used, ...(c.window ? [["left", "Left in the window", kTok(Math.max(0, c.window - c.used))]] : [])];
  return [used, ["left", "Left before it compacts", `${about}${kTok(Math.max(0, c.point - c.used))}`],
    ...(c.window > c.point ? [["past", "Past the compaction point", `${about}${kTok(c.window - c.point)}`]] : [])];
}

// The popup's grid: the status bar's meter in 4 rows of slightly bigger dots, kept compact (it doesn't fill the popup).
// Without a point, the dots stand for the window, with no line; with neither, no grid.
export const CTX_GRID = { rows: 4, cols: 56, size: 5, gap: 2 };
export function ctxGrid(c) {
  const g = c.point ? c : c.window ? { ...c, point: c.window, window: null } : null;
  return g && ctxMeter(g, CTX_GRID.cols, "", CTX_GRID.rows);
}

// The bar's two parts, each behind its own switch: the context read for terminal ctx.term (kept while a panel or mod
// pane, with no terminal, has focus), and this Mac's figures.
export function barSegments({ system, context }, state, ctx, focus) {
  return { ctx: context && ctx && (!focus || focus === ctx.term) ? ctxSegment(ctx.answer) : null, system: system ? segments(state) : [] };
}

// ---- The popup's Disk and ports ----

// `git worktree list --porcelain` -> every worktree's path (a bare repository has none to measure).
export function worktreePaths(text) {
  return (text ?? "").split(/\n\n+/).map((block) => ({ path: /^worktree (.+)$/m.exec(block)?.[1], bare: /^bare$/m.test(block) }))
    .filter((w) => w.path && !w.bare).map((w) => w.path);
}

// `du -sk <path>` -> KB, or null.
export function parseDu(text) {
  const m = /^(\d+)\s/.exec(text ?? "");
  return m ? Number(m[1]) : null;
}

// `lsof -nP -iTCP -sTCP:LISTEN -Fpn` -> Map pid -> its listening ports, ascending, each once.
export function portsByPid(text) {
  const out = new Map();
  let pid = 0;
  for (const line of (text ?? "").split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    const port = line[0] === "n" && pid ? Number(/:(\d+)$/.exec(line)?.[1]) : 0;
    if (port) out.set(pid, [...new Set([...(out.get(pid) ?? []), port])].sort((a, b) => a - b));
  }
  return out;
}
