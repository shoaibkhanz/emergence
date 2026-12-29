// Each card's sum with figures in it comes to the number its tile shows: the two are worked out apart, so a changed sum
// in lib.js fails here until its card is put right.
import { test, expect } from "bun:test";
import { summarize } from "./lib.js";
import { usd, pct } from "./format.js";
import { INFO } from "./metric-info.js";

const NOW = Date.now(), H = 3600e3;
const s = (i, o = {}) => ({ h: "claude", id: `c${i}`, start: NOW - i * H, end: NOW - i * H + 1e5, repo: "/r", where: "r", sub: false, models: { m: 1 },
  effort: null, tok: 1000, tin: 100, tout: 50, tcr: 800, tcw: 50, cost: 2, req: 1, tools: 20, toolErr: 0, tc: { edit: 1, read: 0, bash: 0, web: 0, agent: 0, other: 0 },
  aborts: 0, apiErr: 0, compactions: 0, commits: 1, skills: {}, ...o });
const r = summarize([s(1), s(2, { commits: 3 }), s(3, { aborts: 1, commits: 0 }), s(4, { h: "codex", cost: null, commits: 5 })],
  { from: NOW - 24 * H, to: NOW, harnesses: new Set(["claude", "codex"]),
    pieces: ["stayed", "stayed", "alone", "alone", "alone", "replaced"].map((group) => ({ h: "claude", id: "c1", group, lines: 10, kept: 5, near: null })),
    prs: ["passed", "passed", "passed", "passed", "failed", "failed", "waiting"].map((ci) => ({ h: "claude", id: "c2", url: "u", ci, failed: [] })) });
const num = (x) => { const m = /([\d.,]+)([kMB]?)/.exec(x.replace(/[$,]/g, "")); return Number(m[1]) * ({ k: 1e3, M: 1e6, B: 1e9 }[m[2]] ?? 1); };
const worked = (now) => { const [sum, said] = now.split(" = "), [a, b] = sum.split(" ÷ ").map(num); return { by: a / b, said: said.replace(" a day", "") }; };

test.each([["cost", () => usd(r.tiles.cost / r.tiles.days)], ["commits", () => usd(r.tiles.perCommit)], ["smooth", () => pct(r.tiles.smooth)], ["tokens", () => pct(r.tiles.cacheShare)], ["lasted", () => pct(r.lasted.rate.p)], ["ci", () => pct(r.ci.rate.p)]])(
  "%s: the sum on the card comes to the tile's figure", (id, shown) => {
    const { by, said } = worked(INFO[id](r).now);
    expect(said).toBe(shown());
    expect(said.endsWith("%") ? pct(by) : usd(by)).toBe(shown());
  });

test("Where the tokens go: the four kinds are the whole total", () => {
  const { tin, tcw, tcr, tout } = r.mix;
  expect(tin + tcw + tcr + tout).toBe(r.tiles.tokens);
});

test("usd: cents under $100, whole dollars above, in thousands", () => {
  expect([null, 0, 9.5, 99.994, 100, 999.4, 8202, 1234567].map(usd)).toEqual(["–", "$0.00", "$9.50", "$99.99", "$100", "$999", "$8,202", "$1,234,567"]);
});
