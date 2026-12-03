// System's numbers, as pure functions over recorded command output: memory, pressure, swap, disk, battery, and CPU
// from two `ps` samples. main.js runs the commands and draws; lib.test.js pins every parser and rule.

const MB = 1024 * 1024;
const PRESSURE = { 1: "normal", 2: "warn", 4: "critical" };

// ---- Parsers ----

// `vm_stat` -> page counts, at the page size its first line states (16384 on Apple silicon, not 4096).
export function parseVmStat(text) {
  const page = Number(/page size of (\d+) bytes/.exec(text ?? "")?.[1]);
  if (!page) return null;
  const pages = (label) => Number(new RegExp(`^${label}:\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0);
  return { page, active: pages("Pages active"), wired: pages("Pages wired down"), compressed: pages("Pages occupied by compressor") };
}

// What Activity Monitor calls used: app (active), wired and compressed memory.
export const memUsed = (vm) => (vm.active + vm.wired + vm.compressed) * vm.page;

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

// ps's cumulative CPU time (m:ss.cc, h:mm:ss[.cc], d-hh:mm:ss) -> seconds.
export function parseCpuTime(s) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec((s ?? "").trim());
  if (!m) return null;
  const [, d = 0, h = 0, min, sec] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec);
}

// `ps -axo pid=,ppid=,rss=,time=,comm=` -> Map pid -> { pid, ppid, rss (KB), cpu (s), comm }. comm is last: on macOS
// it's a full path that may hold spaces.
export function parseProcs(text) {
  const out = new Map();
  for (const line of (text ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
    const cpu = m && parseCpuTime(m[4]);
    if (!m || cpu == null) continue;
    const pid = Number(m[1]);
    out.set(pid, { pid, ppid: Number(m[2]), rss: Number(m[3]), cpu, comm: m[5].trim() });
  }
  return out;
}

// ---- CPU ----

// CPU between two samples ({ at: ms, procs }): each pid's CPU time grown over the wall time and the cores, as a share
// of the whole machine (0–100). `ps -ax` lists every process, so a pid missing from the last sample started since,
// and all its time is this interval's (as is a reused pid's, whose time went down). One pid never counts more than the
// whole interval. Null on the first poll or when no time passed.
// ponytail: children that start and exit between two polls are never seen; `ps -S` would roll them into the parent.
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
const VISIBLE = { cpu: 1, rssKB: 100 * 1024 }; // a By-agent row: at least 1% CPU or 100 MB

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

// Every process's CPU (cpu: Map pid -> %) and memory (rss KB) summed into its owning agent; the rest apart.
export function byAgent(procs, cpu, byPid) {
  const sums = new Map(), rest = { cpu: 0, rss: 0 };
  for (const [pid, p] of procs) {
    const address = chainOwner(pid, procs, byPid), c = cpu?.get(pid) ?? 0;
    if (!address) { rest.cpu += c; rest.rss += p.rss; continue; }
    const s = sums.get(address) ?? { address, cpu: 0, rss: 0 };
    sums.set(address, { ...s, cpu: s.cpu + c, rss: s.rss + p.rss });
  }
  return { rows: [...sums.values()], rest };
}

// The rows worth showing, largest first by the tab's own measure ("cpu": ≥ 1%, "rss": ≥ 100 MB).
const worth = (r, key) => (key === "cpu" ? r.cpu >= VISIBLE.cpu : r.rss >= VISIBLE.rssKB);
export const visibleAgents = (rows, key) => rows.filter((r) => worth(r, key)).sort((a, b) => b[key] - a[key]);

// The By-agent rows for a tab, and "Everything else" with the agents left out added in, so the rows add up.
export function splitAgents(rows, rest, key) {
  const left = rows.filter((r) => !worth(r, key));
  return { shown: visibleAgents(rows, key),
    rest: left.reduce((acc, r) => ({ cpu: acc.cpu + r.cpu, rss: acc.rss + r.rss }), { ...rest }) };
}

// The port a process's chip opens: the first of its ports Ports has a row for (rowKeys: "pid:port"), else none.
export const chipPort = (pid, ports, rowKeys) => (ports ?? []).find((port) => rowKeys.has(`${pid}:${port}`));

// The n processes using the most CPU (cpu: Map pid -> %) or memory.
export function topProcs(procs, cpu, key, n = 8) {
  const value = (p) => (key === "cpu" ? cpu?.get(p.pid) ?? 0 : p.rss);
  return [...procs.values()].sort((a, b) => value(b) - value(a)).slice(0, n);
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
const wholeGB = (b) => Math.round(b / GB);

// The status bar's widths (px) below which battery, then disk, then the memory total drop out.
export const WIDE = 1100, MEDIUM = 900, NARROW = 760;

// What the bar shows: cpu ("–" until two samples), memory used/total, disk free, battery (only on battery). A part
// whose command failed (null) isn't shown.
export function segments({ cpu, mem, disk, battery }, width) {
  const out = [{ id: "cpu", text: cpu == null ? "–" : `${Math.round(cpu)}%`, level: cpu == null ? "ok" : level("cpu", cpu) }];
  if (mem) out.push({ id: "mem", text: width >= NARROW ? `${wholeGB(mem.used)}/${wholeGB(mem.total)} GB` : `${wholeGB(mem.used)} GB`,
    level: level("mem", mem.pressure) });
  if (disk && width >= MEDIUM) out.push({ id: "disk", text: `${wholeGB(disk.free * 1024)} GB free`, level: level("disk", disk.free / disk.size) });
  if (battery?.onBattery && width >= WIDE) out.push({ id: "battery", text: `${battery.percent}%`, level: level("battery", battery.percent) });
  return out;
}

// ---- The focused agent's context (context.py reads it) ----

const CTX_KEYS = { "claude-code": "claude", claude: "claude", omp: "omp", codex: "codex", pi: "pi" }; // side's harnessOf, for those read
const CTX_NAMES = { claude: "Claude", omp: "omp", codex: "Codex", pi: "pi" };
export const CTX_DOTS = 32; // the meter: 2 rows × 16 columns, filled column by column
export const ctxHarness = (term, agent) => CTX_KEYS[agent?.app] ?? CTX_KEYS[term?.program?.key] ?? null;
const kTok = (n) => { const k = Math.round(n / 1000); return k >= 1000 ? `${+(k / 1000).toFixed(1)}M` : `${k}k`; };

// The meter: with the window known, the dots stand for it and `line` is the column the point falls before (never the
// first or last, so it shows). The dots before it light by used / point, the last only at the point; those after it,
// by how far used is into the rest of the window. Without a window, all the dots stand for the point.
function ctxDots(used, point, window) {
  const cols = CTX_DOTS / 2, rows = 2, dots = CTX_DOTS;
  if (!window) return { lit: Math.min(dots, Math.round(dots * used / point)), line: null };
  const line = Math.min(cols - 1, Math.max(1, Math.round(cols * point / window))), before = rows * line, after = dots - before;
  const lit = used < point ? Math.min(before - 1, Math.round(before * used / point))
    : before + Math.min(after, Math.round(after * (used - point) / Math.max(1, window - point)));
  return { lit, line };
}

// context.py's answer -> the segment: the agent, the meter, used / where it compacts ("~" when that's an estimate) and,
// from WIDE, "of <window>", amber from 80% and red from 95% of the point (an estimate never past amber), a bare share
// below NARROW; no dots, "–" and dim ("off") with the reason when it wasn't read.
export function ctxSegment(c, width) {
  if (!c) return null;
  const name = CTX_NAMES[c.harness], seg = { id: "ctx", name, lit: 0 };
  if (c.error) return { ...seg, text: "–", level: "off", tip: `${name}: ${c.error}` };
  if (!c.point) return { ...seg, line: null, text: kTok(c.used), level: "ok", tip: `${name}, ${c.model ?? "model unknown"}. ${c.source}` };
  const point = `${c.estimate ? "~" : ""}${kTok(c.point)}`, share = c.used / c.point, about = c.estimate ? " (about)" : "";
  const win = c.window ? kTok(c.window) : null;
  return { ...seg, ...ctxDots(c.used, c.point, c.window),
    text: width >= NARROW ? `${kTok(c.used)} / ${point}` : `${Math.round(share * 100)}%`,
    of: win && width >= WIDE ? `of ${win}` : undefined,
    level: share >= 0.95 && !c.estimate ? "crit" : share >= 0.8 ? "warn" : "ok",
    tip: `${kTok(Math.max(0, c.point - c.used))} left before it compacts${about}. ${name}, ${c.model ?? "model unknown"}. Compacts at ${point}${win ? ` of a ${win} window` : ""}: ${c.source}` };
}

const CTX_TITLES = { claude: "Claude Code", omp: "omp", codex: "Codex", pi: "pi" };
export const CTX_BAR_GAP = 2;

// context.py's answer -> the context popup's text: the agent and model, used (large), of where it compacts and used's
// share of that (the bar's level), what's left before it, the window, what set the point, and Claude Code's stops.
export function ctxDetail(c) {
  const about = c.estimate ? "~" : "", left = c.point ? c.point - c.used : c.window - c.used;
  return { title: CTX_TITLES[c.harness], model: c.model ?? "model unknown", level: ctxSegment(c, 0).level, used: kTok(c.used),
    of: c.point ? `of ${about}${kTok(c.point)} before it compacts` : "where it compacts is unknown",
    share: c.point ? `${Math.round(100 * c.used / c.point)}%` : null,
    left: c.point ? `${about}${kTok(Math.max(0, left))} left` : c.window ? `${kTok(Math.max(0, left))} left in the window` : null,
    window: c.window ? `${kTok(c.window)} window` : "window unknown",
    setBy: c.set_by ?? "unknown", stops: c.harness === "claude" ? autocompactStops(c.window) : [] };
}

// The popup's bar, width px wide, for the window: used, what's left before the point, and past it, CTX_BAR_GAP apart
// (an empty part isn't drawn), and the point's x for its tick. Without a point the rest is all left, without a window
// the bar is the point, neither with a tick; with neither, no bar.
export function ctxBar(c, width) {
  const total = c.window || c.point;
  if (!total) return null;
  const point = c.point && c.window ? Math.min(c.point, total) : total, used = Math.min(c.used, total);
  const shares = [["used", used], ["left", Math.max(0, point - used)], ["past", total - Math.max(point, used)]].filter(([, n]) => n > 0);
  const room = width - CTX_BAR_GAP * (shares.length - 1);
  let sum = 0, x = 0;
  const parts = shares.map(([kind, n]) => {
    sum += n;
    const end = Math.round(room * sum / total), w = end - x;
    x = end;
    return { kind, w };
  });
  return { parts, tick: point < total ? Math.round(width * point / total) : null };
}

// Claude Code's "Compact at" stops: `/autocompact <tokens>` sets the window it compacts below, so a stop's tokens are
// its share of the model's window plus context.py's 33k buffer, to the nearest 1k. Below Claude Code's 100k floor a
// stop has no command.
export function autocompactStops(window) {
  if (!window) return [];
  const stop = (pct) => { const k = Math.round((pct / 100 * window + 33000) / 1000); return { label: `${pct}%`, command: k >= 100 ? `/autocompact ${k}k` : null }; };
  return [...[20, 30, 50, 70].map(stop), { label: "default", command: "/autocompact auto" }];
}

// The bar's segments, each part behind its own switch: the context read for terminal ctx.term (kept while a panel or
// mod pane, with no terminal, has focus), then the system's.
export function barSegments({ system, context }, state, ctx, focus, width) {
  const c = context && ctx && (!focus || focus === ctx.term) ? ctxSegment(ctx.answer, width) : null;
  return [...(c ? [c] : []), ...(system ? segments(state, width) : [])];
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
