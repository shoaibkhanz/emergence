// What the board says about a ticket and its sub-tickets.
import { expect, test } from "bun:test";
import { replay } from "./lib.js";
import { cardSays, columns, folded, forYou, isOpen, kidsFor, kidsOn, lanes, partTone, stageAside, stepNow, stepSays, stops, ticketTone, track } from "./board.js";

const MIN = 60000, T = "bun test", APP = "sh app.sh";
const part = (name, more) => ({ name, asked: name, want: [{ what: "Tests pass", cmd: T }], ...more });
const base = [{ type: "created", id: "T1", title: "Limits", repo: "/w/api", asked: "x", h: "codex", rev: "claude" }, { type: "spec", what: "w" }];
const plan = (parts) => ({ type: "plan", want: [{ what: "In the app", cmd: APP, app: true }], parts });
const at = (events) => replay(events.map((e, i) => ({ at: i * MIN, ...(e.type === "started" && { plan: 2 * MIN }), ...e })));
const go = (parts, ...more) => at([...base, plan(parts), { type: "started" }, ...more]);
const h = (n, head) => ({ type: "handin", n, head, diff: [12, 3, 1] }), tried = (n, on, got, cmd = T) => ({ type: "tried", n, on, got, cmd });
const says = (t, n, now = 60 * MIN) => stepSays(t, t.parts[n - 1], now);

test("a sub-ticket says why it stands where it does", () => {
  const planned = at([...base, plan([part("A"), part("B", { after: [1] })])]);
  expect(says(planned, 1)).toMatchObject({ says: "In the plan" });
  const t = go([part("A"), part("B", { after: [1] }), part("C")]);
  expect(says(t, 2).says).toBe("After 1");
  expect(says(t, 3).says).toBe("After 1"); // one at a time, so it's behind the one being built
  const back = go([part("A")], h(1, "a1"), tried(1, "a1", "failed"));
  expect(says(back, 1)).toMatchObject({ says: "Round 2. 1 check failed in Verify", when: "55m" });
  expect(says(go([part("A")], h(1, "a1")), 1).says).toBe("Checking, 1 of 1");
  expect(says(go([part("A")], h(1, "a1"), tried(1, "a1", "passed")), 1).says).toBe("Claude Code is reading the change");
});

test("done says how much changed, and never that a check passed when it wasn't tried", () => {
  const ends = (got) => go([part("A"), part("B")], h(1, "a1"), tried(1, "a1", got), ...(got === "untried" ? [{ type: "approved", n: 1, head: "a1" }] : []), { type: "reviewed", n: 1, head: "a1", problems: [] });
  expect(says(ends("passed"), 1)).toMatchObject({ says: "1 check passed", added: 12, deleted: 3, ok: true });
  expect(says(ends("untried"), 1)).toMatchObject({ says: "1 check not tried", ok: false });
});

test("what needs you is said in red and counted, a new command too", () => {
  const planned = at([...base, plan([part("A")])]);
  expect(forYou(planned)).toMatchObject([{ says: "Start the plan", at: 2 * MIN, n: null }]);
  expect(forYou(planned).length).toBe(1);
  expect(forYou(at([...base, plan([part("A")]), { type: "stopped" }]))).toEqual([]);
  const t = go([part("A")], { type: "added", by: 1, parts: [part("B", { want: [{ what: "One", cmd: "new cmd" }] })] });
  expect(says(t, 2)).toMatchObject({ says: "New command to approve" });
  expect(forYou(t)).toMatchObject([{ says: "Allow a command in sub-ticket 2", n: 2 }]);
  expect(forYou(t, { agent: "asks" }).map((m) => m.says)).toEqual(["Answer Codex in its terminal", "Allow a command in sub-ticket 2"]); // its agent first: nothing else moves
  expect(forYou(t).length).toBe(1);
  const stuck = go([part("A")], ...["a1", "a2", "a3"].flatMap((c) => [h(1, c), tried(1, c, "failed")]));
  expect(says(stuck, 1).says).toBe("Still not right after 3 rounds");
  expect(forYou(stuck).map((m) => m.says)).toEqual(["Decide on sub-ticket 1"]);
  expect(forYou(go([part("A")])).length).toBe(0);
});

test("its place in the seven stages: before, now, and still to come", () => {
  expect(track(go([part("A")]))).toMatchObject({ i: 2, name: "Build" });
  const done = go([part("A")], h(1, "a1"), tried(1, "a1", "passed"), { type: "reviewed", n: 1, head: "a1", problems: [] });
  expect(track(done)).toMatchObject({ i: 3, name: "Checking, 1 of 1" });
  expect(folded(done, {})).toBe(false);
  expect(folded(done, { T1: true })).toBe(true);
  const ready = at([...done.events.map(({ at: _at, ...e }) => e), tried(null, "a1", "passed", APP)]);
  expect([track(ready).name, folded(ready, {})]).toEqual(["Approve", true]); // nothing left on the board to follow
});

const reviewed = (n, head) => ({ type: "reviewed", n, head, problems: [] });
const whole = [h(1, "a1"), tried(1, "a1", "passed"), reviewed(1, "a1")], okd = [...whole, tried(null, "a1", "passed", APP), { type: "approved", n: null, head: "a1" }];
test("a ticket is one card, and it moves as a whole", () => {
  const where = (t) => columns([t]).find((c) => c.tickets.length).id;
  const one = (...more) => go([part("A")], ...more);
  expect([at(base.slice(0, 1)), at([...base, plan([part("A")])]), one(), one(...whole.slice(0, 1)), one(...whole), one(...whole, tried(null, "a1", "passed", APP)), one(...okd), one(...okd, { type: "merged", commit: "m1" }), one({ type: "stopped" })].map(where))
    .toEqual(["todo", "todo", "build", "build", "verify", "approve", "approve", "done", "done"]);
  expect([cardSays(one()), cardSays(one(...whole)), cardSays(one(...okd)), cardSays(at([...base, plan([part("A")])]))]).toEqual(["0 of 1 done", "Checking, 1 of 1", "Approved, not merged", null]);
  expect([at(base), one(), one(...okd)].map(stageAside)).toEqual(["Plan", null, null]); // Build's column says Build
});

test("its card names the sub-ticket being worked on, and why it's there again", () => {
  expect(stepNow(go([part("A"), part("B")]))).toEqual({ n: 1, name: "A", says: null });
  expect(stepNow(go([part("A")], h(1, "a1"))).says).toBe("Checking, 1 of 1");
  expect(stepNow(go([part("A")], h(1, "a1"), tried(1, "a1", "failed"))).says).toBe("Round 2. 1 check failed in Verify");
  expect([stepNow(go([part("A")], ...whole)), stepNow(at(base)), stepNow(go([part("A")], { type: "stopped" }))]).toEqual([null, null, null]);
});

test("what needs you is first in its column, and the arrows walk the cards, then the open one's sub-tickets", () => {
  const a = go([part("A"), part("B")]), b = { ...go([part("A")], { type: "added", by: 1, parts: [part("C", { want: [{ what: "One", cmd: "new cmd" }] })] }), id: "T2" }, c = { ...at(base), id: "T3" };
  expect(stops([a, b, c, { id: "T4", unreadable: "x" }], null)).toEqual(["T3", "T2", "T1"]);
  expect(stops([a, b, c], "T1")).toEqual(["T3", "T2", "T1", "T1.1", "T1.2"]);
});

test("a merged ticket stays with the active ones for a day; a stopped one leaves at once", () => {
  const t = go([part("A")], ...okd, { type: "merged", commit: "m1" });
  expect([isOpen(t, t.merged.at + 60 * MIN), isOpen(t, t.merged.at + 1441 * MIN), isOpen(go([part("A")], { type: "stopped" }), 0), isOpen(at(base), 0)]).toEqual([true, false, false, true]);
});

test("a card lists the sub-agents still running first, then the newest that finished", () => {
  const kid = (id, running, time) => ({ id, running, startedAt: time, updatedAt: time }), all = [kid("a", false, 1), kid("b", true, 5), kid("c", false, 9), kid("d", true, 2)];
  expect(kidsOn(all, false)).toMatchObject({ rest: 0 });
  expect(kidsOn(all, false).show.map((k) => k.id)).toEqual(["d", "b", "c", "a"]);
  const many = [...all, kid("e", false, 3), kid("f", false, 4)];
  expect([kidsOn(many, false).show.length, kidsOn(many, false).rest, kidsOn(many, true).show.length]).toEqual([4, 2, 6]);
});

test("a ticket's sub-tickets move from To do to Done, each with the sub-agents started for it", () => {
  const t = go([part("A"), part("B", { after: [1] })], h(1, "a1"), tried(1, "a1", "passed"), { type: "reviewed", n: 1, head: "a1", problems: [] }); // started at 3m, 1 handed in at 4m
  const kid = (id, startedAt, running) => ({ id, title: id, running, startedAt, finishedAt: running ? null : startedAt + 1 });
  const of = (kids, x = t) => [lanes(x).map((l) => [l.id, l.steps.map((p) => p.n)]), Object.fromEntries([null, 1, 2].map((n) => [n, kidsFor(x, kids, n).map((k) => k.id)]))];
  const early = kid("early", MIN, false), one = kid("one", 3.5 * MIN, false), two = kid("two", 9 * MIN, true);
  expect(of([early, one, two])).toEqual([[["todo", []], ["now", [2]], ["done", [1]]], { null: ["early"], 1: ["one"], 2: ["two"] }]);
  expect(of([kid("a", null, true)], at(base))).toEqual([[["todo", []], ["now", []], ["done", []]], { null: ["a"], 1: [], 2: [] }]); // before there's a plan
});

test("whether it's moving or waits for you: a ticket moves while any sub-ticket does", () => {
  const tones = (t, held) => [ticketTone(t, forYou(t, { agent: held ? "asks" : null })), ...t.parts.map((p) => partTone(t, p, held))], two = [part("A"), part("B")];
  const asksToo = go([part("A")], { type: "added", by: 1, parts: [part("B", { want: [{ what: "One", cmd: "new cmd" }] })] });
  const stuck = go([part("A")], ...["a1", "a2", "a3"].flatMap((c) => [h(1, c), tried(1, c, "failed")]));
  expect(tones(at([...base, plan(two)]))).toEqual(["you", "next", "next"]);
  expect(tones(go(two))).toEqual(["now", "now", "next"]);
  expect(tones(go(two), true)).toEqual(["you", "you", "next"]); // its agent asks something in its terminal
  expect(tones(asksToo)).toEqual(["now", "now", "you"]);
  expect(tones(stuck)).toEqual(["you", "you"]);
  const okay = go([part("A")], ...okd), sent = go([part("A")], ...okd, { type: "proposed", head: "a1", url: "https://github.example/a/api/pull/7" });
  expect([okay, sent].map((t) => tones(t))).toEqual([["you", "done"], ["wait", "done"]]);
  expect([forYou(okay), forYou(okay, { server: true }), forYou(sent)].map((l) => l.map((m) => m.says))).toEqual([["Merge it"], ["Open its pull request"], []]);
  expect(tones(go([part("A")], ...okd, { type: "merged", commit: "m1" }))).toEqual(["done", "done"]);
  expect(tones(go(two, { type: "stopped" }))).toEqual(["done", "next", "next"]);
});

test("a pull request that failed, conflicts, was closed or lacks the newest work waits for you; one that's well doesn't", () => {
  const url = "https://github.example/a/api/pull/7", t = go([part("A")], ...okd, { type: "proposed", head: "a1", url }), open = { state: "OPEN", checks: "passed", conflicts: false };
  const says = (there, x = t) => forYou(x, { there })[0]?.says ?? null;
  expect([null, open, { ...open, checks: "running" }, { ...open, checks: null }].map((there) => says(there))).toEqual([null, null, null, null]);
  expect([{ ...open, checks: "failed" }, { ...open, conflicts: true }, { ...open, state: "CLOSED" }].map((there) => says(there))).toEqual(["Fix its pull request: its checks failed", "Fix its pull request: it conflicts with null", "Open another pull request"]);
  expect(says(open, { ...t, pushed: "a0" })).toBe("Send its new commits");
  expect([cardSays(t), cardSays(t, open), cardSays(t, { ...open, state: "CLOSED" })]).toEqual(["Pull request 7 is open", "Pull request 7 is open", "Pull request 7 was closed"]);
  expect([null, { ...open, checks: "failed" }].map((there) => ticketTone(t, forYou(t, { there })))).toEqual(["wait", "you"]);
  const well = { ...go([part("A")], ...okd, { type: "proposed", head: "a1", url }), id: "T8" };
  expect(stops([well, t], null, (x) => (x.id === "T1" ? 1 : 0))).toEqual(["T1", "T8"]); // what needs you is first
});
