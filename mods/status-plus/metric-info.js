// What the System and Context windows' ⓘ cards say (shared/info-dot.js draws them): each figure's meaning, its sum, the
// sum with the figures on screen (the parts alone where rounded ones could miss the total), and its source. Change a sum in lib.js or context.py and its card changes here.
import { fmtBytes, fmtDisk } from "./lib.js";
import { kTok } from "./ctx-meter.js";

const pct = (v) => `${Math.round(v)}%`;

export const cpuInfo = (total) => ({
  title: "CPU",
  means: "How busy this Mac was over the last 4 seconds, all its cores together. 100% is every core at work.",
  formula: "100% − time spent idle",
  now: total == null ? null : `100% − ${pct(100 - total)} idle = ${pct(total)}`,
  notes: ["An agent's share adds up every process it started. Everything else is the rest: other apps, macOS itself, and work too short-lived to trace to an agent.",
    "From iostat and ps, every 5 seconds, the same reading as the bar. Activity Monitor measures seconds of its own, so while the load jumps the two differ."],
});

// mem: mac.js readMemory
export const memInfo = (mem) => ({
  title: "Memory used",
  means: "Memory in use now, as Activity Monitor's Memory Used. Files macOS keeps at hand aren't in it: it frees those when needed.",
  formula: "Total − cached files − free",
  now: mem ? [mem.total, mem.vm.cached * mem.vm.page, mem.vm.free * mem.vm.page].map(fmtBytes).join(" − ") : null,
  notes: ["A row's memory includes what macOS compressed or moved to disk for it, so the rows can add up to more than this.",
    "Pressure is macOS's own verdict on whether memory is running short: watch it rather than the amount used.",
    "From vm_stat every 5 seconds, and top every 10."],
});

export const diskInfo = (d) => ({
  title: "Disk",
  means: "Space you can still use on the disk that holds your home folder, as Finder and System Settings show it.",
  formula: "Used = size − free",
  now: d ? `${fmtDisk(d.size * 1024)} − ${fmtDisk(d.free * 1024)}` : null,
  notes: ["1 GB is a thousand million bytes here, as in Finder. What macOS would clear by itself, such as caches and old snapshots, counts as free.",
    "A worktree's size is the space its files take, ones git ignores and worktrees kept inside it included.",
    "From macOS and df every minute, and du."],
});

// c: context.py's answer. Its source line says how this harness's point is set.
export const contextInfo = (c) => ({
  title: "Context",
  means: "How much the model reads again to write its next reply. At the compaction point the conversation is shortened to a summary.",
  formula: ["Used = last prompt + last reply, in tokens", "Share = used ÷ the model's window"],
  now: c.window ? `${kTok(c.used)} ÷ ${kTok(c.window)} = ${pct(100 * c.used / c.window)}${c.point ? `; compacts at ${c.estimate ? "~" : ""}${pct(100 * c.point / c.window)}` : ""}` : null,
  notes: [`Compaction point: ${c.source}. The tick on the bar is that point; the figure turns yellow from 80% of the way there.`,
    c.harness === "claude" ? "~ means worked out from Claude Code's settings, as it doesn't write the point down. It can also compact earlier, after a long idle spell." : null,
    "From the session's own log, as of the last reply. Just after a compaction it's the size that left."].filter(Boolean),
});
