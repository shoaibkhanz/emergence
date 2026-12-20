// Each card with figures in it, and with none, for shared/info-dot.test.js.
import { tokensInfo, costInfo } from "./metric-info.js";
const m = { tools: 12, tokens: 1_240_000, cost: 1.44, estimate: true }, none = { tools: 0, tokens: 0, cost: 0 };
export const SAMPLES = [tokensInfo(m), tokensInfo(none), ...["estimate", "api", "recorded", null].flatMap((kind) => [costInfo(m, kind), costInfo(none, kind)])];
