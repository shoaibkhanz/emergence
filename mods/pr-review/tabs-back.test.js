// The Git panel's tabs: coming back to Pull requests reads it exactly once, out of the draw, and moves nothing that's
// half-written. Through the real init() and render() (tabs-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, failed, hold, settle, wake, begin, end } from "./changes-setup.js";
import { go, draw, show, press, pick, later, key, forge, isPr } from "./tabs-setup.js";

beforeEach(begin);
afterEach(end);

// What's open, and what coming back to it reads. With lines selected or a commit picked, a compare's poll has nothing
// to wait for, so it would ask for a redraw at once: drawing refuses that (tabs-setup.js).
const DIFF = `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -0,0 +1,9 @@\n${"+x\n".repeat(9)}`;
const COMPARE = { "merge-base": "base\n", "log ": "1234567\tann\t2026-12-01T10:00:00Z\tOne\n", "diff --no-color": DIFF, show: DIFF };
const OPEN = [["a PR", "rail-1", () => {}, ["graphql", "list"]],
  ["Compare branches with lines selected", "rail-0", () => { view.cur.sel = { fi: 0, anchor: 1, focus: 2 }; }, ["list"]],
  ["Compare branches with a commit picked", "rail-0", () => { key("]"); }, ["list"]]];
const reads = (n) => forge(n).map((line) => line.split(" ")[1]).sort();
const held = () => { const s = view.cur, d = s.diffs.get(s.entry); return structuredClone([s.name, s.entry, s.sel, d.commit, d.files.length, Boolean(d.polling)]); };
async function opened(id, set) {
  await go({ gh: COMPARE });
  await press(id);
  set();
  await show();
  const was = held();
  expect([was[4] > 0, id === "rail-1" || Boolean(was[2]) !== Boolean(was[3])]).toEqual([true, true]);
  return was;
}
const moveTo = async (cwd) => { await pick("changes"); w.cwd = cwd; await pick("prs"); };

test("with the window over the panel, going back to Pull requests reads nothing until it closes", async () => {
  await go();
  await press("rail-1");
  await pick("changes");
  w.saved["pr-review.window"] = "o9";
  const n = w.runs.length;
  await pick("prs");
  await later(10000);
  expect(forge(n)).toEqual([]);
  w.saved["pr-review.window"] = null;
  await show();
  expect(reads(n)).toEqual(["graphql", "list"]);
});

test("hidden while on Changes, going back to Pull requests still reads once, after it has found its repo", async () => {
  await go();
  await press("rail-1");
  await pick("changes");
  w.hidden = true;
  await later(10000);
  w.hidden = false;
  await show();
  const slow = hold(), top = w.git["rev-parse"], n = w.runs.length;
  w.git["rev-parse"] = () => slow;
  await pick("prs");
  expect(forge(n)).toEqual([]);
  slow.answer(top({ cwd: w.cwd }));
  await show();
  expect(reads(n)).toEqual(["graphql", "list"]);
});

const IN_BETWEEN = {
  "at once": () => {},
  "the panel hidden in between": async () => { w.hidden = true; await later(10000); w.hidden = false; await show(); },
  "with a window on top until then": async (n) => {
    w.saved["pr-review.window"] = "o9";
    await pick("prs");
    await later(10000);
    expect(reads(n)).toEqual([]);
    w.saved["pr-review.window"] = null;
  },
};
for (const [how, between] of Object.entries(IN_BETWEEN)) test.each(OPEN)(`back to %s, ${how}: it's read once, and kept`, async (_what, id, set, read) => {
  const was = await opened(id, set);
  await pick("changes");
  const n = w.runs.length;
  await between(n);
  if (view.tab === "changes") await pick("prs");
  for (let i = 0; i < 3; i++) await show();
  expect([reads(n), held()]).toEqual([read, was]);
});

test.each(OPEN)("back from %s to another repo, new or known: only that one is read, once", async (_what, id, set) => {
  await opened(id, set);
  const readsOf = async (cwd) => {
    const n = w.runs.length;
    await moveTo(cwd);
    for (let i = 0; i < 3; i++) await show();
    return [reads(n), [...new Set(w.runs.slice(n).filter((r) => r.args[0] === "pr").map((r) => r.cwd))]];
  };
  expect(await readsOf("/r/other")).toEqual([["list", "view"], ["/r/other"]]);
  await press("rail-1");
  await readsOf("/r/shop");
  expect(await readsOf("/r/other")).toEqual([["graphql", "list"], ["/r/other"]]);
});

describe("what's half-written stays where it is", () => {
  const lookups = (n) => w.runs.slice(n).filter((r) => isPr(r.args) && r.args.includes("rev-parse"));
  const written = () => [held(), view.composer.value(), view.confirm, view.cur.parked];
  async function writing() {
    await opened("rail-1", () => { view.cur.sel = { fi: 0, anchor: 1, focus: 2 }; });
    view.composer.set_value("half a comment");
    view.confirm = 3;
    return structuredClone(written());
  }

  test("when Git can't find the repo on coming back: it isn't looked up again, and it's read once", async () => {
    const was = await writing();
    expect(was.slice(1)).toEqual(["half a comment", 3, undefined]);
    await pick("changes");
    const top = w.git["rev-parse"], n = w.runs.length;
    w.git["rev-parse"] = () => failed("timed out");
    await pick("prs");
    for (let i = 0; i < 3; i++) await show();
    expect([written(), lookups(n), reads(n)]).toEqual([was, [], ["graphql", "list"]]);
    await later(10000);
    expect(written()).toEqual(was);
    w.git["rev-parse"] = top;
    await later(10000);
    for (const tab of ["changes", "prs"]) { await pick(tab); expect(written()).toEqual(was); }
  });

  test("with no pane focused: it's read once at once, and not again when one is", async () => {
    const was = await writing();
    await later(5000);
    await pick("changes");
    w.cwd = null;
    let n = w.runs.length;
    await pick("prs");
    for (let i = 0; i < 3; i++) await show();
    expect([written(), reads(n)]).toEqual([was, ["graphql", "list"]]);
    n = w.runs.length;
    await later(5000);
    expect(reads(n)).toEqual(["graphql"]); // the usual 5 s
    n = w.runs.length;
    w.cwd = "/r/shop";
    for (let i = 0; i < 3; i++) await show();
    expect([written(), reads(n)]).toEqual([was, []]);
  });
});

describe("the read's 16 ms wait", () => {
  // Back on Pull requests from Changes, with each 16 ms wait held from then on. → how many commands had been run.
  async function back([, id, set] = OPEN[0]) {
    await opened(id, set);
    await pick("changes");
    w.holds.push(16);
    const n = w.runs.length;
    await pick("prs");
    return n;
  }
  // Ends each wait in turn, and any they start, with time for what it starts to finish.
  const wakeEach = async () => { while (w.sleeps.length) { w.sleeps.shift().wake(); await settle(); await show(); } };

  test.each(OPEN)("%s: nothing is read before it ends, and it's read once after", async (...open) => {
    const n = await back(open), was = held();
    expect(reads(n)).toEqual([]);
    await wakeEach();
    for (let i = 0; i < 3; i++) await show();
    expect([reads(n), held()]).toEqual([open[3], was]);
  });

  // No 5 s timer here, so only this can read it again.
  const OVER = { "the panel is hidden": () => { w.hidden = true; return () => { w.hidden = false; }; },
    "a window is on top": () => { w.saved["pr-review.window"] = "o9"; return () => { w.saved["pr-review.window"] = null; }; } };
  test.each(Object.keys(OVER).flatMap((how) => OPEN.map((open) => [how, ...open])))("%s when it ends (%s): nothing is read until it's back, then once", async (how, ...open) => {
    const n = await back(open), undo = OVER[how]();
    await wake(16);
    expect([reads(n), w.sleeps]).toEqual([[], []]);
    undo();
    await show();
    expect(reads(n)).toEqual([]); // it waits again
    await wakeEach();
    expect(reads(n)).toEqual(open[3]);
  });

  test("hidden and shown again before it ends, so its repo is being found too: it's read once", async () => {
    const n = await back();
    w.hidden = true;
    draw();
    w.hidden = false;
    await show();
    expect(w.sleeps.length).toBe(2);
    await wakeEach();
    expect(reads(n)).toEqual(["graphql", "list"]);
  });

  test("the repo has changed when it ends: neither is read by it, only by the next 5 s poll", async () => {
    await opened("rail-1", () => {});
    for (const cwd of ["/r/other", "/r/shop"]) { await moveTo(cwd); if (view.cur.entry == null) await press("rail-1"); }
    await pick("changes");
    w.holds.push(16);
    const n = w.runs.length;
    await pick("prs");
    w.cwd = "/r/other";
    await show();
    const [wait, lookup] = w.sleeps.splice(0);
    lookup.wake();
    await settle();
    expect(view.cur.name).toBe("other");
    wait.wake();
    await show();
    expect(reads(n)).toEqual([]);
    await later(5000);
    expect([reads(n), [...new Set(w.runs.slice(n).filter((r) => r.args[0] === "pr").map((r) => r.cwd))]]).toEqual([["graphql", "list"], ["/r/other"]]);
  });

  test("left for Changes before it ends: nothing is read there, and coming back reads once", async () => {
    const n = await back();
    await pick("changes");
    await wake(16);
    await later(10000);
    expect(forge(n)).toEqual([]);
    await pick("prs");
    await wakeEach();
    expect(reads(n)).toEqual(["graphql", "list"]);
  });

  test("switching quickly: however often it's drawn back, one wait and one read", async () => {
    await opened("rail-1", () => {});
    const { sleep } = cx, waits = [];
    cx.sleep = (ms) => { if (ms === 16 && view.tab === "prs") waits.push(ms); return sleep(ms); };
    w.holds.push(16);
    const n = w.runs.length;
    for (let i = 0; i < 3; i++) { await pick("changes"); await pick("prs"); }
    expect(waits).toEqual([16]);
    await wakeEach();
    for (let i = 0; i < 3; i++) await show();
    expect([reads(n), waits]).toEqual([["graphql", "list"], [16]]);
  });

  test("it ends after two quick switches, before they're drawn: still one read", async () => {
    const n = await back();
    for (const tab of ["changes", "prs"]) view.pickTab(tab, cx);
    await wake(16);
    await show();
    await wakeEach();
    for (let i = 0; i < 3; i++) await show();
    expect(reads(n)).toEqual(["graphql", "list"]);
  });

  test("if it's rejected, its error isn't hidden, and nothing is read then: the next return reads once, at once", async () => {
    await opened("rail-1", () => {});
    await pick("changes");
    const n = w.runs.length, { pollBack } = view, tasks = [];
    const fails = Object.assign(Object.create(cx), { sleep: () => Promise.reject(new Error("gone")) });
    const catches = Object.assign(Object.create(cx), { spawn: (f) => { tasks.push(f(fails).then(() => "no error", (e) => e.message)); } });
    view.pollBack = (s) => pollBack.call(view, s, catches);
    await pick("prs");
    delete view.pollBack; // the prototype's again
    for (let i = 0; i < 3; i++) await show();
    expect([await Promise.all(tasks), reads(n)]).toEqual([["gone"], []]);
    for (const tab of ["changes", "prs"]) await pick(tab);
    for (let i = 0; i < 3; i++) await show();
    expect(reads(n)).toEqual(["graphql", "list"]);
  });

  test("two quick switches, and another known repo: only that one is read, once", async () => {
    await opened("rail-1", () => {});
    await moveTo("/r/other");
    await press("rail-1");
    await moveTo("/r/shop");
    await pick("changes");
    w.holds.push(16);
    const n = w.runs.length;
    await pick("prs");
    await moveTo("/r/other");
    await wakeEach();
    for (let i = 0; i < 3; i++) await show();
    expect([reads(n), [...new Set(w.runs.slice(n).filter((r) => r.args[0] === "pr").map((r) => r.cwd))]]).toEqual([["graphql", "list"], ["/r/other"]]);
  });
});

// Left while its repo is still being found, and back before that's answered: it isn't looked up again.
test.each([["its own repo, as it was hidden", async () => { w.hidden = true; await later(5000); w.hidden = false; }, ["graphql", "list"]],
  ["a new repo", () => { w.cwd = "/r/other"; }, ["graphql", "list", "list", "view"]]])("left and back while it finds %s: each repo is read once", async (_what, start, read) => {
  await opened("rail-1", () => {});
  const slow = hold(), top = w.git["rev-parse"];
  let asked = 0;
  w.git["rev-parse"] = ({ args, cwd }) => { if (args[0] !== "rev-parse") return top({ cwd }); asked++; return slow; };
  await start();
  await show();
  const n = w.runs.length;
  await pick("changes");
  await pick("prs");
  slow.answer(top({ cwd: w.cwd }));
  for (let i = 0; i < 3; i++) await show();
  expect([asked, reads(n), w.runs.slice(n).filter((r) => r.args.slice(0, 2).join(" ") === "pr list").length]).toEqual([1, read, read.filter((x) => x === "list").length]);
});
