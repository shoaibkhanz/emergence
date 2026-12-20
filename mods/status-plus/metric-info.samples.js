// Each card with figures in it, for shared/info-dot.test.js.
import { cpuInfo, memInfo, diskInfo, contextInfo } from "./metric-info.js";
const ctx = { harness: "claude", used: 182_000, point: 367_000, window: 1_000_000, estimate: true, source: "Claude Code's default, less 33k" };
export const SAMPLES = [cpuInfo(19.4), cpuInfo(null), memInfo({ page: 16384, app: 126805, wired: 176599, compressed: 403595 }), memInfo(null),
  diskInfo({ size: 482797652, free: 18763012 }), diskInfo(null), contextInfo(ctx),
  contextInfo({ ...ctx, harness: "omp", estimate: false, source: "compaction.thresholdTokens 300k" }), contextInfo({ ...ctx, harness: "pi", point: null, source: "no window for this model in pi's model list" })];
