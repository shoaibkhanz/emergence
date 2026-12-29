import { test, expect } from "bun:test";
import { wilson, levels, smooth, heat, summarize, startOfDay, DAY, kindOf, rhythmOf, outputOf, span, keepOf, tabAfter, addDays, skillsOf, categoryOf, lastedOf, untested, ciOf, unanswered, ciAsideOf } from "./lib.js";
import { mins } from "./format.js";

const NOW = new Date(2026, 10, 12, 15).getTime(); // Thu 12 Nov 2026, 15:00 local
const s = (h, daysAgo, extra = {}) => ({
  h, id: `${h}${daysAgo}${Math.random()}`, start: NOW - daysAgo * DAY, end: NOW - daysAgo * DAY + 600000, repo: "/r/app", sub: false,
  models: { [`${h}-m`]: 1000 }, effort: "high", tok: 1000, tin: 100, tout: 100, tcr: 700, tcw: 100, cost: null,
  req: 5, tools: 10, toolErr: 0, aborts: 0, apiErr: 0, compactions: 0, commits: 1, ...extra,
});

test("wilson: bounds hold and small n stays wide", () => {
  expect(wilson(0, 0)).toBeNull();
  const w = wilson(3, 3);
  expect(w.p).toBe(1);
  expect(w.hi).toBe(1);
  expect(w.lo).toBeLessThan(0.5); // 3 of 3 isn't proof of 100%
  expect(wilson(300, 300).lo).toBeGreaterThan(0.98);
});

test("levels: zero is empty, quartiles of the rest", () => {
  const lvl = levels([0, 1, 2, 3, 4, 100]);
  expect(lvl(0)).toBe(0);
  expect(lvl(1)).toBe(1);
  expect(lvl(100)).toBe(4);
});

test("smooth: abort, API error, compaction or 10%+ tool errors spoil a run", () => {
  expect(smooth(s("omp", 0))).toBe(true);
  expect(smooth(s("omp", 0, { aborts: 1 }))).toBe(false);
  expect(smooth(s("omp", 0, { compactions: 1 }))).toBe(false);
  expect(smooth(s("omp", 0, { toolErr: 1 }))).toBe(false);
  expect(smooth(s("omp", 0, { tools: 0, toolErr: 0 }))).toBe(true);
});

test("heat: ends today, starts on a Monday, sub-agents don't count as sessions", () => {
  const cells = heat([s("omp", 0), s("omp", 0, { sub: true })], { weeks: 2, metric: "sessions", now: NOW });
  expect(cells.at(-1).t).toBe(startOfDay(NOW));
  expect(cells[0].wd).toBe(0);
  expect(cells.at(-1).sessions).toBe(1);
  expect(cells.at(-1).tokens).toBe(2000);
});

test("summarize: tiles, streak through yesterday, filters by harness", () => {
  const all = [s("omp", 1), s("omp", 2), s("claude", 1), s("claude", 40)];
  const r = summarize(all, { from: startOfDay(NOW) - 6 * DAY, to: NOW, harnesses: new Set(["omp"]) });
  expect(r.tiles.sessions).toBe(2);
  expect(r.tiles.streak).toBe(2); // yesterday and the day before; today has none yet
  expect(r.tiles.cacheShare).toBeCloseTo(7 / 9); // of each 900 tokens read: 700 from the cache, 100 written to it, 100 fresh
  expect(r.tiles.costKnown).toBe(false);
  expect(r.step).toBe(DAY);
});

test("scorecard: 3+ sessions per harness x model, the most used first; nobody is called best for running smoothly", () => {
  const good = Array.from({ length: 40 }, (_, i) => s("omp", i % 5));
  const bad = Array.from({ length: 40 }, (_, i) => s("claude", i % 5, { aborts: 1, commits: 0 }));
  const r = summarize([...good, ...bad, s("claude", 1, { aborts: 1, commits: 0 }), s("pi", 1), s("pi", 2)], { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp", "claude", "pi"]) });
  expect(r.score.map((x) => [x.h, x.n])).toEqual([["claude", 33], ["omp", 32]]); // today's start after NOW; pi has only 2
  expect(r.score.map((x) => x.smooth.p)).toEqual([0, 1]);
  expect(r).not.toHaveProperty("best");
  expect(r.score[0].commit.p).toBe(0);
});

test("same repos: only repos two harnesses worked in", () => {
  const all = [...[1, 2, 3].map((d) => s("omp", d, { repo: "/r/a" })), ...[1, 2, 3].map((d) => s("claude", d, { repo: "/r/b" })), ...[1, 2, 3].map((d) => s("claude", d, { repo: "/r/a" }))];
  const r = summarize(all, { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp", "claude"]), sameRepos: true });
  expect(r.score.find((x) => x.h === "claude").n).toBe(3);
});

test("kindOf: the tool mix names the work", () => {
  const tc = (o) => ({ tc: { edit: 0, read: 0, bash: 0, web: 0, agent: 0, other: 0, ...o } });
  expect(kindOf({})).toBe("chat");
  expect(kindOf(tc({ agent: 3, read: 50 }))).toBe("orchestrate");
  expect(kindOf(tc({ edit: 4, read: 16 }))).toBe("build");
  expect(kindOf(tc({ web: 6, read: 4 }))).toBe("research");
  expect(kindOf(tc({ bash: 9, read: 3 }))).toBe("debug");
  expect(kindOf(tc({ bash: 2, read: 9 }))).toBe("investigate");
});

test("cost per success counts failed runs' spend; kind filters the comparison", () => {
  const runs = [s("omp", 1, { cost: 2 }), s("omp", 2, { cost: 2 }), s("omp", 3, { cost: 2, aborts: 1 })];
  const r = summarize(runs, { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp"]) });
  expect(r.score[0].cps).toBe(3); // $6 over 2 smooth runs
  expect(r.score[0].loops).toBe(10);
  expect(r.kinds.chat).toBe(3);
  expect(summarize(runs, { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp"]), kind: "build" }).score).toEqual([]);
});

test("cost anatomy: price per token and per output token, context read per token written", () => {
  const runs = [1, 2, 3].map((d) => s("omp", d, { cost: 1, tok: 1000, tin: 100, tcw: 100, tcr: 700, tout: 100 }));
  const x = summarize(runs, { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp"]) }).score[0];
  expect(x.per1M).toBeCloseTo(1000); // $3 over 3000 tokens
  expect(x.per1kOut).toBeCloseTo(10); // $3 over 300 output tokens
  expect(x.readPerOut).toBe(9);
  expect(x.perCommit).toBe(1);
});

test("the comparison and Skills count a session's sub-agents; its tool calls stay its own", () => {
  const all = { cost: 4, tok: 3000, tin: 300, tcw: 300, tcr: 2100, tout: 300 };
  const runs = [1, 2, 3].map((d) => s("omp", d, { cost: 1, commits: 2, skills: { tdd: 1 }, all }));
  const x = summarize(runs, { from: NOW - 30 * DAY, to: NOW, harnesses: new Set(["omp"]) }).score[0];
  expect(x.cps).toBe(4);
  expect([x.tps, x.medTok]).toEqual([3000, 3000]);
  expect(x.per1M).toBeCloseTo(4 / 3000 * 1e6);
  expect(x.per1kOut).toBeCloseTo(4 / 300 * 1e3);
  expect(x.mix.tcr).toBe(6300);
  expect(x.loops).toBe(10);
  const skill = skillsOf(runs, { from: NOW - 30 * DAY, to: NOW }).rows[0];
  expect([skill.costMed, skill.perCommit]).toEqual([4, 2]);
  expect(x.perCommit).toBe(skill.perCommit); // $ / commit is one sum everywhere: spend over commits
});

test("rhythm: lengths binned, parallel runs counted, long resumed runs capped", () => {
  const at = (h, mins) => ({ start: NOW + h * 3600000, end: NOW + h * 3600000 + mins * 60000 });
  const r = rhythmOf([at(0, 3), at(0.01, 90), at(0.02, 60 * 48), at(30, 10)]);
  expect(r.lengths).toEqual([1, 1, 0, 0, 1, 0, 1]);
  expect(r.peakParallel).toBe(3);
  expect(r.longestMin).toBe(480); // a resumed run counts as 8h at most
});

test("rhythm: a run past midnight is open on both days, and one that ends as it starts still ran", () => {
  const at = (a, b) => ({ start: a, end: b }), d0 = startOfDay(NOW), H = 3600000;
  const night = [at(d0 + 23 * H, d0 + 26 * H), at(d0 + 23.5 * H, d0 + 25 * H)];
  const r = rhythmOf(night, d0, addDays(d0, 3));
  expect(r.daily.map((d) => d.n)).toEqual([2, 2, 0]);
  expect(r.perDay).toBe(2); // runs per day that started any
  expect(rhythmOf(night, d0, addDays(d0, 1)).typicalParallel).toBe(2); // the day after isn't in the period
  expect(rhythmOf([at(d0, d0), at(d0, d0 + H)]).peakParallel).toBe(2);
  expect(rhythmOf([at(d0 + 20 * H, addDays(d0, 1))], d0, addDays(d0, 2)).daily.map((d) => d.n)).toEqual([1, 0]); // ended at midnight
});

test("rhythm: a run past midnight adds no day that isn't picked, and one ending at midnight hides nobody still going", () => {
  const d0 = startOfDay(NOW), H = 3600000, at = (n, a, b) => Array.from({ length: n }, () => s("omp", 0, { start: d0 + a * H, end: d0 + b * H }));
  const all = [...at(5, 23, 25), ...at(3, 48 + 9, 48 + 10)], days = new Set([d0, addDays(d0, 2)]);
  const r = summarize(all, { from: d0, to: addDays(d0, 3), harnesses: new Set(["omp"]), keep: keepOf({ kind: "days", keys: days }), days: 2 });
  expect(r.rhythm.typicalParallel).toBe(4); // of 5 and 3
  expect(rhythmOf([...at(1, 20, 24), ...at(1, 21, 26)], d0, addDays(d0, 2)).daily.map((d) => d.n)).toEqual([2, 1]);
});

test("mins: rounds before it splits into hours", () => {
  expect([0.4, 5, 59.7, 119.6, 125].map(mins)).toEqual(["<1m", "5m", "1h 00m", "2h 00m", "2h 05m"]);
});

test("output: commits and lines in the period, PRs merged by merge date, median time to merge", () => {
  const out = {
    commits: [{ t: NOW - DAY, repo: "/r/a", add: 10, del: 2 }, { t: NOW - 2 * DAY, repo: "/r/a", add: 5, del: 0 }, { t: NOW - 40 * DAY, repo: "/r/b", add: 99, del: 9 }],
    prs: [{ repo: "/r/a", n: 1, created: NOW - 3 * DAY, merged: NOW - 3 * DAY + 2 * 3600000, add: 1, del: 1, state: "merged" }, { repo: "/r/a", n: 2, created: NOW - DAY, merged: null, add: 1, del: 0, state: "open" }],
    worktrees: [{ repo: "/r/a", n: 3 }],
  };
  const o = outputOf(out, { from: NOW - 7 * DAY, to: NOW, step: DAY });
  expect([o.commits, o.add, o.del, o.activeDays]).toEqual([2, 15, 2, 2]);
  expect([o.opened, o.merged, o.mergeHours, o.worktrees]).toEqual([2, 1, 2, 3]);
  expect(o.repos[0]).toEqual({ repo: "/r/a", commits: 2, add: 15, del: 2 });
});

test("selection: spans days and hour blocks, and narrows the sums to what's picked", () => {
  const today = startOfDay(NOW);
  expect(span("days", [today - 2 * DAY, today - 2 * DAY], [today, today]).length).toBe(3);
  // 09:00-12:00 every day, dragged down the hour labels: 7 weekdays x 3 hours.
  const nine = span("slots", [[0, 6], [9, 9]], [[0, 6], [11, 11]]);
  expect(nine.length).toBe(21);
  const at = (daysAgo, hour) => s("omp", 0, { start: today - daysAgo * DAY + hour * 3600000 });
  const all = [at(0, 10), at(0, 15), at(1, 9), at(3, 11)];
  const slots = keepOf({ kind: "slots", keys: new Set(nine) });
  expect(summarize(all, { from: today - 6 * DAY, to: today + DAY, harnesses: new Set(["omp"]), keep: slots }).tiles.sessions).toBe(3);
  const days = new Set([today, today - DAY]);
  const r = summarize(all, { from: today - DAY, to: today + DAY, harnesses: new Set(["omp"]), keep: keepOf({ kind: "days", keys: days }), days: 2 });
  expect([r.tiles.sessions, r.tiles.days, r.tiles.activeDays]).toEqual([3, 2, 2]);
  const out = { commits: [{ t: today + 10 * 3600000, repo: "/r/a", add: 1, del: 0 }, { t: today + 15 * 3600000, repo: "/r/a", add: 1, del: 0 }] };
  expect(outputOf(out, { from: today, to: today + DAY, step: DAY, keep: slots }).commits).toBe(1);
});

test("tabAfter: ← / → walk the tabs (wrapping), but not while a date field has the caret", () => {
  const tabs = [["overview"], ["compare"], ["rhythm"]];
  expect(tabAfter(tabs, "overview", "right", false)).toBe("compare");
  expect(tabAfter(tabs, "overview", "left", false)).toBe("rhythm");
  expect(tabAfter(tabs, "rhythm", "right", false)).toBe("overview");
  expect(tabAfter(tabs, "compare", "left", true)).toBe(null); // typing a custom range: the caret's, not the tabs'
});

// Skills: what each is used for, how its sessions do, against the same harnesses' sessions without it.
const sk = (h, skills, { commits = 0, cost = 1, aborts = 0, sub = false, start = 1000, model = "opus" } = {}) =>
  ({ h, skills, commits, cost, aborts, apiErr: 0, compactions: 0, tools: 10, toolErr: 0, sub, start, models: { [model]: 1 } });

test("categoryOf: a skill's category from its name, else Other", () => {
  expect(categoryOf("ponytail-review")).toBe("Code review");
  expect(categoryOf("writing-plans")).toBe("Planning and design");
  expect(categoryOf("test-driven-development")).toBe("Testing and debugging");
  expect(categoryOf("clear-explanations")).toBe("Writing and explaining");
  expect(categoryOf("built-in-browser")).toBe("Browsing");
  expect(categoryOf("claude-api")).toBe("Other");
});

test("skillsOf: per skill, its sessions against the same harnesses' sessions without it", () => {
  const sessions = [
    sk("claude", { brainstorming: 2 }, { commits: 3, cost: 2 }),
    sk("claude", { brainstorming: 1, "writing-plans": 1 }, { commits: 1, cost: 4, aborts: 1 }),
    sk("claude", {}, { commits: 0, cost: 1 }),
    sk("claude", {}, { commits: 2, cost: 3 }),
    sk("omp", { "writing-plans": 1 }, { commits: 5, cost: 10 }),
    sk("omp", {}, { commits: 1, cost: 2 }),
    sk("claude", { brainstorming: 9 }, { sub: true }),        // a sub-agent: not counted
    sk("claude", { brainstorming: 9 }, { start: 99999 }),     // outside the period
  ];
  const { rows, tiles } = skillsOf(sessions, { from: 0, to: 5000 });
  const b = rows.find((r) => r.key === "brainstorming");
  expect(b.n).toBe(2);
  expect(b.commitsMed).toBe(2);           // median of 3 and 1
  expect(b.perCommit).toBe(1.5);          // $6 over 4 commits
  expect(b.costMed).toBe(3);              // median of 2 and 4
  expect(b.base.n).toBe(2);               // the two claude sessions without it (omp isn't its harness)
  expect(b.base.commitsMed).toBe(1);      // median of 0 and 2
  expect(b.base.perCommit).toBe(2);       // $4 over 2 commits
  expect(b.base.costMed).toBe(2);         // median of 1 and 3
  expect(b.smooth.p).toBe(0.5);
  expect(b.few).toBe(true);               // under 5 sessions: too few to tell
  const w = rows.find((r) => r.key === "writing-plans");
  expect(w.n).toBe(2);
  expect(w.harnesses.map((x) => [x.key, x.n])).toEqual([["claude", 1], ["omp", 1]]);
  expect(w.base.n).toBe(4);               // 3 claude + 1 omp session without writing-plans
  expect(tiles).toMatchObject({ sessions: 6, skilled: 3, distinct: 2, top: "brainstorming" });
  expect(tiles.costSkilled).toBe(4);      // median of 2, 4, 10
  expect(tiles.costUnskilled).toBe(2);    // median of 1, 3, 2
});

test("skillsOf: no commits, or no recorded cost (Codex), leaves cost per commit empty; unknown commits are left out", () => {
  const one = (o) => skillsOf([sk("claude", { tdd: 1 }, o)], { from: 0, to: 5000 }).rows[0];
  expect(one({ commits: 0 }).perCommit).toBe(null);
  expect(one({ commits: 2, cost: null }).perCommit).toBe(null);
  expect(one({ commits: null }).commitsMed).toBe(null);
});

test("skillsOf: by category merges a session's skills in one category once; harnesses filter", () => {
  const sessions = [sk("claude", { brainstorming: 1, "writing-plans": 1 }), sk("omp", { "ponytail-review": 1 })];
  const { rows } = skillsOf(sessions, { from: 0, to: 5000, by: "category" });
  expect(rows.map((r) => [r.key, r.n])).toEqual([["Code review", 1], ["Planning and design", 1]]);
  expect(skillsOf(sessions, { from: 0, to: 5000, harnesses: new Set(["omp"]) }).rows.map((r) => r.key)).toEqual(["ponytail-review"]);
});

// Overview: what the spend got (commits, cost per commit), how it went (smooth runs), each against the period before;
// the period day by day; and where the spend went, by project.
test("summarize: commits from top-level sessions, cost per commit from costed ones, smooth share, vs the period before", () => {
  const all = [
    s("claude", 1, { cost: 4, commits: 3, where: "app" }),
    s("claude", 1, { cost: 2, commits: 1, sub: true, where: "app" }), // a sub-agent: its commit is already its parent's
    s("codex", 2, { cost: null, commits: 5, where: "api" }),           // no cost: its commits count, not in cost per commit
    s("claude", 2, { cost: 7, commits: 0, aborts: 1, where: "api" }),
    s("claude", 9, { cost: 3, commits: 1, where: "app" }),             // the period before
  ];
  const r = summarize(all, { from: startOfDay(NOW) - 6 * DAY, to: NOW, harnesses: new Set(["claude", "codex"]) });
  expect(r.tiles.commits).toBe(8);
  expect(r.tiles.perCommit).toBe(13 / 3);  // the Cost tile's $13 (sub-agent included) over the costed sessions' 3 commits
  expect(r.tiles.smooth).toBeCloseTo(2 / 3);
  expect(r.tiles.smoothPrev).toBe(1);
  expect(r.tiles.costPrev).toBe(3);
  const day = r.buckets.find((b) => b.t === startOfDay(NOW - DAY));
  expect([day.sessions, day.cost, day.commits]).toEqual([{ claude: 1 }, { claude: 6 }, { claude: 3 }]); // the sub-agent's cost is the day's
  expect(r.buckets.find((b) => b.t === startOfDay(NOW - 2 * DAY)).commits).toEqual({ codex: 5, claude: 0 });
  expect(r.spend.map((x) => [x.key, x.sessions, x.cost, x.commits])).toEqual([["api", 2, 7, 5], ["app", 1, 6, 3]]);
  expect(r.spend.reduce((a, x) => a + x.cost, 0)).toBe(r.tiles.cost); // the rows add up to the Cost tile
  expect(r.spend.find((x) => x.key === "app").perCommit).toBe(2);        // its $6 (sub-agent included) over 3 commits
});

test("summarize: a session counts by its start, its tokens, cost and commits by when they happened", () => {
  const from = startOfDay(NOW) - 6 * DAY, before = from - 2 * DAY, today = startOfDay(NOW);
  //                        [half hour, tok, tin, tout, tcr, tcw, cost, commits]
  const old = s("claude", 0, { start: before, where: "app", tok: 1000, cost: 10, commits: 3, models: { a: 800, b: 200 },
    when: [[before, 600, 600, 0, 0, 0, 6, 1], [today, 400, 100, 0, 300, 0, 4, 2]] });
  const opt = { from, to: NOW, harnesses: new Set(["claude"]) }, r = summarize([old, s("claude", 1, { cost: 1, commits: 0, where: "app" })], opt);
  expect([r.tiles.sessions, r.tiles.tokens, r.tiles.cost, r.tiles.commits, r.tiles.perCommit, r.tiles.costPrev]).toEqual([1, 1400, 5, 2, 2.5, 6]);
  expect(r.buckets.at(-1)).toMatchObject({ t: today, sessions: {}, by: { claude: 400 }, cost: { claude: 4 }, commits: { claude: 2 } });
  expect(r.spend).toEqual([{ key: "app", sessions: 1, cost: 5, commits: 2, perCommit: 2.5 }]);
  expect(r.split.claude).toEqual({ runs: 1, tok: 1400, cost: 5, runCost: 1 }); // cost per run: of the runs that started here
  expect(r.models.map((m) => [m.model, m.tokens])).toEqual([["claude-m", 1000], ["a", 320], ["b", 80]]);
  expect(r.mix.tcr).toBe(300 + 700);
  const cells = heat([old], { weeks: 3, metric: "cost", now: NOW }), on = (t) => cells.find((c) => c.t === t);
  expect([on(before), on(today)].map((c) => [c.sessions, c.tokens, c.cost])).toEqual([[1, 600, 6], [0, 400, 4]]);
  const pick = summarize([old], { ...opt, keep: keepOf({ kind: "days", keys: new Set([today]) }) });
  expect([pick.tiles.cost, pick.tiles.sessions]).toEqual([4, 0]);
});

test("cost per commit leaves out what a session still open did since its last recorded cost", () => {
  const from = startOfDay(NOW) - 6 * DAY, d = (n) => startOfDay(NOW) - n * DAY;
  const open = s("claude", 0, { start: d(3), cost: 6, commits: 5, tok: 300, when: [[d(3), 100, 0, 0, 0, 0, 6, 3], [d(2), 100, 0, 0, 0, 0, 0, 1], [d(1), 100, 0, 0, 0, 0, 0, 1]] });
  const r = (x, s = open) => summarize([s], { from: x, to: NOW, harnesses: new Set(["claude"]) }).tiles;
  expect([r(from).commits, r(from).perCommit]).toEqual([5, 2]);
  expect([r(d(2)).commits, r(d(2)).perCommit]).toEqual([2, null]); // none of its cost is in this period
  const mostly = { ...open, commits: 9, when: [open.when[0], [d(2), 200, 0, 0, 0, 0, 0, 6]] };
  expect(r(from, mostly).perCommit).toBeNull(); // 3 of 9 have a cost
});

test("summarize: where the spend went keeps the top projects and folds the rest into one row", () => {
  const all = ["a", "b", "c", "d", "e", "f"].map((w, i) => s("claude", 1, { cost: 10 - i, where: w }));
  const r = summarize([...all, s("claude", 1, { cost: 1, where: null })], { from: startOfDay(NOW) - 6 * DAY, to: NOW, harnesses: new Set(["claude"]) });
  expect(r.spend.map((x) => x.key)).toEqual(["a", "b", "c", "d", null]);
  expect(r.spend.at(-1)).toMatchObject({ sessions: 3, cost: 6 + 5 + 1 });
});

test("summarize: compares with the period before only when the history covers it", () => {
  const from = startOfDay(NOW) - 6 * DAY, h = new Set(["omp"]);
  expect(summarize([s("omp", 1), s("omp", 9)], { from, to: NOW, harnesses: h }).tiles.before).toBe(false); // starts mid-way
  expect(summarize([s("omp", 1), s("omp", 13)], { from, to: NOW, harnesses: h }).tiles.before).toBe(true);
  expect(summarize([s("omp", 1), s("claude", 30)], { from, to: NOW, harnesses: h }).tiles.before).toBe(true); // any harness's history
});

// Compare's radars: per harness and main model (10+ sessions), the smooth-run rate in each kind of work it did 3+ times.
test("strengthsOf: smooth rate per kind for big enough pairs, best and weakest of the measured kinds", async () => {
  const { strengthsOf } = await import("./lib.js");
  const build = { tc: { edit: 8, read: 2, bash: 0, web: 0, agent: 0, other: 0 }, tools: 10 };
  const debug = { tc: { edit: 0, read: 3, bash: 7, web: 0, agent: 0, other: 0 }, tools: 10 };
  const sessions = [
    ...Array.from({ length: 6 }, (_, i) => s("claude", 1, { ...build, aborts: i < 1 ? 1 : 0 })),  // build: 5 of 6 smooth
    ...Array.from({ length: 5 }, (_, i) => s("claude", 1, { ...debug, aborts: i < 2 ? 1 : 0 })),  // debug: 3 of 5
    s("claude", 1, { tc: { edit: 0, read: 6, bash: 0, web: 4, agent: 0, other: 0 }, tools: 10 }), // one research: too few
    ...Array.from({ length: 9 }, () => s("omp", 1, build)),                                        // 9 sessions: too few to draw
  ];
  const [c, ...rest] = strengthsOf(sessions);
  expect(rest).toEqual([]);
  expect([c.h, c.model, c.n]).toEqual(["claude", "claude-m", 12]);
  expect(c.kinds.build).toMatchObject({ n: 6, ok: 5, smooth: 5 / 6 });
  expect(c.kinds.build.lo).toBeLessThan(c.kinds.build.smooth);      // the low end of its range ranks best and weakest
  expect(c.kinds.research.lo).toBe(null);
  expect(c.kinds.debug).toMatchObject({ n: 5, ok: 3, smooth: 0.6 });
  expect(c.kinds.research).toMatchObject({ n: 1, smooth: null }); // under 5: not measured
  expect([c.best, c.worst]).toEqual(["build", "debug"]);
  // best and weakest go by how sure the rate is (the low end of its interval), not the raw rate
  const few = strengthsOf([...Array.from({ length: 5 }, () => s("omp", 1, build)),
    ...Array.from({ length: 30 }, (_, i) => s("omp", 1, { ...debug, aborts: i < 3 ? 1 : 0 }))])[0];
  expect([few.best, few.worst]).toEqual(["debug", "build"]); // 27/30 beats 5/5
});

// ---- did the work last ----
const piece = (group, extra = {}) => ({ h: "omp", id: "a", repo: "/r", t: NOW, n: 1, group,
  ...(["stayed", "alone", "replaced"].includes(group) ? { lines: 10, kept: group === "replaced" ? 2 : 9, again: [10, 9], near: null } : {}), ...extra });

test("lasted: the three answers make the rate; everything else is counted beside it", () => {
  const x = lastedOf([...Array(6).fill(piece("stayed")), ...Array(2).fill(piece("alone")), ...Array(2).fill(piece("replaced")),
    piece("waiting"), piece("recent"), piece("not_on_main"), piece("no_lines"), piece("unknown"), piece("unknown"), piece("pending")]);
  expect([x.tested, x.held, x.rate.p]).toEqual([10, 8, 0.8]);
  expect([x.stayed, x.alone, x.replaced, x.waiting, x.recent, x.not_on_main, x.no_lines, x.unknown, x.pending]).toEqual([6, 2, 2, 1, 1, 1, 1, 2, 1]);
  expect(x.kept).toBe(0.9); // the typical piece's share of lines still there
});

test("lasted: under 5 tested pieces there are counts and no rate", () => {
  const x = lastedOf([piece("stayed"), piece("stayed"), piece("stayed"), piece("replaced")]);
  expect([x.tested, x.held, x.rate, x.kept]).toEqual([4, 3, null, null]);
  expect(lastedOf([]).tested).toBe(0);
  expect(lastedOf(null)).toBeNull(); // not worked out yet, which isn't "none"
});

test("lasted: beside the older lines in the same files, each piece weighs the same, from 5 up", () => {
  const near = (a, b) => piece("stayed", { near: [a, b] });
  expect(lastedOf([near(1, 0.5), near(0.5, 1), near(0.5, 1), near(0.5, 1)]).near).toBeNull();
  expect(lastedOf([near(1, 0.5), near(0.5, 1), near(0.5, 1), near(0.5, 1), near(0.5, 0.5), piece("alone")]).near).toEqual({ own: 0.6, older: 0.8, n: 5 });
});

test("summarize: work that lasted follows the period, the harnesses and the model", () => {
  const all = [s("omp", 1, { id: "a" }), s("omp", 2, { id: "b" }), s("omp", 3, { id: "c" }), s("claude", 1, { id: "a" }), s("omp", 40, { id: "old" })];
  const pieces = [...Array(5).fill(piece("stayed")), piece("replaced", { id: "b" }), piece("stayed", { h: "claude" }), piece("stayed", { id: "old" }), piece("stayed", { id: "gone" })];
  const opts = { from: NOW - 7 * DAY, to: NOW + 1, harnesses: new Set(["omp", "claude"]) };
  const r = summarize(all, { ...opts, pieces });
  expect([r.lasted.tested, r.lasted.held]).toEqual([7, 6]);
  expect([r.score[0].h, r.score[0].lasted.tested, r.score[0].lasted.held]).toEqual(["omp", 6, 5]);
  expect(summarize(all, { ...opts, pieces, harnesses: new Set(["claude"]) }).lasted.tested).toBe(1);
  expect(summarize(all, opts).lasted).toBeNull();
});

test("summarize: Same repos only leaves out what a session committed to a repo only one harness worked in", () => {
  const all = [...["a", "b", "c"].map((id) => s("omp", 1, { id, repo: "/r" })), s("claude", 1, { id: "x", repo: "/r" })];
  const pieces = [piece("stayed"), piece("replaced", { repo: "/only-omp" })];
  const opts = { from: NOW - 7 * DAY, to: NOW + 1, harnesses: new Set(["omp", "claude"]), pieces };
  expect(summarize(all, opts).score[0].lasted.tested).toBe(2);
  expect(summarize(all, { ...opts, sameRepos: true }).score[0].lasted.tested).toBe(1);
});

test("lasted: with nothing tested, the reason is the real one", () => {
  expect(untested(lastedOf([]))).toBe("No agent commits read yet in this period.");
  expect(untested(lastedOf([piece("unknown"), piece("not_on_main")]))).toBe("Nothing to test in this period.");
  expect(untested(lastedOf([piece("unknown"), piece("waiting")]))).toContain("change on 7 more days first");
  expect(untested(lastedOf([piece("recent")]))).toContain("change on 7 more days first");
});

// ---- did CI pass first time ----
const pr = (ci, extra = {}) => ({ h: "omp", id: "a", url: "https://github.com/o/r/pull/1", ci, failed: ci === "failed" ? ["test"] : [], ...extra });

test("ci: passed and failed make the rate; everything else is counted beside it", () => {
  const x = ciOf([...Array(6).fill(pr("passed")), pr("failed", { failed: ["test", "lint"] }), pr("failed"),
    pr("waiting"), pr("none"), pr("old"), pr("queued"), pr("unasked"), pr("unasked")]);
  expect([x.prs, x.tested, x.passed, x.failed, x.rate.p]).toEqual([14, 8, 6, 2, 0.75]);
  expect([x.waiting, x.none, x.old, x.queued, x.unasked]).toEqual([1, 1, 1, 1, 2]);
  expect(x.failedFirst).toEqual([["test", 2], ["lint", 1]]);
});

test("ci: under 5 answered there are counts and no rate; not read yet isn't none", () => {
  const x = ciOf([pr("passed"), pr("passed"), pr("failed"), pr("none")]);
  expect([x.tested, x.passed, x.rate]).toEqual([3, 2, null]);
  expect(ciOf([]).prs).toBe(0);
  expect(ciOf(null)).toBeNull();
});

test("ci: the checks that failed first most often, three at most, ties by name", () => {
  const x = ciOf([["b"], ["a"], ["a", "c"], ["d"], ["c"]].map((failed) => pr("failed", { failed })));
  expect(x.failedFirst).toEqual([["a", 2], ["c", 2], ["b", 1]]);
});

test("ci: with nothing answered, the reason is the real one", () => {
  expect(unanswered(ciOf([]))).toContain("No pull requests opened by agents");
  expect(unanswered(ciOf([pr("unasked"), pr("queued")]))).toContain("not answered yet");
  expect(unanswered(ciOf([pr("none"), pr("waiting")]))).toContain("not answered yet");
  expect(unanswered(ciOf([pr("none"), pr("unasked")]))).toContain("couldn't be asked");
  expect(unanswered(ciOf([pr("none"), pr("old")]))).toContain("had no CI");
});

test("ci: what isn't in the rate, the likeliest to be in it soon first", () => {
  expect(ciAsideOf(ciOf([pr("old"), pr("none"), pr("unasked"), pr("queued"), pr("waiting"), pr("waiting")])))
    .toBe("2 still running · 1 not asked yet · 1 couldn't be asked · 1 with no CI · 1 too old to ask");
  expect(ciAsideOf(ciOf([pr("passed")]))).toBe("");
});

test("summarize: CI follows the period and the harnesses", () => {
  const all = [s("omp", 1, { id: "a" }), s("omp", 40, { id: "old" }), s("claude", 1, { id: "a" })];
  const prs = [pr("passed"), pr("failed", { h: "claude" }), pr("passed", { id: "old" }), pr("passed", { id: "gone" })];
  const opts = { from: NOW - 7 * DAY, to: NOW + 1, harnesses: new Set(["omp", "claude"]) };
  const r = summarize(all, { ...opts, prs });
  expect([r.ci.prs, r.ci.passed, r.ci.failed]).toEqual([2, 1, 1]);
  expect(summarize(all, { ...opts, prs, harnesses: new Set(["claude"]) }).ci.failed).toBe(1);
  expect(summarize(all, opts).ci).toBeNull();
});
