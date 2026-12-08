// Go to belongs to the worktree it was asked in: a pane that moves, or openLog, ends its note and its search and
// resets the box. Load more from its note picks the commit once it's listed. Stand-in Git.
import { test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { w, view, cx, hold, begin, end, wake } from "./changes-setup.js";
import { byId, words } from "../sidebar-setup.js";
import { draw } from "./tabs-setup.js";
import { booking, stand } from "../stand-ins.js";
import { goLog, logRuns, pick, press, show, ID, commits, record } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const FOUND = `abcd${"0".repeat(36)}`;
const resolve = ({ args }) => (args.at(-1) === "abcd^{commit}" ? { code: 0, stdout: `${FOUND}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
const note = () => words(byId(draw(), "log-missing"))[0] ?? null;

async function missing() {
  await goLog();
  w.logGit = { resolve };
  await pick("log");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  expect(note()).toBe("That commit isn't in this list.");
}

test("the pane moves to another repo: Go to's note ends and the box shows that repo's text", async () => {
  await missing();
  w.cwd = "/r/other";
  await show(); await show();
  expect([view.changesPane.cur.id.repo, note(), view.logUi.query.value(), view.logUi.goto]).toEqual(["/r/other", null, "", null]);
});

test("the pane moves to a worktree of the same repo that hasn't been looked from: the box shows the repo's text filter", async () => {
  await goLog();
  w.logGit = { list: () => record("/r/shop", `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/shop-b", `HEAD ${ID(1)}`, "detached") };
  await pick("log");
  const afters = [];
  cx.timer.after = booking(() => afters);
  view.logUi.query.type("foo");
  afters.splice(0).forEach((t) => t.fn(cx));
  await show();
  w.cwd = "/r/shop-b";
  await show(); await show();
  const read = logRuns().filter(({ args }) => args.includes("log")).at(-1).args;
  expect([view.changesPane.cur.id.repo, view.logUi.query.value(), view.log.filter.text, read.some((arg) => arg.includes("foo"))]).toEqual(["/r/shop-b", "foo", "foo", true]);
});

test("openLog ends Go to's note and empties the box", async () => {
  await missing();
  view.openLog({ id: { repo: "/r/shop", machine: null } }, { ref: null, oid: null }, cx);
  await show();
  expect([note(), view.logUi.query.value(), view.logUi.goto]).toEqual([null, "", null]);
});

test("a search that's waiting when the pane moves never runs", async () => {
  await goLog();
  const slow = hold();
  w.logGit = { resolve };
  await pick("log");
  w.logHold = (name) => (name === "log" ? slow : undefined);
  await press("pr-refresh");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  w.cwd = "/r/other";
  await show();
  w.logHold = null;
  slow.answer();
  await show(); await show();
  expect([logRuns().filter(({ args }) => args.at(-1) === "abcd^{commit}").length, view.logUi.find, note()]).toEqual([0, null, null]);
});

// A search for "abcd", which finds nothing, waiting behind a held read. Gives the read's hold and the typing timers.
async function waiting() {
  await goLog();
  const slow = hold(), afters = [];
  await pick("log");
  cx.timer.after = booking(() => afters);
  w.logHold = (name) => (name === "log" ? slow : undefined);
  await press("pr-refresh");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  return { slow, afters };
}
const searched = () => logRuns().filter(({ args }) => args.at(-1) === "abcd^{commit}").length;

test("typing ends a waiting search: the old text never becomes the filter", async () => {
  const { slow, afters } = await waiting();
  view.logUi.query.type("hello");
  afters.splice(0).forEach((t) => t.fn(cx)); // the pause in typing
  w.logHold = null;
  slow.answer();
  await show(); await show();
  expect([searched(), view.log.filter.text, view.logUi.query.value(), view.logUi.find]).toEqual([0, "hello", "hello", null]);
});

test("another tab ends a waiting search: it doesn't run when the log shows again", async () => {
  const { slow } = await waiting();
  await pick("changes");
  w.logHold = null;
  slow.answer();
  await show();
  await pick("log");
  expect([searched(), view.log.filter.text, view.logUi.find]).toEqual([0, "", null]);
});

test("a search's answer that comes after the pane moves is dropped", async () => {
  await goLog();
  const slow = hold();
  w.logGit = { resolve };
  await pick("log");
  w.logHold = (name) => (name === "resolve" ? slow : undefined);
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  expect(logRuns().filter(({ args }) => args.at(-1) === "abcd^{commit}").length).toBe(1);
  w.cwd = "/r/other";
  await show();
  w.logHold = null;
  slow.answer();
  await show(); await show();
  expect([view.logUi.goto, view.log.picked === FOUND, view.logUi.error, view.log.filter.text, note()]).toEqual([null, false, null, "", null]);
});

const many = (n) => Array.from({ length: n }, (_, i) => `${[ID(i + 1), i + 1 < n ? ID(i + 2) : "", "ann", "2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z", i ? "" : "HEAD -> refs/heads/main", "", `c${i}`].join("\0")}\0`).join("");
test.each([[1500, [1499], null], [2500, [], "That commit isn't in this list."]])("Load more from the note: commit %i is picked and scrolled to once it's listed, else the note stays", async (n, scrolls, after) => {
  await goLog();
  const far = ID(n), scrolled = [];
  w.logGit = { log: ({ args }) => many(Math.min(3000, Number(args.find((a) => a.startsWith("--max-count=")).slice(12)))),
    resolve: ({ args }) => (args.at(-1) === `${far.slice(0, 8)}^{commit}` ? { code: 0, stdout: `${far}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" }) };
  await pick("log");
  view.logUi.scroll = { scroll_to_item: (i) => scrolled.push(i) };
  view.logUi.query.set_value(far.slice(0, 8));
  await press("log-goto");
  expect([view.log.picked === far, note()]).toEqual([false, "That commit isn't in this list."]);
  await press("log-missing-more");
  expect([view.log.data.rows.length, view.log.picked === far, note(), scrolled]).toEqual([2000, after === null, after, scrolls]);
});

test("Go to's commit is scrolled to once it's listed and picked, after the read, never by a draw", async () => {
  await goLog();
  const at = ID(2).slice(0, 7);
  w.logGit = { resolve: ({ args }) => (args.at(-1) === `${at}^{commit}` ? { code: 0, stdout: `${ID(2)}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" }),
    log: ({ args }) => commits(args.some((arg) => arg.startsWith("--grep=")) ? 1 : 3) }; // the text filter lists only the first
  await pick("log");
  const scrolled = [], changed = [], list = view.logList;
  let drawing = false;
  view.logUi.scroll = { scroll_to_item: (i) => scrolled.push([i, drawing]) };
  view.logList = function (...args) {
    const was = JSON.stringify(this.logUi);
    drawing = true;
    try { return list.apply(this, args); } finally { drawing = false; if (JSON.stringify(this.logUi) !== was) changed.push(was); }
  };
  view.setLog({ filter: { ...view.log.filter, text: "c" } }, cx);
  await show();
  view.logUi.query.set_value(at);
  await press("log-goto");
  expect([view.log.picked, scrolled, changed, view.logUi.reveal, view.log.filter.text]).toEqual([ID(2), [[1, false]], [], null, ""]);
});

// ---- git.goto: another mod (⌘E's c:) names a commit, and the Git log opens on it ----

const goto = (oid, more) => { w.saved["git.goto"] = { repo: "/r/shop", machine: null, oid, at: Date.now(), ...more }; };
const taken = async () => { await show(); await wake(16); await show(); }; // openLog waits a frame (16 ms) after the draw that took it
const PANEL_HERE = () => ({ id: "root", children: [{ id: "panel", children: [{ id: "panel-body", active: "prs", children: [{ id: "prs" }] }] }] });

test("a git.goto opens the Git log on that commit, picked, from another tab", async () => {
  await goLog();
  await pick("changes");
  goto(ID(2));
  await taken();
  expect([view.tab, view.log?.picked ?? null, view.logDetails.opened]).toEqual(["log", ID(2), ID(2)]);
});

test("a git.goto with start opens the log from that commit: Branch is its ID, and it's picked", async () => {
  await goLog();
  await pick("changes");
  goto(ID(3), { start: true });
  await taken();
  expect([view.tab, view.log?.filter.refs, view.log?.picked ?? null]).toEqual(["log", [ID(3)], ID(3)]);
});

test("a git.goto's start that isn't true is ignored: the log opens with a blank filter", async () => {
  await goLog();
  await pick("changes");
  goto(ID(2), { start: "yes" });
  await taken();
  expect([view.log?.filter.refs, view.log?.picked ?? null]).toEqual([[], ID(2)]);
});

test("a fresh panel copy takes a git.goto once the repo is found", async () => {
  await goLog({ saved: { "git.goto": { repo: "/r/shop", machine: null, oid: ID(3), at: Date.now() } } });
  await taken();
  expect([view.tab, view.log?.picked ?? null]).toEqual(["log", ID(3)]);
});

test("a window copy ignores a git.goto while the layout has the Git panel, and takes it when there's none", async () => {
  await goLog({ window: true });
  const was = view.tab, layout = stand.herdr.layout;
  expect(view.panel).toBe(false);
  stand.herdr.layout = PANEL_HERE;
  goto(ID(2));
  await taken();
  expect(view.tab).toBe(was);
  stand.herdr.layout = layout;
  setSystemTime(Date.now() + 1);
  goto(ID(2));
  await taken();
  expect([view.tab, view.log?.picked ?? null]).toEqual(["log", ID(2)]);
});

test("a git.goto is used once and cleared a second later; one with a bad oid or repo is ignored", async () => {
  await goLog();
  await pick("changes");
  goto(ID(2));
  const at = Date.now();
  await taken();
  expect([view.tab, w.saved["git.goto"]?.at]).toEqual(["log", at]);
  await wake(1000);
  expect(w.saved["git.goto"]).toBe(null);
  await pick("changes");
  goto(ID(2), { at });
  await taken();
  expect(view.tab).toBe("changes");
  for (const bad of [{ oid: "abc" }, { oid: 7 }, { repo: 7 }, { repo: null }, { repo: "" }]) {
    setSystemTime(Date.now() + 1);
    goto(ID(2), bad);
    await taken();
    expect([JSON.stringify(bad), view.tab]).toEqual([JSON.stringify(bad), "changes"]);
  }
});

test.each([[0], [1]])("a git.goto and a git.tab %i ms newer, together, end on the Git log", async (after) => {
  await goLog();
  await pick("changes");
  const at = Date.now();
  goto(ID(2), { at });
  w.saved["git.tab"] = { tab: "prs", at: at + after };
  await taken();
  expect([view.tab, view.log?.picked ?? null]).toEqual(["log", ID(2)]);
});

test("with the Git window open over the panel, the window takes a git.goto and the panel, under it, doesn't", async () => {
  await goLog({ window: true, saved: { "pr-review.window": "o1" } }); // this copy is that window (props' overlay o1)
  stand.herdr.layout = PANEL_HERE;
  const was = view.tab;
  goto(ID(2));
  await taken();
  expect([was === "log", view.tab, view.log?.picked ?? null]).toEqual([false, "log", ID(2)]);
});

test("a panel under the Git window leaves a git.goto to the window", async () => {
  await goLog();
  await pick("changes");
  w.saved["pr-review.window"] = "o2";
  goto(ID(2));
  await taken();
  expect(view.tab).toBe("changes");
});
