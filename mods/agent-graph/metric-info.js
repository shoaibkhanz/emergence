// What a sub-agent's Tokens and Cost ⓘ cards say (shared/info-dot.js draws them). m: lib.js own()'s totals; kind: its
// costKind (subagents.py).
import { tokens, costLabel } from "./lib.js";

export const tokensInfo = (m) => ({
  title: "Tokens",
  means: "Every token it read and wrote. It reads its whole conversation again at each step, mostly from the cache, so this grows fast.",
  formula: "Fresh input + cache write + cache read + output",
  now: m.tokens ? tokens(m.tokens) : null,
  notes: ["From its own log, each request counted once."],
});

const MEANS = {
  estimate: "What its tokens come to at Claude's API prices. On a subscription you don't pay this. Paid through a gateway, a cloud or a token, it's close to your bill.",
  api: "What its tokens cost at Claude's API prices. It runs on an API key, so this is close to your bill.",
  recorded: "What its own tool recorded, at API prices: close to your bill on an API key, but not something you pay on a subscription.",
};
export const costInfo = (m, kind) => {
  const claude = kind === "estimate" || kind === "api";
  return {
    title: "Cost",
    means: MEANS[kind] ?? "No cost is known: Codex records none, and a model without a listed price isn't guessed at.",
    formula: "Tokens of each kind × the model's API price",
    now: MEANS[kind] && m.cost ? costLabel(m) : null,
    notes: claude ? ["Fresh input is paid in full, a cache write 1.25 times that (2 times if kept an hour), a cache read a small part of it.",
      "Claude's price list as of 20 December 2026. Agreed discounts, and Bedrock's or Google Cloud's own prices, aren't in it."] : [],
  };
};
