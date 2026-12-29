// The port card's arithmetic: its one process's live numbers from `ps`, and the Stop recheck.
import { parseLsof, parseEtime } from "./lsof.js"; // shared/lsof.js, as the Ports panel
export { parseLsof };

const KB_PER_MB = 1024, KB_PER_GB = 1024 * 1024;

// How long a server has run, as the card's Running line says it: "<1m", "5m", "3h 12m", "2d 20h".
export function agePrecise(sec) {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return m < 1 ? "<1m" : m < 60 ? `${m}m` : h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

// The ports the Stop question names: ":a", ":a and :b", ":a, :b and :c", past three ":a, :b and N more", so the
// question stays within its two lines.
export function portList(ports) {
  const p = ports.map((x) => `:${x}`);
  if (p.length < 2) return p.join("");
  if (p.length > 3) return `${p.slice(0, 2).join(", ")} and ${p.length - 2} more`;
  return `${p.slice(0, -1).join(", ")} and ${p[p.length - 1]}`;
}

export const formatMem = (kb) => (kb >= KB_PER_GB ? `${(kb / KB_PER_GB).toFixed(1)} GB` : `${Math.round(kb / KB_PER_MB)} MB`);

// `ps -p <pid> -o etime=,%cpu=` -> { age: s, cpu: % (one core = 100) }, or null when the process is gone.
// %cpu is ps's own recent average, so the card shows it from the first sample (no second sample to wait for).
export function parseStat(text) {
  const m = /^\s*(\S+)\s+(\d+(?:[.,]\d+)?)\s*$/.exec((text ?? "").trim()); // ps writes the locale's decimal point
  return m ? { age: parseEtime(m[1]), cpu: Math.round(Number(m[2].replace(",", "."))) } : null;
}

// Whether that pid still holds that port (the Stop recheck).
export const holds = (listeners, pid, port) => listeners.some((l) => l.pid === pid && l.port === port);

// `ps -o args=` with the program's absolute path replaced by its name (`command`, ps's comm basename). The path may
// hold spaces, so it's found by "/<command>" followed by a space or the end, not by splitting.
export function shortArgs(args, command) {
  const a = (args ?? "").trim();
  if (!a.startsWith("/") || !command) return a;
  const m = new RegExp(`/${command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`).exec(a);
  return m ? `${command}${a.slice(m.index + m[0].length)}` : a;
}

// ---- Stop's decisions ----

// Never Docker: its pid is Docker itself, and stopping it stops every container. Checked on every path to Stop.
export const canStop = (who) => !!who && who.kind !== "docker";

// `ps -p <pid> -o etime=,%cpu=`: { age, cpu } while it runs; "gone" on ps's no-such-process exit (1, nothing
// printed); "error" for anything else (a timeout, a failed exec), which the card retries instead of calling it stopped.
export function statOutcome(r) {
  if (!r) return "error";
  if (r.code === 0) return parseStat(r.stdout) ?? "error";
  return r.code === 1 && !(r.stdout ?? "").trim() ? "gone" : "error";
}

// `lsof -nP -a -p <pid> -iTCP:<port> -sTCP:LISTEN -Fpcn`: true / false, or null when lsof itself failed (unknown).
// lsof exits 1 when nothing matches.
export function heldOutcome(r, pid, port) {
  if (!r) return null;
  if (r.code === 0) return holds(parseLsof(r.stdout), pid, port);
  return r.code === 1 ? false : null;
}

// ---- The address others would use ----

const OWN = /^(\*|0\.0\.0\.0|\[::\]|::)$/, LOOPBACK = /^(127\.|localhost$|\[?::1\]?$)/;

// The address a server is bound to for the network, when it's bound to one; "" when it listens on every address (ask
// the Mac for its own); null when only this Mac can reach it.
export function boundHost(hosts) {
  if (hosts.some((h) => OWN.test(h))) return "";
  return hosts.find((h) => !LOOPBACK.test(h)) ?? null;
}

// `route -n get default` -> the interface the Mac's network goes through, or null.
export const defaultInterface = (text) => /^\s*interface:\s*([a-z0-9]+)\s*$/m.exec(text ?? "")?.[1] ?? null;
// `ipconfig getifaddr <interface>` -> its IPv4 address, or null.
export const ipv4 = (text) => /^(\d{1,3}(?:\.\d{1,3}){3})\s*$/.exec(text ?? "")?.[1] ?? null;
