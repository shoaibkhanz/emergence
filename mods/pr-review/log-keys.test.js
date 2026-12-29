// The Git log's keys, clicks, filters and search, and what's half-written in Pull requests staying as it is. Through
// the real init() and render(), with stand-in Git (log-live-setup.js).
import { test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { w, view, cx, failed, hold, begin, end } from "./changes-setup.js";
import { booking } from "../stand-ins.js";
import { byId, calls, inside, val, words } from "../sidebar-setup.js";
import { did, draw, key } from "./tabs-setup.js";
import { KEYS, ID, commits, record, status, writing, isBack, goLog, logRan, logRuns, show, press, pick, later } from "./log-live-setup.js";
import { sinceOf } from "./log-lib.js";

beforeEach(begin);
afterEach(end);

const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const ok = (stdout) => ({ code: 0, stdout, stderr: "" }), no = { code: 1, stdout: "", stderr: "" };
let afters;
async function open(git = {}, more = {}) {
  await goLog(more);
  afters = [];
  cx.timer.after = booking(() => afters);
  w.logGit = git;
  await pick("log");
}
const fire = async () => { afters.splice(0).forEach((t) => t.fn(cx)); await show(); };
const picked = () => view.log.picked;
const click = async (oid) => { val(byId(draw(), "log-rows"), "on_item_click")(oid, cx); await show(); };
const menu = () => words(byId(draw(), "log-menu")).filter((x) => x !== "");
const item = (text) => { const el = draw(); return [...Array(50).keys()].map((i) => byId(el, `log-menu-${i}`)).find((x) => x && words(x).includes(text)); };
const choose = async (text) => { val(item(text), "on_click")({}, cx); await show(); };
const lastLog = (n = 0) => logRuns(n).filter(({ args }) => args.includes("log")).at(-1)?.args;
const WIP = "wip:/r/shop";

test("↑ ↓ move between rows, ← to the first parent, → to the newest listed child; nothing at either end; an arrow never opens Changes", async () => {
  await open({ status: status(2) });
  const pin = view.changesPane.pin, steps = [];
  for (const k of ["up", "up", "down", "down", "left", "left", "right", "right", "right", "down", "left"]) steps.push([k, key(k), picked()]);
  expect(steps).toEqual([["up", true, WIP], ["up", false, WIP], ["down", true, ID(1)], ["down", true, ID(2)], ["left", true, ID(3)], ["left", false, ID(3)],
    ["right", true, ID(2)], ["right", true, ID(1)], ["right", true, WIP], ["down", true, ID(1)], ["left", true, ID(2)]]);
  expect([view.tab, view.changesPane.pin]).toEqual(["log", pin]);
  expect([key("enter"), view.logInFiles()]).toEqual([true, true]); // on a commit: into its files
  key("escape"); key("up"); key("up"); key("up");
  expect([picked(), view.tab]).toEqual([WIP, "log"]);
  expect([key("enter"), view.tab, view.changesPane.pin?.root]).toEqual([true, "changes", "/r/shop"]);
});

// A second worktree, /r/cw, whose .git is there but whose files are elsewhere (core.worktree): its row is `elsewhere`.
const ELSEWHERE = { status: status(2), place: ({ path }) => (path === "/r/cw" ? "false\n.git\n\n" : "true\n.git\n\n"),
  list: ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/cw", `HEAD ${ID(1)}`, "detached") };

test("an uncommitted row whose files are elsewhere: Enter isn't used and opens nothing, and only the other row has a pointer", async () => {
  await open(ELSEWHERE);
  const { rows } = view.log.data, at = (oid) => rows.findIndex((r) => r.oid === oid), drawn = inside(byId(draw(), "log-rows"));
  const pointers = [WIP, "wip:/r/cw"].map((oid) => calls(drawn[at(oid)], "cursor_pointer").length);
  expect([rows[at("wip:/r/cw")].elsewhere, pointers]).toEqual([true, [1, 0]]);
  view.setLog({ picked: "wip:/r/cw" }, cx);
  await show();
  const pin = view.changesPane.pin;
  expect([key("enter"), view.tab, view.changesPane.pin === pin]).toEqual([false, "log", true]);
});

test("a click picks a commit; a click on an uncommitted row opens Changes on its worktree", async () => {
  await open({ status: status(2) });
  await click(ID(3));
  expect([picked(), view.tab]).toEqual([ID(3), "log"]);
  await click(WIP);
  expect([view.tab, view.changesPane.pin?.root]).toEqual(["changes", "/r/shop"]);
});

test("a click on an uncommitted row in a log on another machine opens Changes on that machine", async () => {
  await open({ status: status(2) }, { space: "far" });
  expect([view.changesPane.cur.id.machine, logRuns().length > 0, logRuns().every(({ on }) => on === "box")]).toEqual(["box", true, true]);
  await click(WIP);
  expect([view.tab, view.changesPane.pin?.root, view.changesPane.pin?.machine]).toEqual(["changes", "/r/shop", "box"]);
});

test("Esc closes a menu, then leaves the search, then steps out; while either is open, its box keeps the other keys", async () => {
  await open();
  await press("log-filter-branch");
  expect([key("down"), picked(), key("/"), view.logUi.searching]).toEqual([false, ID(1), false, false]);
  expect([key("escape"), view.logUi.menu, did.sent]).toEqual([true, null, []]);
  expect([key("/"), view.logUi.searching, view.logUi.query.log.at(-1)]).toEqual([true, true, ["focus"]]);
  expect([key("down"), key("left"), key("enter"), picked()]).toEqual([false, false, false, ID(1)]);
  expect([key("escape"), view.logUi.searching, did.sent]).toEqual([true, false, []]);
  expect([key("escape"), did.sent]).toEqual([false, [["tabs-plus.back"]]]);
  await press("log-filter-author");
  await pick("prs");
  await pick("log");
  expect([view.logUi.menu, view.logUi.searching]).toEqual([null, false]); // a switch ends both
});

test.each(["reply-t1", "edit-1"])("with %s's box open in Pull requests, every log key, in a menu, in the search and not, a click and a release keep it all", async (button) => {
  const [kept, was] = await writing(button);
  w.logGit = { status: status(2) };
  await pick("log");
  for (const open of [null, "log-filter-author", "log-search"]) {
    if (open === "log-search") key("/");
    else if (open) await press(open);
    for (const [k, more] of KEYS) key(k, more);
    expect(kept()).toEqual(was);
  }
  await press("log-filter-path");
  await show();
  await click(ID(2));
  calls(byId(draw(), "pr-review"), "on_mouse_up").at(-1)[2]({}, cx); // a release, which after a drag on Pull requests focuses the comment box
  expect([kept(), view.composer.log.filter(([what]) => what === "focus")]).toEqual([was, []]);
  await click(WIP);
  expect([view.tab, kept()]).toEqual(["changes", was]);
  await isBack(kept, was, button);
});

const TREES = ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/shop-2", `HEAD ${ID(2)}`, "detached") + record("/r/odd", `HEAD ${ID(3)}`, "detached");
const STATUS = ({ path }) => (path === "/r/odd" ? failed("no") : path === "/r/shop-2" ? ok(`# branch.oid ${ID(2)}\0# branch.head (detached)\0? a\0`) : status());
const BRANCHES = [["refs/heads/main", "commit", ID(1)], ["refs/heads/feat", "commit", ID(2)], ["refs/remotes/origin/main", "commit", ID(1)], ["refs/tags/v1", "tag", ID(9), "commit", ID(3)]]
  .map(([ref, type, oid, inner = "", innerOid = ""]) => `${ref}\0${type}\0${oid}\0${inner}\0${innerOid}\n`).join("");
test("the Branch menu: its groups, a detached worktree's whole commit ID, refs kept by their full names, and typing narrows it", async () => {
  await open({ list: TREES, status: STATUS, branches: BRANCHES });
  await press("log-filter-branch");
  expect(menu()).toEqual(["Worktrees", "shop", "main · No changes", "shop-2", "detached · 1 file", "Branches", "main", "feat",
    "Pull requests", "#7 Fix the tax", "No branch here is at its head commit", "#8 Add a search", "No branch here is at its head commit", "Remotes", "origin/main", "Tags", "v1"]);
  await choose("shop-2");
  expect([view.log.filter.refs, view.logUi.menu, lastLog().slice(-3)]).toEqual([[ID(2)], null, ["--end-of-options", ID(2), "--"]]);
  await press("log-filter-branch");
  view.logUi.menuQ.type("fe");
  expect(menu()).toEqual(["Branches", "feat"]);
  view.logUi.menuQ.submit();
  await show();
  expect(view.log.filter.refs).toEqual([ID(2), "refs/heads/feat"]);
  expect(words(byId(draw(), "log-filter-branch"))).toEqual(["Branch: 2 branches"]);
});

test("with more refs than a menu lists, it lists the first 200 that match, in order, and reads no more names than it needs", async () => {
  const refs = [...Array.from({ length: 600 }, (_, i) => `refs/heads/b${i}`), "refs/remotes/origin/b1"];
  await open({ branches: refs.map((ref) => `${ref}\0commit\0${ID(1)}\0\0\n`).join("") });
  let reads = 0;
  for (const b of view.log.data.branches) {
    const { name } = b;
    Object.defineProperty(b, "name", { get: () => { reads++; return name; } });
  }
  await press("log-filter-branch");
  reads = 0;
  const all = menu(), drawn = reads;
  view.logUi.menuQ.type("b");
  const typed = menu();
  expect([all.length, all.slice(0, 5), all.slice(-1), drawn < refs.length]).toEqual([4 + 199, ["Worktrees", "shop", "main · No changes", "Branches", "b0"], ["b198"], true]);
  expect([typed.length, typed.slice(0, 2), typed.slice(-1)]).toEqual([1 + 200, ["Branches", "b0"], ["b199"]]); // not the worktree, nor origin/b1
});

test("a ref that's gone is an error, and stays in the filter: the log never shows more than was asked for", async () => {
  await open();
  view.setLog({ filter: { ...BLANK, refs: ["refs/heads/gone"] } }, cx);
  w.logGit = { ids: "" };
  await show();
  expect([view.log.filter.refs, words(byId(draw(), "log-error"))[0], view.log.data.rows.length]).toEqual([["refs/heads/gone"], "refs/heads/gone isn't in this repo any more", 3]);
  expect(logRuns().filter(({ args }) => args.includes("log") && !args.includes("refs/heads/gone")).length).toBe(1); // only the first read's
  await press("log-filter-branch");
  await choose("main");
  expect(view.log.filter.refs).toEqual(["refs/heads/gone", "refs/heads/main"]);
});

test("the Author menu: the listed authors and With an agent, how it matches, and a typed name", async () => {
  await open();
  await press("log-filter-author");
  expect(menu()).toEqual(["Matches part of a name or email, ignoring case.", "With an agent", "ann"]);
  await choose("ann");
  expect([view.log.filter.author, lastLog().includes("--author=ann")]).toEqual(["ann", true]);
  await press("log-filter-author");
  await choose("With an agent");
  expect(view.log.filter).toEqual({ ...BLANK, author: "ann", agent: true });
  view.log.data.stopped = true;
  await press("log-filter-author");
  expect(menu()).toContain("It searched the newest 10,000 commits, and there are more.");
  view.logUi.menuQ.type("Bo@X");
  view.logUi.menuQ.submit();
  await show();
  expect(view.log.filter.author).toBe("Bo@X");
});

const sinceArg = () => lastLog().find((arg) => arg.startsWith("--since-as-filter="))?.slice(18);
test("the Date menu gives only fixed times, as ISO with the time zone: local midnight for Today, then 7, 30 and 365 days before now", async () => {
  await open();
  await press("log-filter-date");
  expect(menu()).toEqual(["Any time", "Today", "Last 7 days", "Last 30 days", "Last year"]);
  const now = Date.now();
  for (const [text, days] of [["Last 7 days", 7], ["Last 30 days", 30], ["Last year", 365]]) {
    await choose(text);
    const since = sinceArg();
    expect([view.log.filter.since, Date.parse(since), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(since)]).toEqual([text, now - days * 86400000, true]);
    await press("log-filter-date");
  }
  await choose("Today");
  expect([view.log.filter.since, new Date(Date.parse(sinceArg())).getHours(), sinceArg()]).toEqual(["Today", 0, sinceOf(0, now)]);
});

test("the Date filter's time is worked out at each read: past midnight, the next read asks for the new day, and no read runs for it", async () => {
  const midnight = new Date(2026, 11, 2).getTime(); // this computer's
  setSystemTime(midnight - 60000);
  await open();
  await press("log-filter-date");
  await choose("Today");
  const before = sinceArg(), reads = logRan().filter((name) => name === "log").length;
  await later(120000);
  const after = logRan().filter((name) => name === "log").length;
  await press("pr-refresh");
  expect([before, after, sinceArg()]).toEqual([sinceOf(0, midnight - 60000), reads, sinceOf(0, midnight + 60000)]);
  expect(sinceArg()).not.toBe(before);
});

test("a Date choice that isn't one of the menu's is an error, before Git runs", async () => {
  await open();
  const n = w.runs.length;
  view.setLog({ filter: { ...BLANK, since: "1 day ago" } }, cx);
  await show();
  expect([words(byId(draw(), "log-error"))[0], logRan(n).includes("log")]).toEqual(["\"1 day ago\" isn't a date the Date menu gives", false]);
});

test("Path is literal, from the worktree's top; Any path clears it; only Branch keeps lines", async () => {
  await open();
  await press("log-filter-path");
  view.logUi.menuQ.type("src/*.js");
  view.logUi.menuQ.submit();
  await show();
  expect([view.log.filter.path, lastLog().slice(-2), lastLog().includes("--literal-pathspecs")]).toEqual(["src/*.js", ["--", "src/*.js"], true]);
  await press("log-filter-path");
  await choose("Any path");
  expect(view.log.filter.path).toBe(null);
});

test("typed text filters once typing pauses, and only the last; Clear filters empties the box", async () => {
  await open();
  view.logUi.query.type("fi");
  view.logUi.query.type("fix it");
  expect(afters.length).toBe(2);
  await fire();
  expect([view.log.filter.text, lastLog().includes("--grep=fix it"), logRan().filter((x) => x === "log").length]).toEqual(["fix it", true, 2]);
  await press("log-clear");
  expect([view.log.filter, view.logUi.query.value()]).toEqual([BLANK, ""]);
});

test.each([
  ["a listed commit's ID is picked, and isn't a text filter", ID(2).slice(0, 7), ok(`${ID(2)}\n`), ID(2), "", null],
  ["one that isn't listed says so, and isn't picked", "abcd", ok(`abcd${"0".repeat(36)}\n`), ID(1), "", "That commit isn't in this list."],
  ["text that isn't a commit stays text", "cafe", no, ID(1), "cafe", null],
])("Go to: %s", async (_what, text, answer, pick, filtered, note) => {
  await open({ resolve: ({ args }) => (args.at(-1) === `${text}^{commit}` ? answer : no) });
  view.logUi.query.set_value(text);
  await press("log-goto");
  await show();
  const run = logRuns().find(({ args }) => args.at(-1) === `${text}^{commit}`);
  expect([picked(), view.log.filter.text, words(byId(draw(), "log-missing"))[0] ?? null, run.cwd, run.timeout]).toEqual([pick, filtered, note, "/r/shop", 30000]);
});

test("Go to: a rejection is an error; an older search's answer is dropped; on another tab no search starts", async () => {
  const slow = hold();
  await open({ resolve: ({ args }) => (args.at(-1) === "abcd^{commit}" ? slow : args.at(-1) === "bad1^{commit}" ? Promise.reject(new Error("no git")) : no) });
  view.logUi.query.set_value("bad1");
  await press("log-goto");
  expect(words(byId(draw(), "log-search-error"))).toEqual(["no git"]);
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  view.logUi.query.type("beef");
  await fire();
  slow.answer(ok(`${ID(2)}\n`));
  await show();
  expect([picked(), view.log.filter.text, byId(draw(), "log-search-error")]).toEqual([ID(1), "beef", undefined]);
  view.logUi.query.type("dead");
  await pick("prs");
  const n = w.runs.length;
  await fire();
  expect(logRan(n)).toEqual([]);
});

test("Load 1,000 more reads 1,000 more", async () => {
  await open({ log: ({ args }) => commits(Math.min(1001, Number(args.find((a) => a.startsWith("--max-count=")).slice(12)))) });
  await press("log-load-more");
  expect([view.log.limit, lastLog().includes("--max-count=2001")]).toEqual([2000, true]);
});

test("the branches are read in the same run, after the log; one that fails leaves the rows; one that's dropped keeps nothing", async () => {
  await open({ branches: BRANCHES });
  const ran = logRan();
  expect([ran.at(-1), ran.indexOf("branches") > ran.lastIndexOf("log"), view.log.data.branches.map(({ ref }) => ref)])
    .toEqual(["branches", true, ["refs/heads/main", "refs/heads/feat", "refs/remotes/origin/main", "refs/tags/v1"]]);
  w.logGit = { branches: failed("fatal: no refs") };
  await press("pr-refresh");
  expect([view.log.error, view.log.data.rows.length, view.log.data.branches, view.log.data.branchError]).toEqual([null, 3, null, "fatal: no refs"]);
  await press("log-filter-branch");
  expect(menu()).toContain("fatal: no refs");
  const slow = hold(), next = hold(), one = (oid) => `${[oid, "", "bo", "2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z", "", "", "new"].join("\0")}\0`;
  w.logGit = { branches: BRANCHES, log: ({ args }) => one(args.includes("--author=bo") ? ID(6) : ID(5)) };
  w.logHold = (name) => (name === "branches" ? slow : undefined);
  await press("pr-refresh");
  view.setLog({ filter: { ...BLANK, author: "bo" } }, cx);
  w.logHold = (name) => (name === "log" ? next : undefined);
  slow.answer();
  await show();
  expect([view.log.data.rows.map(({ oid }) => oid), view.log.data.branchError]).toEqual([[ID(1), ID(2), ID(3)], "fatal: no refs"]); // nothing of the dropped read
  next.answer();
  await show();
  expect([view.log.data.rows.map(({ oid }) => oid), view.log.data.branches.length]).toEqual([[ID(6)], 4]);
});

test("the first read shows its rows before it reads the branches, still loading; the Branch menu waits, and a pick in between stays", async () => {
  const slow = hold();
  await goLog();
  w.logGit = { branches: BRANCHES };
  w.logHold = (name) => (name === "branches" ? slow : undefined);
  await pick("log");
  expect([view.log.data?.rows.map(({ oid }) => oid), view.log.loading, view.log.data?.branches]).toEqual([[ID(1), ID(2), ID(3)], true, null]);
  await click(ID(2));
  await press("log-filter-branch");
  expect(menu()).toContain("Loading the branches…");
  slow.answer();
  await show();
  expect([picked(), view.log.loading, view.log.data.branches.length, menu().includes("feat")]).toEqual([ID(2), false, 4, true]);
});
