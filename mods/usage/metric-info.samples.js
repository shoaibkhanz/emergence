// Each card with figures in it, and with none, for shared/info-dot.test.js.
import { INFO } from "./metric-info.js";
const full = { tiles: { sessions: 276, days: 90, cost: 23257, costKnown: true, perCommit: 4.285, smooth: 0.61, cacheShare: 0.974 },
  mix: { tin: 1e7, tcw: 1.6e9, tcr: 6.2e10, tout: 4e8 }, rhythm: { peakParallel: 9, typicalParallel: 3 }, lasted: { tested: 77, held: 69, rate: { p: 69 / 77 } },
  ci: { tested: 110, passed: 105, rate: { p: 105 / 110 } } };
const none = { tiles: { sessions: 0, days: 1, cost: 0, costKnown: false, perCommit: null, smooth: null, cacheShare: null },
  mix: { tin: 0, tcw: 0, tcr: 0, tout: 0 }, rhythm: { peakParallel: 0, typicalParallel: 0 }, lasted: null, ci: null };
export const SAMPLES = Object.values(INFO).flatMap((card) => [card(full, { commits: 812 }), card(none, { commits: 0 })]);
