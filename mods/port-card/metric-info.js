// What the port card's ⓘ says (shared/info-dot.js draws it).
import { formatMem } from "./lib.js";

export const loadInfo = (cpu, mem) => ({
  title: "CPU and memory",
  means: "What this one process uses. Processes it started aren't in it.",
  formula: ["CPU = its average over about the last minute", "Memory = in RAM + compressed + moved to disk"],
  now: cpu == null || mem == null ? null : `${cpu}% of one core · ${formatMem(mem)}`,
  notes: ["100% is one core, so a server busy on two says 200%. System's CPU is a share of the whole Mac instead.",
    "From ps every 5 seconds, and top every 10."],
});
