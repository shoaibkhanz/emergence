// How full an agent's context is, the same in the status bar, its context card and the Agents rows: status-plus
// context.py's answer -> the share of the whole window, and where in the window it compacts. ctx-bar.js draws it.

export const kTok = (n) => { const k = Math.round(n / 1000); return k >= 1000 ? `${+(k / 1000).toFixed(1)}M` : `${k}k`; };
const pct = (x) => `${Math.round(100 * x)}%`;

// An answer with `used` -> { level, fill, mark, short, of, at, tip }. fill (0-1) and short ("18%") are the share of the
// window, of ("of 1M") its size, mark (0-1) and at ("compacts at ~37%", "~" on an estimate) the compaction point in it.
// Window unknown: the share of the point, "to compacting", no mark. Both unknown: the tokens used. The level goes by the
// point: warn from 80% of it, near from 95% up to it, crit past it, an estimate too.
export function ctxMeter(c, name) {
  const model = c.model ? `${c.model}${c.effort ? `, effort ${c.effort}` : ""}, as of the last reply` : "model unknown";
  const whole = c.window || c.point, near = c.point ? c.used / c.point : 0, about = c.estimate ? "~" : "", win = c.window ? kTok(c.window) : null;
  return {
    level: near > 1 ? "crit" : near >= 0.95 ? "near" : near >= 0.8 ? "warn" : "ok",
    fill: whole ? Math.min(1, c.used / whole) : 0, mark: c.point && c.window ? Math.min(1, c.point / c.window) : null,
    short: whole ? pct(c.used / whole) : kTok(c.used), of: win && `of ${win}`,
    at: !c.point ? null : win ? `compacts at ${about}${pct(c.point / c.window)}` : "to compacting",
    tip: c.point ? `${kTok(Math.max(0, c.point - c.used))} left before it compacts${c.estimate ? " (about)" : ""}. ${name}, ${model}. Compacts at ${about}${kTok(c.point)}${win ? ` of a ${win} window` : ""}: ${c.source}`
      : `${name}, ${model}. ${c.source}`,
  };
}
