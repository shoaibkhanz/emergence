// A ticket's rules: its stage follows from what happened, and what can't have happened is refused.
import { expect, test } from "bun:test";
import { after, agentFor, refuses, replay, toTry } from "./lib.js";

const T = "bun test", APP = "sh tests/app.sh";
const start = { type: "created", id: "T1", title: "Rate limits", repo: "/w/api", asked: "Add rate limits.", h: "codex", rev: "claude" };
const spec = { type: "spec", what: "One client can't slow the rest down.", out: ["Limits per plan"] };
const plan = (parts, want = [{ what: "A real client is refused", cmd: APP, app: true }]) => ({ type: "plan", want, parts });
const part = (name, more) => ({ name, asked: `${name}.`, want: [{ what: "Every test passes", cmd: T }], ...more });
const passed = (n, head, cmd = T) => ({ type: "tried", n, cmd, on: head, got: "passed" });
const failed = (n, head, cmd = T) => ({ type: "tried", n, cmd, on: head, got: "failed", out: "1 fail" });
const handin = (n, head) => ({ type: "handin", n, head, out: "Done." });
const fine = (n, head) => ({ type: "reviewed", n, head, problems: [] });
// A start or a change names the plan you read by its time: here, the last one handed in.
const dated = (events) => events.map((e, i) => ({ at: i, ...((e.type === "started" || (e.type === "back" && e.n == null)) && { plan: events.slice(0, i).findLastIndex((x) => x.type === "plan") }), ...e }));
const go = (...events) => replay(dated([start, ...events]));
const begun = (parts = [part("Count"), part("Refuse", { after: [1] })], want) => [spec, plan(parts, want), { type: "started" }];
const stages = (t) => t.parts.map((p) => p.stage);

test("spec, then a plan that waits for you, then one sub-ticket at a time", () => {
  expect(go().stage).toBe("spec");
  expect(go(spec).stage).toBe("plan");
  expect(go(spec, plan([part("Count")]))).toMatchObject({ stage: "plan", hold: 2, parts: [{ n: 1, stage: "todo" }] });
  const t = go(...begun([part("Count"), part("Count more")]));
  expect(t).toMatchObject({ stage: "build", hold: null, okd: [APP, T] });
  expect(stages(t)).toEqual(["build", "todo"]); // one agent makes the changes, so the second waits its turn
});

test("your words about a plan send it back to Spec, and it has to be handed in again", () => {
  const t = go(spec, plan([part("Count")]), { type: "back", text: "Leave webhooks out." });
  expect(t).toMatchObject({ stage: "spec", hold: null, said: ["Leave webhooks out."] });
  expect(refuses(t, { type: "started" })).toBeTruthy();
});

test("a hand-in is checked before anyone reads it, then reviewed, and the next one starts once it has passed", () => {
  const two = begun([part("Count"), part("Docs")]);
  const t = go(...two, handin(1, "aaa1111"));
  expect(stages(t)).toEqual(["verify", "todo"]);
  expect(toTry(t)).toEqual({ n: 1, cmd: T, on: "aaa1111" });
  expect(refuses(t, fine(1, "aaa1111"))).toBeTruthy(); // nobody reviews what hasn't passed
  expect(stages(go(...two, handin(1, "aaa1111"), passed(1, "aaa1111")))).toEqual(["review", "build"]);
  expect(stages(go(...two, handin(1, "aaa1111"), passed(1, "aaa1111"), fine(1, "aaa1111")))).toEqual(["done", "build"]);
});

test("a failed check or a problem found goes back to Build and through both again", () => {
  const t = go(...begun(), handin(1, "aaa1111"), failed(1, "aaa1111"));
  expect(t.parts[0]).toMatchObject({ stage: "build", round: 2, from: "verify", why: "1 check failed" });
  const again = go(...begun(), handin(1, "aaa1111"), failed(1, "aaa1111"), handin(1, "bbb2222"), passed(1, "bbb2222"), { type: "reviewed", n: 1, head: "bbb2222", problems: [{ at: "a.js:9", what: "Off by one" }] });
  expect(again.parts[0]).toMatchObject({ stage: "build", round: 3, from: "review", why: "1 problem found" });
});

test("what was sent back waits its turn when another sub-ticket is changing files, then goes first", () => {
  const three = begun([part("Count"), part("Docs"), part("Help")]);
  const found = [...three, handin(1, "a1"), passed(1, "a1"), { type: "reviewed", n: 1, head: "a1", problems: [{ what: "Off by one" }] }];
  expect(stages(go(...found))).toEqual(["todo", "build", "todo"]);
  expect(stages(go(...found, handin(2, "b2"), passed(2, "b2")))).toEqual(["build", "review", "todo"]);
  expect(stages(go(...found, handin(2, "b2"), failed(2, "b2")))).toEqual(["todo", "build", "todo"]); // else the first would fail on what the second broke
});

test("still wrong after three rounds comes to you", () => {
  const round = (head) => [handin(1, head), failed(1, head)];
  expect(go(...begun(), ...round("a1"), ...round("a2"), ...round("a3")).parts[0]).toMatchObject({ stage: "approve", stuck: true, round: 3 });
});

test("a result counts only for the commit it was tried on, and only if you approved the command", () => {
  const t = go(...begun(), handin(1, "aaa1111"));
  expect(refuses(t, passed(1, "old0000"))).toBeTruthy();
  expect(refuses(t, passed(1, "aaa1111", "rm -rf x"))).toBeTruthy();
  const newer = go(...begun(), handin(1, "aaa1111"), handin(1, "bbb2222")); // committed again before its checks ran
  expect(newer.parts[0]).toMatchObject({ stage: "verify", round: 1, head: "bbb2222" });
  expect(refuses(newer, passed(1, "aaa1111"))).toBeTruthy();
});

test("a new command waits for you: allowed it runs, refused its check stays not checked", () => {
  const found = { type: "added", by: 1, parts: [part("Charge once", { want: [{ what: "One payment", cmd: "bun test charge" }] })] };
  const t = go(...begun([part("Count")]), found, handin(1, "a1"), passed(1, "a1"), fine(1, "a1"));
  expect(t.parts[1]).toMatchObject({ n: 2, by: 1, stage: "todo" });
  expect(t.waiting).toEqual(["bun test charge"]);
  const yes = go(...begun([part("Count")]), found, handin(1, "a1"), passed(1, "a1"), fine(1, "a1"), { type: "allowed", cmd: "bun test charge" });
  expect(yes.parts[1].stage).toBe("build");
  const no = go(...begun([part("Count")]), found, handin(1, "a1"), passed(1, "a1"), fine(1, "a1"), { type: "refused", cmd: "bun test charge" }, handin(2, "b2"));
  expect(no.parts[1].stage).toBe("review"); // nothing to run
  expect(no.parts[1].want[0].got).toBeUndefined();
});

test("a check that couldn't be tried isn't a failure, and never a pass: you say whether to go on", () => {
  const t = go(...begun(), handin(1, "a1"), { type: "tried", n: 1, cmd: T, on: "a1", got: "untried", why: "No bun here." });
  expect(t.parts[0]).toMatchObject({ stage: "approve", round: 1, why: "1 check couldn't be tried", want: [{ got: "untried", why: "No bun here." }] });
  const on = go(...begun([part("Count"), part("Docs")]), handin(1, "a1"), { type: "tried", n: 1, cmd: T, on: "a1", got: "untried" });
  expect(stages(on)).toEqual(["approve", "todo"]);
  expect(stages(replay([...on.events, { type: "approved", n: 1, head: "a1", at: 99 }]))).toEqual(["review", "build"]); // still read by the reviewer
});

test("a sub-ticket that changed no files is done at once, but not one that has checks", () => {
  const t = go(...begun([part("Look", { want: [] }), part("Count")]));
  expect(stages(replay([...t.events, { at: 9, ...handin(1, null) }]))).toEqual(["done", "build"]);
  expect(refuses(go(...begun()), handin(1, null))).toBeTruthy();
});

test("you see one before the end only when it's risky", () => {
  expect(stages(go(...begun(), handin(1, "a1"), passed(1, "a1"), fine(1, "a1")))[0]).toBe("done");
  expect(stages(go(...begun([part("Charge", { risk: "It changes how people pay" }), part("Docs", { after: [1] })]), handin(1, "a1"), passed(1, "a1"), fine(1, "a1")))).toEqual(["approve", "todo"]);
});

const whole = [...begun([part("Count")]), handin(1, "a1"), passed(1, "a1"), fine(1, "a1")];
test("after the last one the whole ticket is checked, comes to you, and merges only after your yes", () => {
  const t = go(...whole);
  expect(t).toMatchObject({ stage: "verify", head: "a1" });
  expect(toTry(t)).toEqual({ n: null, cmd: APP, on: "a1" });
  const ready = go(...whole, passed(null, "a1", APP));
  expect(ready.stage).toBe("approve");
  expect(refuses(ready, { type: "merged", commit: "m1" })).toBeTruthy();
  expect(refuses(ready, { type: "approved", n: null, head: "old0000" })).toBeTruthy(); // you approved something else
  const yes = [...whole, passed(null, "a1", APP), { type: "approved", n: null, head: "a1" }];
  expect(go(...yes)).toMatchObject({ stage: "merge", merged: null });
  expect(go(...yes, { type: "merged", commit: "m1" })).toMatchObject({ stage: "merge", merged: { commit: "m1" } });
});

test("the whole ticket failing needs a sub-ticket that fixes it, then every check again", () => {
  const bad = [...whole, failed(null, "a1", APP)];
  expect(go(...bad)).toMatchObject({ stage: "build", round: 2, why: "1 check failed" });
  expect(toTry(go(...bad))).toBe(null); // the same commit isn't tried twice
  const fix = [...bad, { type: "added", by: "whole", parts: [part("Fix it")] }, handin(2, "b2"), passed(2, "b2"), fine(2, "b2")];
  expect(go(...fix)).toMatchObject({ stage: "verify", head: "b2" });
});

test("sending finished work back adds your words as a sub-ticket", () => {
  const t = go(...whole, passed(null, "a1", APP), { type: "back", n: null, text: "Say it in the docs too." });
  expect(t).toMatchObject({ stage: "build", round: 1 });
  expect(t.parts[1]).toMatchObject({ n: 2, asked: "Say it in the docs too.", stage: "build" });
});

test("a plan has to say how it will be checked, once with the real app", () => {
  const t = go(spec), no = (e) => refuses(t, e);
  expect(no(plan([]))).toBeTruthy();
  expect(no(plan([part("Count")], [{ what: "Tests pass", cmd: T }]))).toMatch(/real app/);
  expect(no(plan([part("Count", { after: [2] }), part("Docs")]))).toBeTruthy(); // waits for a later one: it would never start
  expect(no(plan([part("Count")]))).toBe(null);
  for (const odd of [null, {}, { type: "plan" }, plan("x"), plan([null]), plan([part("Count", { after: "1" })]), plan([part("Count")], "x"), { ...spec, out: "x" }]) expect(typeof refuses(t, odd)).toBe("string"); // an agent wrote it
});

test("a command that could read differently from what it runs is refused", () => {
  const t = go(spec), why = (cmd) => refuses(t, plan([part("Count", { want: [{ what: "Tests pass", cmd }] })]));
  expect(why("bun test --only 'a  b'")).toBe(null);
  for (const cmd of ["bun test\nrm x", "bun test\u200b", "bun \u202etset", "bun\u00a0test", "bun\ttest", "bun test\ufe0f", "bun\u034f test", "bun\u3164test", "bun\u2800test"]) expect(why(cmd)).toMatch(/hidden characters/);
});

test("a ticket that came to you after three rounds takes no more work until you say so", () => {
  const again = (i) => [{ type: "added", by: "whole", parts: [part(`Fix ${i}`)] }, handin(i, `c${i}`), passed(i, `c${i}`), fine(i, `c${i}`), failed(null, `c${i}`, APP)];
  const t = go(...whole, failed(null, "a1", APP), ...again(2), ...again(3));
  expect(t).toMatchObject({ stage: "approve", stuck: true });
  expect(refuses(t, { type: "added", by: "whole", parts: [part("One more")] })).toBeTruthy(); // else your yes would cover work you never saw
});

test("work that was committed can't be handed in as nothing changed", () => {
  const t = go(...begun([part("Charge", { want: [], risk: "It changes how people pay" })]), handin(1, "a1"), { type: "reviewed", n: 1, head: "a1", problems: [{ what: "It charges twice" }] });
  expect(t.parts[0].stage).toBe("build");
  expect(refuses(t, handin(1, null))).toBeTruthy();
});

test("you start the plan you read, not one that took its place meanwhile", () => {
  const t = go(spec, plan([part("Count")]), { type: "back", text: "Smaller." }, spec, plan([part("Other")]));
  expect(refuses(t, { type: "started", plan: 2 })).toMatch(/changed/);
  expect(refuses(t, { type: "back", n: null, text: "x", plan: 2 })).toMatch(/changed/);
  expect(refuses(t, { type: "started" })).toBeTruthy();
  expect(refuses(t, { type: "started", plan: 5 })).toBe(null);
});

test("an agent can't write a check's result into its own plan", () => {
  const sure = { what: "Tests pass", cmd: T, got: "passed", on: "a1" }, said = { what: "Looks right", got: "passed", on: "a1" };
  const t = go(...begun([part("Count", { want: [sure, said] })], [{ ...sure, cmd: APP, app: true }]), handin(1, "a1"));
  expect(t.parts[0].stage).toBe("verify"); // not tried yet, whatever it says
  expect([...t.want, ...t.parts[0].want].some((c) => c.got)).toBe(false);
});

test("a review is about one commit: the next one hasn't been read", () => {
  const t = go(...begun(), handin(1, "a1"), passed(1, "a1"), { type: "reviewed", n: 1, head: "a1", problems: [{ what: "Off by one" }] }, handin(1, "b2"));
  expect(t.parts[0].problems).toBe(null);
});

test("anything of the wrong kind an agent wrote is refused, not kept to break the board", () => {
  const odd = { toString: 1 }, building = go(...begun()), reviewing = go(...begun(), handin(1, "a1"), passed(1, "a1"));
  for (const more of [{ risk: odd }, { risk: "" }, { name: odd }, { after: [odd] }]) expect(typeof refuses(go(spec), plan([part("Count", more)]))).toBe("string");
  for (const e of [{ by: odd }, { by: 9 }, { by: "you" }]) expect(typeof refuses(building, { type: "added", parts: [part("More")], ...e })).toBe("string");
  for (const more of [{ out: { text: "Done" } }, { diff: odd }, { diff: [1, 2] }, { diff: ["1", 2, 3] }, { paths: [odd] }, { paths: "a" }]) expect(typeof refuses(building, { ...handin(1, "a1"), ...more })).toBe("string");
  expect(typeof refuses(reviewing, { ...fine(1, "a1"), problems: [{ what: "x", at: { file: "a.js" } }] })).toBe("string");
});

test("what can't have happened changes nothing, and is kept to be shown", () => {
  const t = go({ type: "approved", n: null, head: "x" }, { type: "nonsense" }, spec);
  expect(t.stage).toBe("plan");
  expect(t.odd.length).toBe(2);
  expect(() => replay([])).toThrow();
});

test("a ticket that was only a link takes its name from what the agent read; one you named keeps yours", () => {
  const named = { ...spec, title: "Limit each client" };
  expect(go(named).title).toBe(start.title);
  expect(replay([{ at: 0, ...start, title: "Jira PAY-214", named: false }, { at: 1, ...named }]).title).toBe("Limit each client");
  expect(typeof refuses(go(), { ...spec, title: {} })).toBe("string");
});

test("a name the agent gives is one short line, as it's drawn on the board", () => {
  const born = { type: "created", at: 1, id: "T1", title: "PAY-1", repo: "/r", from: null, asked: "x", h: "pi", rev: "omp", named: false };
  const at = (events) => replay([born, ...events]), spec = { type: "spec", what: "w", out: [] }, plan = (name) => ({ type: "plan", parts: [{ name, asked: "a" }], want: [{ what: "w", cmd: "c", app: true }] });
  for (const bad of ["x".repeat(121), "a\nb", "a\u202eb"]) {
    expect(refuses(at([]), { ...spec, title: bad })).toContain("one line");
    expect(refuses(at([{ ...spec, at: 2 }]), plan(bad))).toContain("one line");
  }
  expect([refuses(at([]), { ...spec, title: "Limité 制限" }), refuses(at([{ ...spec, at: 2 }]), plan("x".repeat(120)))]).toEqual([null, null]);
});

test("the next sub-ticket waits until the last one's checks have passed, and a command you haven't approved is never next to run", () => {
  const two = begun([part("Count"), part("Tidy")]);
  expect(stages(go(...two, handin(1, "a1")))).toEqual(["verify", "todo"]);
  expect(stages(go(...two, handin(1, "a1"), passed(1, "a1")))).toEqual(["review", "build"]);
  expect(stages(go(...two, handin(1, "a1"), failed(1, "a1")))).toEqual(["build", "todo"]);
  const t = go(...two, handin(1, "a1")); expect([toTry(t).cmd, toTry({ ...t, okd: [] })]).toEqual([T, null]);
  const stuck = ["a1", "a2", "a3"].flatMap((h) => [handin(1, h), failed(1, h)]);
  expect(stages(go(...two, ...stuck))).toEqual(["approve", "todo"]); // it comes to you, and nothing is built on it meanwhile
  expect(stages(go(...two, ...stuck, { type: "approved", n: 1, head: "a3" }))).toEqual(["done", "build"]);
});

test("a check has one result on a commit, and a sub-ticket isn't handed in again while another is being built", () => {
  const two = [...begun([part("Count", { want: [{ what: "One", cmd: T }, { what: "Two", cmd: "bun two" }] }), part("Tidy")]), handin(1, "a1")];
  expect(refuses(go(...two, failed(1, "a1")), passed(1, "a1"))).toMatch(/already/); // a second window's run of it
  const t = go(...two, passed(1, "a1"), passed(1, "a1", "bun two")); expect(stages(t)).toEqual(["review", "build"]);
  expect(refuses(t, handin(1, "b2"))).toMatch(/2 is being built/); expect(refuses(t, handin(2, "b2"))).toBe(null);
});

test("what doesn't pass is still fixed first after you sent it back", () => {
  const three = ["b1", "b2", "b3"].flatMap((h) => [handin(2, h), failed(2, h)]);
  const t = go(...begun([part("Count"), part("Docs")]), handin(1, "a1"), passed(1, "a1"), ...three, { type: "reviewed", n: 1, head: "a1", problems: [{ what: "Off by one" }] });
  expect(stages(t)).toEqual(["todo", "approve"]);
  expect(stages(replay([...t.events, { type: "back", n: 2, text: "Try a queue.", at: 99 }]))).toEqual(["todo", "build"]);
});

test("the model and effort picked for each part are kept, and nothing but a plain name is taken", () => {
  const how = { build: { model: "anthropic/claude-x:free", effort: "high" }, review: { model: null, effort: null } };
  const t = replay([{ at: 0, ...start, how }]); expect([agentFor(t, "build"), agentFor(t, "review")]).toEqual([{ h: "codex", model: "anthropic/claude-x:free", effort: "high" }, { h: "claude", model: null, effort: null }]);
  expect(agentFor(go(), "build")).toEqual({ h: "codex", model: null, effort: null }); // a ticket from before
  for (const bad of ["--yolo", "a b", "a\nb", "", 3, "$(x)"]) expect(refuses(null, { ...start, how: { build: { model: bad } } })).toBeTruthy();
  expect(refuses(null, { ...start, how: { other: {} } })).toBeTruthy();
});
test("an agent's questions wait for you, one answer each, and what it hands in meanwhile is refused", () => {
  const born = { type: "created", id: "T1", title: "x", repo: "/r", asked: "x", h: "pi", rev: "omp", skills: [{ name: "tdd", path: "/s/tdd" }] }, asked = { type: "asked", questions: [{ ask: "Which one?", options: ["A", "B"] }, { ask: "How many?" }] };
  const t = replay([{ ...born, at: 1 }, { ...asked, at: 2 }]); expect([t.asking.questions.length, t.stage, t.odd]).toEqual([2, "spec", []]);
  expect(after(t, { ...asked, questions: [{ ask: "Only this?" }], at: 3 }).asking.questions.map((q) => q.ask)).toEqual(["Only this?"]);
  for (const e of [{ type: "spec", what: "w" }, { type: "answered", of: 2, answers: ["A"] }, { type: "answered", of: 2, answers: ["A", " "] }, { type: "answered", of: 1, answers: ["A", "2"] }]) expect(refuses(t, e)).not.toBe(null);
  const on = after(t, { type: "answered", of: 2, answers: ["A", "2"], at: 3 }); expect([on.asking, on.talk]).toEqual([null, [{ n: null, ask: "Which one?", answer: "A" }, { n: null, ask: "How many?", answer: "2" }]]);
  const spec = after(on, { type: "spec", what: "w", skills: [{ name: "tdd", used: "Tests first" }], at: 4 }); expect(spec.used).toEqual({ tdd: "Tests first" });
  expect(refuses(spec, { ...asked, questions: Array(7).fill({ ask: "x" }) })).toContain("1 to 6"); expect(refuses(on, { type: "spec", what: "w", skills: "tdd" })).toContain("skills"); expect(refuses(null, { ...born, skills: [{ name: "x", path: "../y" }] })).not.toBe(null);
});
