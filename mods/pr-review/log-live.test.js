// The Git log's reading (log-live.js): when it reads, what it keeps, and what it drops. Through the real init() and
// render(), with stand-in Git for the log's reads (log-live-setup.js) and held answers.
import { test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { w, view, cx, settle, hold, wake, begin, end } from "./changes-setup.js";
import { stand } from "../stand-ins.js";
import { draw, copy, press as tap } from "./tabs-setup.js";
import { ID, commits, record, status, logRan, logRuns, goLog, show, press, pick, later } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const LOOK = ["list", "refs", "shallow", "repo", "place /r/shop", "repo /r/shop", "status /r/shop"];
const READS = new Set(["head", "remote", "remotes", "ids", "log", "rev-list", "symbolic-ref", "resolve", "branches"]); // readLog's alone, and readBranches'
const LOST = "Git didn't answer. Try again.";
const ids = () => view.log?.data?.rows.map(({ oid }) => oid);
const count = (names, name) => names.filter((x) => x === name).length;
async function open(more = {}, git = {}) { await goLog(more); w.logGit = git; await pick("log"); }
// Each git log answers 3 commits of its own: the first from ID(1), the next from ID(11), and so on.
const numbered = () => { let n = 0; return () => commits(3, 1 + 10 * n++); };
// The nth git log is held, and later ones too if `all`.
function holdLog(nth = 1, all = false) {
  const held = [];
  let n = 0;
  w.logHold = (name) => { if (name !== "log" || (++n < nth || (!all && n > nth))) return undefined; const h = hold(); held.push(h); return h; };
  return held;
}
const lastLog = (n = 0) => logRuns(n).filter(({ args }) => args.includes("log")).at(-1)?.args;

test("the first read: look, then readLog with its worktrees, each command READ's at the worktree's top with a 30 s limit; Loading until look's done", async () => {
  await goLog();
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  await pick("log");
  expect([view.log, logRan()]).toEqual([null, ["list"]]);
  list.answer();
  await show();
  const ran = logRan(), first = ran.findIndex((name) => READS.has(name));
  expect([ran.slice(0, first), ran.slice(first).every((name) => READS.has(name) || name === "shallow")]).toEqual([LOOK, true]);
  expect(logRuns().filter(({ cwd, on, timeout }) => cwd !== "/r/shop" || on !== null || timeout !== 30000)).toEqual([]);
  const { data, ...rest } = view.log;
  expect(rest).toEqual({ filter: BLANK, limit: 1000, picked: ID(1), loading: false, error: null, lookError: null });
  expect([data.rows.map(({ oid }) => oid), data.worktrees, data.more, data.plain]).toEqual([[ID(1), ID(2), ID(3)], [{ path: "/r/shop", ref: "refs/heads/main", head: ID(1), files: 0 }], false, null]);
});

test("unchanged, a minute runs a look every 5 s and no git log; when look sees a change, it's read once", async () => {
  await open();
  const n = w.runs.length;
  await later(60000);
  expect([count(logRan(n), "list"), count(logRan(n), "log")]).toEqual([12, 0]);
  w.logGit = { status: status(2) };
  const then = w.runs.length;
  await later(5000);
  expect([count(logRan(then), "log"), view.log.data.rows[0]]).toEqual([1, { uncommitted: true, oid: "wip:/r/shop", parents: [ID(1)], path: "/r/shop", files: 2 }]);
});

const AWAY = {
  "on Pull requests": [() => pick("prs"), () => pick("log")],
  "on Changes": [() => pick("changes"), () => pick("log")],
  hidden: [() => { w.hidden = true; }, () => { w.hidden = false; }],
  "under a window": [() => { w.saved["pr-review.window"] = "o2"; }, () => { w.saved["pr-review.window"] = null; }],
  "out of sight": [() => { w.visible = false; }, () => { w.visible = true; }],
};
test.each(Object.keys(AWAY))("%s, no log command starts, not even one that waited 16 ms; back, one look and no git log", async (why) => {
  const [away, back] = AWAY[why];
  await open();
  w.holds.push(16);
  await later(5000); // a look is due, and its read waits 16 ms first
  await away();
  await wake(16);
  w.holds.length = 0;
  const n = w.runs.length;
  await later(60000);
  expect(logRan(n)).toEqual([]);
  await back();
  await show();
  expect(logRan(n)).toEqual(LOOK);
});

test("shown again, it looks at once unless the last look ended under 5 s ago; a look that took 1 s waits 19 s for the next, unless it's shown again", async () => {
  await open();
  w.hidden = true;
  await later(2000);
  let n = w.runs.length;
  w.hidden = false;
  await show();
  expect(logRan(n)).toEqual([]);
  await later(3000);
  expect(logRan(n)).toEqual(LOOK);
  w.logGit = { list: ({ cwd }) => { setSystemTime(Date.now() + 1000); return record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main"); } };
  await later(5000);
  const then = w.runs.length;
  await later(18000);
  expect(count(logRan(then), "list")).toBe(0);
  await later(1000);
  expect(count(logRan(then), "list")).toBe(1);
  w.hidden = true;
  await later(6000);
  n = w.runs.length;
  w.hidden = false;
  await show();
  expect(count(logRan(n), "list")).toBe(1);
});

test("a lost look counts as 5 s: the next look is 95 s after it", async () => {
  await open();
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  view.refreshLog(cx);
  await show();
  await later(36000);
  expect(view.log.lookError).toBe(LOST);
  w.logHold = undefined;
  list.answer();
  const n = w.runs.length;
  await later(94000);
  expect(count(logRan(n), "list")).toBe(0);
  await later(1000);
  expect(count(logRan(n), "list")).toBe(1);
}, 30000);

test("after a lost look, the log shown again 5 s later looks at once", async () => {
  await open();
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  view.refreshLog(cx);
  await show();
  await later(36000);
  w.logHold = undefined;
  list.answer();
  w.hidden = true;
  await later(5000);
  const n = w.runs.length;
  w.hidden = false;
  await show();
  expect(count(logRan(n), "list")).toBe(1);
});

test("a read that a check stopped keeps nothing, even when the log shows again before its last pause; a fresh read follows", async () => {
  await open({}, { remote: "origin\n", remotes: `${ID(9)} refs/remotes/origin/main\n`, "rev-list": `${ID(1)}\n` });
  expect([...view.log.data.unpushed]).toEqual([ID(1)]);
  const slow = hold();
  w.logHold = (name) => (name === "rev-list" ? slow : undefined);
  const n = w.runs.length;
  await press("pr-refresh");
  w.holds.push(0); // pauses wait
  w.hidden = true;
  slow.answer();
  await settle(); // the unpushed read's next command is refused, so it's unknown
  w.hidden = false;
  w.holds.length = 0;
  await wake(0);
  await show();
  expect([[...view.log.data.unpushed], count(logRan(n), "log"), view.log.error]).toEqual([[ID(1)], 2, null]);
});

test("a first read dropped after its last pause, before its rows show, shows none of them while the newer read runs", async () => {
  await goLog();
  w.holds.push(0); // pauses wait, to be woken one by one
  await tap("git-tab-log"); // without log-live-setup's wait for the reads
  let dropped = false;
  for (let i = 0; i < 40 && !dropped; i++) {
    await settle();
    const due = w.sleeps.filter(({ ms }) => ms === 0), last = logRan().includes("symbolic-ref"); // readLog's last pause comes after it
    w.sleeps = w.sleeps.filter(({ ms }) => ms !== 0);
    for (const { wake: go } of due) {
      go();
      // Its pause checks first, then this runs, then readLog ends: so the read is still wanted at its last check.
      if (last) queueMicrotask(() => { w.logHold = (name) => (name === "log" ? new Promise(() => {}) : undefined); view.setLog({ filter: { ...BLANK, text: "x" } }, cx); });
      dropped ||= last;
    }
  }
  w.holds.length = 0;
  await wake(0);
  await show();
  expect([dropped, view.log.data, view.log.loading, view.log.filter.text]).toEqual([true, null, true, "x"]);
});

const CHANGES = {
  "a new filter": [() => view.setLog({ filter: { ...BLANK, author: "bo" } }, cx), (args) => args.includes("--author=bo")],
  "a new limit": [() => view.setLog({ limit: 2000 }, cx), (args) => args.includes("--max-count=2001")],
  Refresh: [() => press("pr-refresh"), () => true],
};
test.each(Object.keys(CHANGES))("%s during a git log: nothing starts until it ends, its answer is dropped, and the newest is read next", async (what) => {
  const [change, isNew] = CHANGES[what];
  await open({}, { log: numbered() });
  const held = holdLog(1, true);
  view.setLog({ filter: { ...BLANK, text: "x" } }, cx);
  await show();
  const n = w.runs.length;
  await change();
  await later(10000);
  expect(logRan(n)).toEqual([]); // look and the log never overlap
  held[0].answer();
  await show();
  expect(ids()).toEqual([ID(1), ID(2), ID(3)]); // not the dropped answer's
  expect([held.length, isNew(lastLog(n)), lastLog(n).includes("--grep=x")]).toEqual([2, true, what !== "a new filter"]);
  held[1].answer();
  await show();
  expect([ids(), view.log.loading]).toEqual([[ID(21), ID(22), ID(23)], false]);
});

test.each(Object.keys(CHANGES))("%s during look: no git log starts until it's done, then one reads the newest", async (what) => {
  const [change, isNew] = CHANGES[what];
  await open();
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  const n = w.runs.length;
  await later(5000);
  await change();
  await later(3000);
  expect(logRan(n)).toEqual(["list"]);
  w.logHold = undefined;
  list.answer();
  await show();
  expect([count(logRan(n), "log"), isNew(lastLog(n))]).toEqual([1, true]);
});

test("the pane moves to another repo during a read: no command starts in the old one, its answer is dropped, and the new one is read", async () => {
  await open({}, { log: numbered() });
  let held = holdLog(1);
  await press("pr-refresh");
  w.cwd = "/r/other";
  await show();
  const n = w.runs.length;
  held[0].answer();
  await show();
  expect([view.changesPane.cur.id.repo, logRuns(n).filter(({ cwd }) => cwd !== "/r/other"), ids()]).toEqual(["/r/other", [], [ID(21), ID(22), ID(23)]]);
  held = holdLog(1);
  w.cwd = "/r/shop";
  await show();
  expect([ids(), view.log.loading]).toEqual([[ID(1), ID(2), ID(3)], true]); // its own rows, not the dropped answer's, while it's read again
  held[0].answer();
  await show();
  expect([ids(), view.log.loading]).toEqual([[ID(31), ID(32), ID(33)], false]);
});

test("a git log that never ends: after 35 s with no progress, loading ends with an error, the rows stay, the late answer is ignored, and it isn't read again until Try again", async () => {
  await open({}, { log: numbered() });
  const held = holdLog(1);
  await press("pr-refresh");
  await later(34000);
  expect([view.log.loading, view.log.error]).toEqual([true, null]);
  await later(2000);
  expect([view.log.loading, view.log.error, ids()]).toEqual([false, LOST, [ID(1), ID(2), ID(3)]]);
  held[0].answer();
  await later(60000);
  const n = w.runs.length;
  await later(60000);
  expect([view.log.error, ids(), count(logRan(n), "log")]).toEqual([LOST, [ID(1), ID(2), ID(3)], 0]);
  view.refreshLog(cx); // Try again
  await show();
  expect([view.log.error, ids()]).toEqual([null, [ID(21), ID(22), ID(23)]]);
});

test("pauses count as progress: a read whose steps are each 30 s apart isn't lost", async () => {
  await open({}, { log: numbered() });
  w.holds.push(0);
  await press("pr-refresh"); // look's own pause waits
  for (let i = 0; i < 4; i++) { await later(30000); await wake(0); }
  expect([view.log.error, ids()]).toEqual([null, [ID(11), ID(12), ID(13)]]);
});

test("a look that never ends: after 35 s the log is read without worktrees, and says it couldn't check them", async () => {
  await goLog();
  w.logHold = (name) => (name === "list" ? hold() : undefined);
  await pick("log");
  await later(36000);
  expect([view.log.lookError, view.log.data.worktrees, ids()]).toEqual([LOST, null, [ID(1), ID(2), ID(3)]]);
});

test("a git log that fails, even with null, shows why, keeps the rows, isn't repeated by itself, and is read again with Try again", async () => {
  await open({}, { log: numbered() });
  w.logGit.log = () => { throw null; };
  await press("pr-refresh");
  expect([view.log.error, ids(), view.log.loading]).toEqual(["No reason was given.", [ID(1), ID(2), ID(3)], false]);
  const n = w.runs.length;
  await later(60000);
  expect(count(logRan(n), "log")).toBe(0);
  w.logGit.log = numbered();
  view.refreshLog(cx);
  await show();
  expect([view.log.error, ids()]).toEqual([null, [ID(1), ID(2), ID(3)]]);
});

test("a failed look doesn't block the log: it's read with no worktrees, says why, and look is tried again at the next check", async () => {
  await open({}, { list: { code: 128, stdout: "", stderr: "fatal: a broken worktree\n" } });
  expect([view.log.lookError, view.log.data.worktrees, ids()]).toEqual(["fatal: a broken worktree", null, [ID(1), ID(2), ID(3)]]);
  const n = w.runs.length;
  await later(5000);
  expect([count(logRan(n), "list"), count(logRan(n), "log")]).toEqual([1, 0]);
  delete w.logGit.list;
  await later(5000);
  expect([view.log.lookError, view.log.data.worktrees.length, count(logRan(n), "log")]).toEqual([null, 1, 1]);
});

test("after a good read, a failed look keeps the rows and their worktrees, and reads nothing", async () => {
  await open();
  const was = view.log.data;
  w.logGit = { list: { code: 128, stdout: "", stderr: "fatal: x\n" } };
  const n = w.runs.length;
  await later(10000);
  expect([view.log.lookError, view.log.data === was, count(logRan(n), "log")]).toEqual(["fatal: x", true, 0]);
});

const FAIL = { code: 128, stdout: "", stderr: "fatal: x\n" };
const files = () => view.log?.data?.worktrees?.map((tree) => tree.files) ?? null;

test("after a quiet minute, a failed look still reads nothing at once: the log is read 30 s after looks start failing", async () => {
  await open({}, { log: numbered() });
  await later(60000);
  w.logGit.list = FAIL;
  const n = w.runs.length;
  await later(5000);
  expect([view.log.lookError, count(logRan(n), "log")]).toEqual(["fatal: x", 0]);
  await later(29000);
  expect(count(logRan(n), "log")).toBe(0);
  await later(1000);
  expect([count(logRan(n), "log"), ids(), view.log.data.worktrees]).toEqual([1, [ID(11), ID(12), ID(13)], null]);
}, 30000);

test("looks that keep failing: the log is read with no worktrees every 30 s, so new commits show, and never during a look", async () => {
  await open({}, { log: numbered() });
  w.logGit.list = FAIL;
  await press("pr-refresh"); // Refresh reads at once
  expect([view.log.lookError, ids()]).toEqual(["fatal: x", [ID(11), ID(12), ID(13)]]);
  let n = w.runs.length;
  await later(29000);
  expect([count(logRan(n), "log"), count(logRan(n), "list")]).toEqual([0, 5]);
  await later(1000);
  expect([count(logRan(n), "log"), ids(), view.log.data.worktrees, view.log.lookError]).toEqual([1, [ID(21), ID(22), ID(23)], null, "fatal: x"]);
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  n = w.runs.length;
  await later(31000); // the next read is due, but a look started at 35 s is still running
  expect(logRan(n)).toEqual(["list"]);
  w.logHold = undefined;
  list.answer();
  await show();
  expect([count(logRan(n), "log"), ids()]).toEqual([1, [ID(31), ID(32), ID(33)]]);
});

test("a look that recovers reads again, even with the last good print: after Refresh while it failed", async () => {
  await open();
  w.logGit = { list: FAIL };
  await press("pr-refresh");
  expect([view.log.lookError, files()]).toEqual(["fatal: x", null]);
  w.logGit = {};
  const n = w.runs.length;
  await later(5000);
  expect([view.log.lookError, files(), count(logRan(n), "log")]).toEqual([null, [0], 1]);
  await later(60000);
  expect(files()).toEqual([0]);
});

test("a look that recovers reads again, even with the last good print: after one failed look", async () => {
  await open();
  w.logGit = { list: FAIL };
  const n = w.runs.length;
  await later(5000);
  expect([view.log.lookError, count(logRan(n), "log")]).toEqual(["fatal: x", 0]);
  w.logGit = {};
  await later(5000);
  expect([view.log.lookError, files(), count(logRan(n), "log")]).toEqual([null, [0], 1]);
});

test("two worktrees of one repo read with its newest look: A, B with 3 changed files, then A within 5 s keeps B's [0, 3]", async () => {
  const both = record("/r/shop", `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/shop-2", `HEAD ${ID(1)}`, "branch refs/heads/two");
  await open({}, { list: both });
  expect(files()).toEqual([0, 0]);
  w.logGit = { list: both, status: ({ path }) => (path === "/r/shop-2" ? status(3) : status()) };
  w.cwd = "/r/shop-2";
  await show();
  expect(files()).toEqual([0, 3]);
  const n = w.runs.length;
  w.cwd = "/r/shop";
  await show();
  expect([files(), count(logRan(n), "log")]).toEqual([[0, 3], 0]);
  await later(5000);
  expect(files()).toEqual([0, 3]);
});

test.each(["a pane move", "openLog for another repo"])("%s during a look: none of its commands start in the old repo, and the new one is looked at and read", async (what) => {
  await open();
  const list = hold();
  w.logHold = (name) => (name === "list" ? list : undefined);
  view.refreshLog(cx);
  await show();
  const n = w.runs.length;
  if (what === "a pane move") w.cwd = "/r/other";
  else view.openLog({ id: { repo: "/r/other", machine: null } }, { ref: null, oid: null }, cx);
  await show();
  w.logHold = undefined;
  list.answer();
  await show();
  expect([view.changesPane.cur.id.repo, logRuns(n).filter(({ cwd }) => cwd !== "/r/other"), count(logRan(n), "log"), view.log.data.worktrees[0].path])
    .toEqual(["/r/other", [], 1, "/r/other"]);
});

test("the same path on two machines keeps two states", async () => {
  await open({}, { log: () => commits(3, 1) });
  view.openLog({ id: { repo: "/r/shop", machine: "box" } }, { ref: null, oid: null }, cx);
  await show();
  view.setLog({ filter: { ...BLANK, author: "bo" } }, cx);
  await show();
  view.openLog({ id: { repo: "/r/shop", machine: null } }, { ref: null, oid: null }, cx);
  await show();
  expect([view.changesPane.cur.id, view.log.filter.author]).toEqual([{ repo: "/r/shop", machine: null }, null]);
  view.pinWorktree({ root: "/r/shop", machine: "box" }, cx);
  await show();
  expect([view.changesPane.cur.id, view.log?.filter.author, logRuns().some(({ on }) => on === "box")]).toEqual([{ repo: "/r/shop", machine: "box" }, "bo", true]);
});

test("a 16 ms wait that never ends leaves one read task, however long; once it ends, the log is read", async () => {
  await open({}, { log: numbered() });
  const pass = view.logPass;
  let alive = 0;
  view.logPass = function (...given) { alive++; return pass.apply(this, given).finally(() => { alive--; }); };
  w.holds.push(16);
  view.refreshLog(cx);
  await show();
  await later(120000);
  expect(alive).toBe(1);
  w.holds.length = 0;
  await wake(16);
  await show();
  expect([alive, view.log.error, ids()]).toEqual([0, null, [ID(11), ID(12), ID(13)]]);
}, 30000);

test.each([[1, 1001], [999, 1001], [0.5, 1001], [null, 1001], [2000, 2001], [10000, 10001], [20000, 10001]])("a limit of %p asks git log for %i", async (limit, max) => {
  await open();
  view.setLog({ limit }, cx);
  await show();
  expect(lastLog()).toContain(`--max-count=${max}`);
});

test("at most one read task waits, and four commands run at once, however many worktrees, commits, draws and ticks", async () => {
  const paths = ["/r/shop", ...Array.from({ length: 60 }, (_, i) => `/r/shop-w${i}`)];
  await open({}, { list: paths.map((path) => record(path, `HEAD ${ID(1)}`, "branch refs/heads/main")).join(""), status: status(1), log: commits(1001) });
  expect([view.log.data.rows.length, view.log.data.worktrees.length, w.most]).toEqual([1061, 61, 4]);
  const base = cx.spawn;
  let alive = 0;
  cx.spawn = (task) => base((cx) => { alive++; const run = Promise.resolve(task(cx)).finally(() => { alive--; }); return run; });
  const held = holdLog(1);
  await press("pr-refresh");
  for (let i = 0; i < 30; i++) draw();
  await later(10000);
  expect([alive, held.length, w.inFlight]).toEqual([1, 1, 1]);
  held[0].answer();
  await show();
  expect([alive, w.most]).toEqual([0, 4]);
  cx.spawn = base;
});

test("two copies read at the same time, each with its own filter, rows and reads", async () => {
  await open({}, { log: ({ args }) => commits(args.includes("--author=bo") ? 1 : 3) });
  const other = await copy({ panel: true });
  expect(other.tab).toBe("log");
  other.setLog({ filter: { ...BLANK, author: "bo" } }, cx);
  await show(other);
  await show();
  expect([view.log.filter.author, view.log.data.rows.length, other.log.filter.author, other.log.data.rows.length]).toEqual([null, 3, "bo", 1]);
});

// Every gap between Herdr calls (a command or sleep ending, then the next starting, or a redraw asked for) is part of one
// turn of JavaScript, so the longest is at least as long as the slowest turn.
test("the slowest turn, with 61 worktrees and up to 10,000 commits", async () => {
  const paths = ["/r/shop", ...Array.from({ length: 60 }, (_, i) => `/r/shop-w${i}`)];
  await open({}, { list: paths.map((path) => record(path, `HEAD ${ID(1)}`, "branch refs/heads/main")).join(""), status: status(500),
    log: ({ args }) => commits(Number(args.find((arg) => arg.startsWith("--max-count=")).slice(12))) });
  const exec = stand.herdr.exec, sleep = cx.sleep, notify = cx.notify;
  let last = performance.now(), slowest = 0;
  const gap = () => { const now = performance.now(); slowest = Math.max(slowest, now - last); last = now; };
  const ended = () => { last = performance.now(); };
  stand.herdr.exec = (...a) => { gap(); return exec(...a).finally(ended); };
  cx.sleep = (ms) => { gap(); return sleep(ms).finally(ended); };
  cx.notify = () => { gap(); notify(); };
  const times = [];
  for (const limit of [1000, 4900, 10000]) {
    slowest = 0;
    last = performance.now();
    view.setLog({ limit }, cx);
    view.refreshLog(cx); // look, too
    await show();
    times.push([limit, view.log.data.rows.length, Math.round(slowest)]);
  }
  Object.assign(cx, { sleep, notify });
  stand.herdr.exec = exec;
  console.log(`slowest turn (limit, rows, ms): ${JSON.stringify(times)}`);
  expect(times.map(([, rows]) => rows)).toEqual([1061, 4961, 10061]);
  expect(times.filter(([, , ms]) => ms > 250)).toEqual([]);
});
