// How many Git commands one copy runs at once while the log shows: its reads, Go to's search and Changes' folder check,
// which the log's tab starts too. Never more than four. Stand-in Git, with answers held so that they overlap.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, hold, begin, end } from "./changes-setup.js";
import { booking } from "../stand-ins.js";
import { goLog, logExec, logRuns, record, ID, press, pick, show, later } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

let now = 0, most = 0;
async function counted(args, options, program) {
  if (program !== "git") return logExec(args, options, program);
  now++; most = Math.max(most, now);
  try {
    if (args.includes("--show-toplevel")) await w.folderHold;
    if (args.includes("get-url")) await w.urlHold; // the forge lookup's
    return await logExec(args, options, program);
  } finally { now--; }
}
const FOUR = ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + ["/r/shop-a", "/r/shop-b", "/r/shop-c"].map((p) => record(p, `HEAD ${ID(1)}`, "detached")).join("");

// The log open on four worktrees, with every status and search held until release().
async function slow() {
  await goLog({ exec: counted });
  w.logGit = { list: FOUR };
  await pick("log");
  const statuses = hold(), resolve = hold(), folder = hold();
  w.logHold = (name) => (name.startsWith("status") ? statuses : name === "resolve" ? resolve : undefined);
  now = 0; most = 0;
  return { folder, release: async () => { statuses.answer(); resolve.answer(); folder.answer(); await show(); } };
}

test("Refresh: the log's four statuses and Changes' folder check, never more than four at once", async () => {
  const s = await slow();
  w.folderHold = s.folder;
  await press("pr-refresh");
  const at = most;
  await s.release();
  expect([at, most, now]).toEqual([4, 4, 0]);
});

test("a forge lookup that starts while the log's four statuses run: its Git command waits for them, never five at once", async () => {
  const late = hold();
  await goLog({ exec: counted, gh: { "pr list --state merged": late } }); // the first lookup waits for gh
  w.logGit = { list: FOUR };
  await pick("log");
  const statuses = hold();
  w.logHold = (name) => (name.startsWith("status") ? statuses : undefined);
  now = 0; most = 0;
  view.refreshLog(cx);
  await show();
  late.answer("[]"); // it was for the Refresh before, so another lookup starts
  await show();
  const at = most;
  statuses.answer();
  await show();
  expect([at, most, now]).toEqual([4, 4, 0]);
});

test("the log's statuses asked while the forge lookup's Git command runs leave it room", async () => {
  const s = await slow(), url = hold();
  w.urlHold = url;
  view.refreshLog(cx); // the lookup starts again, and asks first
  await show();
  const at = most;
  url.answer();
  await s.release();
  expect([at, most, now]).toEqual([4, 4, 0]);
});

test("a lost forge lookup's Git command still counts until it ends: the log's four statuses after it leave it room", async () => {
  await goLog({ exec: counted });
  w.logGit = { list: FOUR };
  await pick("log");
  const url = hold(), statuses = hold();
  w.urlHold = url;
  view.refreshLog(cx);
  await show();
  await later(36000); // the lookup is lost
  w.logHold = (name) => (name.startsWith("status") ? statuses : undefined);
  most = 0;
  view.refreshLog(cx);
  await show();
  const at = most;
  url.answer();
  statuses.answer();
  await show();
  expect([at, most, now]).toEqual([4, 4, 0]);
});

const folderChecks = (n) => w.runs.slice(n).filter(({ args }) => args.includes("--show-toplevel")).length;

test("a folder check asked while the log's four statuses run waits for them, then runs", async () => {
  const s = await slow();
  await press("pr-refresh"); // the folder check that Refresh asks for isn't held, so it ends first
  const n = w.runs.length;
  w.folderHold = s.folder;
  w.cwd = "/r/shop/src";
  await show();
  const waited = [most, folderChecks(n)];
  await s.release();
  expect([waited, most, folderChecks(n), now]).toEqual([[4, 0], 4, 1, 0]);
});

test("the log's commands asked while a folder check runs leave it room", async () => {
  const s = await slow();
  w.folderHold = s.folder;
  w.cwd = "/r/shop/src";
  await show();
  view.refreshLog(cx);
  await show();
  const at = [most, folderChecks(0) > 0];
  await s.release();
  expect([at, most, now]).toEqual([[4, true], 4, 0]);
});

test("ten Go to presses while Git is slow: one search, after the read, and never more than four with it", async () => {
  const s = await slow();
  view.logUi.query.set_value("abcd");
  for (let i = 0; i < 10; i++) await press("log-goto");
  w.folderHold = s.folder;
  await press("pr-refresh");
  const at = most;
  await s.release();
  const searches = logRuns().filter(({ args }) => args.at(-1) === "abcd^{commit}").length;
  expect([at <= 4, most <= 4, searches]).toEqual([true, true, 2]); // the first, then the last

});

test("five pauses in typing, each an ID: at most one search at a time", async () => {
  await goLog({ exec: counted });
  await pick("log");
  const afters = [];
  cx.timer.after = booking(() => afters);
  const resolve = hold();
  w.logHold = (name) => (name === "resolve" ? resolve : undefined);
  now = 0; most = 0;
  for (const text of ["abcd", "abcde", "abcdef", "abcdef0", "abcdef01"]) { view.logUi.query.type(text); afters.splice(0).forEach((t) => t.fn(cx)); await show(); }
  const at = most;
  resolve.answer();
  await show();
  expect([at, view.log.filter.text]).toEqual([1, "abcdef01"]); // the last search found nothing, so it filters by its text
});

test("a pin from another folder: Changes' check asks twice, beside one Go to and a read, never more than four at once", async () => {
  const s = await slow();
  view.pinWorktree({ root: "/r/shop", machine: null }, cx);
  w.cwd = "/r/shop/src";
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  w.folderHold = s.folder;
  await press("pr-refresh");
  const at = most;
  await s.release();
  expect([at <= 4, most <= 4]).toEqual([true, true]);
});
