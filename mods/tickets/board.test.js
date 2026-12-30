// What the board says about a ticket and its sub-tickets.
import { expect, test } from "bun:test";
import { replay } from "./lib.js";
import { cardSays, cell, columns, folded, redOf, stageSays, stops, track, yours } from "./board.js";

const MIN = 60000, T = "bun test", APP = "sh app.sh";
const part = (name, more) => ({ name, asked: name, want: [{ what: "Tests pass", cmd: T }], ...more });
const base = [{ type: "created", id: "T1", title: "Limits", repo: "/w/api", asked: "x", h: "codex", rev: "claude" }, { type: "spec", what: "w" }];
const plan = (parts) => ({ type: "plan", want: [{ what: "In the app", cmd: APP, app: true }], parts });
const at = (events) => replay(events.map((e, i) => ({ at: i * MIN, ...(e.type === "started" && { plan: 2 * MIN }), ...e })));
const go = (parts, ...more) => at([...base, plan(parts), { type: "started" }, ...more]);
const h = (n, head) => ({ type: "handin", n, head, diff: [12, 3, 1] }), tried = (n, on, got, cmd = T) => ({ type: "tried", n, on, got, cmd });
const says = (t, n, now = 60 * MIN) => cardSays(t, t.parts[n - 1], now);

test("a card says why it stands where it does", () => {
  const planned = at([...base, plan([part("A"), part("B", { after: [1] })])]);
  expect(says(planned, 1)).toMatchObject({ says: "In the plan" });
  const t = go([part("A"), part("B", { after: [1] }), part("C")]);
  expect(says(t, 2).says).toBe("After 1");
  expect(says(t, 3).says).toBe("After 1"); // one at a time, so it's behind the one being built
  const back = go([part("A")], h(1, "a1"), tried(1, "a1", "failed"));
  expect(says(back, 1)).toMatchObject({ says: "Round 2. 1 check failed in Verify", when: "55m" });
  expect(says(go([part("A")], h(1, "a1")), 1).says).toBe("Verify, 1 of 1");
  expect(says(go([part("A")], h(1, "a1"), tried(1, "a1", "passed")), 1).says).toBe("Review, reading the change");
});

test("done says how much changed, and never that a check passed when it wasn't tried", () => {
  const ends = (got) => go([part("A"), part("B")], h(1, "a1"), tried(1, "a1", got), { type: "reviewed", n: 1, head: "a1", problems: [] });
  expect(says(ends("passed"), 1)).toMatchObject({ added: 12, deleted: 3, ok: true });
  expect(says(ends("untried"), 1)).toMatchObject({ says: "1 check not tried", ok: false });
});

test("what needs you is said in red and counted, a new command too", () => {
  const planned = at([...base, plan([part("A")])]);
  expect(redOf(planned, 60 * MIN)).toEqual(["Plan ready 58m"]);
  expect(yours(planned)).toBe(1);
  expect(redOf(at([...base, plan([part("A")]), { type: "stopped" }]), 60 * MIN)).toEqual([]);
  const t = go([part("A")], { type: "added", by: 1, parts: [part("B", { want: [{ what: "One", cmd: "new cmd" }] })] });
  expect(says(t, 2)).toMatchObject({ says: "New command to approve", red: true });
  expect(redOf(t, 60 * MIN)).toEqual(["Needs you 56m"]);
  expect(yours(t)).toBe(1);
  const stuck = go([part("A")], ...["a1", "a2", "a3"].flatMap((c) => [h(1, c), tried(1, c, "failed")]));
  expect(says(stuck, 1).says).toBe("Still not right after 3 rounds");
  expect(redOf(stuck, 60 * MIN)[0]).toMatch(/^1 check failed/);
  expect(yours(go([part("A")]))).toBe(0);
});

test("its place in the seven stages: before, now, and still to come", () => {
  expect(track(go([part("A")]))).toMatchObject({ i: 2, name: "Build" });
  const done = go([part("A")], h(1, "a1"), tried(1, "a1", "passed"), { type: "reviewed", n: 1, head: "a1", problems: [] });
  expect(track(done)).toMatchObject({ i: 3, name: "Verify, 1 of 1" });
  expect(folded(done, {})).toBe(false);
  expect(folded(done, { T1: true })).toBe(true);
  const ready = at([...done.events.map(({ at: _at, ...e }) => e), tried(null, "a1", "passed", APP)]);
  expect([track(ready).name, folded(ready, {})]).toEqual(["Approve", true]); // nothing left on the board to follow
  expect(folded({ id: "T2", unreadable: "x" }, {})).toBe(true);
});

test("a long column folds, and the arrows walk what is drawn", () => {
  const t = go([part("A"), part("B"), part("C"), part("D"), part("E")]);
  expect(columns([t]).map((c) => c.n)).toEqual([4, 1, 0, 0, 0]);
  expect(cell(t, "todo", {})).toMatchObject({ rest: 2 });
  expect(cell(t, "todo", {}).show.map((p) => p.n)).toEqual([2, 3]);
  expect(cell(t, "todo", { "T1-todo": true })).toMatchObject({ rest: 2, open: true });
  expect(stops([t], {}, {})).toEqual(["T1", "T1.2", "T1.3", "T1.1"]);
  expect(stops([t], { T1: true }, {})).toEqual(["T1"]);
});

test("a ticket's line says in words where all of it is, unless the red says so already", () => {
  const t = at([...base, plan([part("A"), part("B")]), { type: "started" }]);
  expect(stageSays(t, 60 * MIN)).toBe("Build, 0 of 2 done");
  expect(stageSays(at([...base, plan([part("A")])]), 60 * MIN)).toBe(null); // "Plan ready"
  expect([stageSays(at(base.slice(0, 1)), 0), stageSays(at([...base, { type: "stopped" }]), 0)]).toEqual(["Spec", "Stopped"]);
});
