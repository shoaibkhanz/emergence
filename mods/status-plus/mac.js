// This Mac's figures, read once for the bar and the System window alike, so the two can't disagree. lib.js parses.
import { exec, home } from "herdr";
import { parseVmStat, memUsed, parseSysctl, parseDf, parseIostat } from "./lib.js";

export const EVERY_MS = 5000; // memory and CPU
const EXEC = { timeout: 4000 }, LONG = { timeout: 8000 };
const CPU_SECS = 4; // of every five: iostat answers only when they're over
// What Finder and System Settings call available: free, plus what macOS would clear by itself. df has only the first.
const AVAILABLE = `function run(a) { ObjC.import("Foundation"); const r = Ref();
  $.NSURL.fileURLWithPath(a[0]).getResourceValueForKeyError(r, $.NSURLVolumeAvailableCapacityForImportantUsageKey, null); return ObjC.unwrap(r[0]); }`;

/** A command's stdout, or null when it's missing, failed or timed out. */
export async function out(cmd, args, opts = EXEC) {
  const r = await exec(cmd, args, opts).catch(() => null);
  return r?.code === 0 ? r.stdout : null;
}

/** { used, total, pressure, cores, vm }, or null. */
export async function readMemory() {
  const [vm, sys] = await Promise.all([out("vm_stat", []), out("sysctl", ["-n", "hw.memsize", "hw.ncpu", "kern.memorystatus_vm_pressure_level"])]);
  const v = vm && parseVmStat(vm), s = sys && parseSysctl(sys);
  return v && s ? { used: memUsed(v, s.total), ...s, vm: v } : null;
}

/** The whole Mac's CPU (0–100) over the next `secs`, or null. */
export const readCpu = async (secs = CPU_SECS) => parseIostat(await out("iostat", ["-n", "0", "-w", String(secs), "-c", "2"], LONG));

/** { size, free } in KB of the disk that holds the home folder, or null. */
export async function readDisk() {
  const [df, more] = await Promise.all([out("df", ["-k", home()]), out("osascript", ["-l", "JavaScript", "-e", AVAILABLE, home()])]);
  const d = df && parseDf(df);
  return d ? { ...d, free: Math.max(d.free, Math.round((Number(more) || 0) / 1024)) } : null; // macOS says 0 for disks it can't tell
}

/** fn at every fifth second of the clock: the bar and the window measure the same seconds. */
export function onTheClock(cx, fn) {
  cx.timer.after(EVERY_MS - (Date.now() % EVERY_MS), (cx) => { onTheClock(cx, fn); fn(cx); });
}
