// The context meter, the same in the status bar (16 columns) and the Agents list (8), and in the context popup (4 rows):
// status-plus context.py's answer -> which dots light, where the line falls, the level and the tooltip. ctx-dots.js
// draws it.

export const kTok = (n) => { const k = Math.round(n / 1000); return k >= 1000 ? `${+(k / 1000).toFixed(1)}M` : `${k}k`; };

// With the window known, the dots stand for it and `line` is the column the point falls before (always 1 to cols − 1,
// so it shows). The dots before it light by used / point, the last only at the point; those after it, by how far used
// is into the rest of the window. Without a window, all the dots stand for the point.
function dots(used, point, window, cols, rows) {
  const all = rows * cols;
  if (!window) return { lit: Math.min(all, Math.round(all * used / point)), line: null };
  const line = Math.min(cols - 1, Math.max(1, Math.round(cols * point / window))), before = rows * line, after = all - before;
  const lit = used < point ? Math.min(before - 1, Math.round(before * used / point))
    : before + Math.min(after, Math.round(after * (used - point) / Math.max(1, window - point)));
  return { lit, line };
}

// An answer with `used` -> { lit, line, level, tip, short, long, win }: short, the share of the point ("50%"); long,
// used / point ("182k / ~367k", "~" on an estimate); win, the window ("1M"). Yellow (warn) from 80% of the point,
// orange (near) from 95% up to it, red (crit) past it, an estimate too. With no point known: used alone, no dots lit, calm.
export function ctxMeter(c, cols, name, rows = 2) {
  const model = c.model ? `${c.model}${c.effort ? `, effort ${c.effort}` : ""}, as of the last reply` : "model unknown";
  if (!c.point) return { lit: 0, line: null, level: "ok", short: kTok(c.used), tip: `${name}, ${model}. ${c.source}` };
  const point = `${c.estimate ? "~" : ""}${kTok(c.point)}`, share = c.used / c.point, win = c.window ? kTok(c.window) : undefined;
  return { ...dots(c.used, c.point, c.window, cols, rows), win, short: `${Math.round(share * 100)}%`, long: `${kTok(c.used)} / ${point}`,
    level: share > 1 ? "crit" : share >= 0.95 ? "near" : share >= 0.8 ? "warn" : "ok",
    tip: `${kTok(Math.max(0, c.point - c.used))} left before it compacts${c.estimate ? " (about)" : ""}. ${name}, ${model}. Compacts at ${point}${win ? ` of a ${win} window` : ""}: ${c.source}` };
}
