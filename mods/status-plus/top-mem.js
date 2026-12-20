// What a process uses, as Activity Monitor's Memory column says it: its footprint, so with the memory macOS compressed
// or moved to disk. `ps`'s rss leaves both out, and is often a tenth of it. Only `top` tells without root; a read costs
// about 0.8 s of CPU however few processes it's asked for, so read it only while someone is looking.
// Copied into each mod that has a top-mem.js by scripts/sync-shared.sh.

export const TOP_MS = 10_000; // between reads
export const TOP_ARGS = ["-l", "1", "-stats", "pid,mem"]; // every process; with "-pid", "<pid>": that one

const KB = { B: 1 / 1024, K: 1, M: 1024, G: 1024 ** 2, T: 1024 ** 3 };

// `top -l 1 -stats pid,mem` -> Map pid -> KB. Sizes read "2832K", "15M", "2.1G", with a + or - when they changed.
export function parseTop(text) {
  const out = new Map();
  for (const m of (text ?? "").matchAll(/^(\d+)\*?\s+([\d.]+)([BKMGT])[+-]?\s*$/gm)) out.set(Number(m[1]), Math.round(Number(m[2]) * KB[m[3]]));
  return out;
}
