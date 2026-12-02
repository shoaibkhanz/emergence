// The Git log's tab: it follows the worktree Changes shows or has pinned, uses no key, and leaves what's half-written
// in Pull requests alone. Through the real init() and render() (tabs-setup.js says how).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, kindOf, hold, begin, end } from "./changes-setup.js";
import { READ } from "./git-read.js";
import { calls, inside, byId, words } from "../sidebar-setup.js";
import { did, draw, copy, key, header, ours } from "./tabs-setup.js";
import { KEYS, writing, isBack, goLog, show, press, pick, later } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const TWO = { root: "/r/shop-2", machine: null };
const live = () => w.watches.filter((x) => x.live).length;
const changes = () => { const c = view.changesPane; return [c.finding, c.picking, c.cur?.level, c.cur?.diffs.get("changes").fi, c.pin]; };
// Changes' own commands since the nth: the log's put --no-replace-objects first.
const changesRan = (n = 0) => ours(n).filter(({ args }) => args[READ.length] !== "--no-replace-objects").map(({ args }) => kindOf(args));
const body = () => inside(inside(byId(draw(), "pr-review"))[1]);

test.each(["reply-t1", "edit-1"].flatMap((button) => [[button, "panel", false], [button, "window", true]]))(
  "no key on the log reaches Pull requests, with %s's box open, in a %s: Esc only steps out, and nothing is lost", async (button, _where, window) => {
    const [kept, was] = await writing(button, { window });
    await pick("log");
    const had = changes();
    Object.assign(did, { sent: [], closed: [] });
    for (const [k, more] of KEYS) expect([k, key(k, more), kept(), changes()]).toEqual([k, false, was, had]);
    expect([did.sent, did.closed]).toEqual(window ? [[], Array(4).fill("o1")] : [Array(4).fill(["tabs-plus.back"]), []]);
    await press("pr-refresh");
    await later(60000);
    expect(kept()).toEqual(was);
    await isBack(kept, was, button);
  });

test("on the log, Changes only asks which worktree the pane is in: no status, diff or watch; the body and header say it's the log", async () => {
  await goLog();
  const n = w.runs.length;
  await pick("log");
  await later(60000);
  expect([changesRan(n), live(), view.changesPane.visit, view.changesPane.cur?.id]).toEqual([["rev-parse"], 0, null, { repo: "/r/shop", machine: null }]);
  expect([words(header()), body().flatMap(words)]).toEqual([["Git log", "Changes", "Git log", "Pull requests"], ["Git log"]]);
  await press("pr-refresh"); // the pane's folder again
  expect(changesRan(n)).toEqual(["rev-parse", "rev-parse"]);
});

test("between Changes and the log, Changes' reads and watch stop and start, and the pane's folder is asked about once more", async () => {
  await goLog();
  await pick("changes");
  expect(live()).toBe(1);
  const n = w.runs.length;
  await pick("log");
  await later(30000);
  expect([changesRan(n), live(), view.changesPane.visit, view.followOn]).toEqual([["rev-parse"], 0, null, true]);
  const then = w.runs.length;
  await pick("changes");
  expect([changesRan(then).sort(), live(), view.followOn]).toEqual([["rev-parse", "status", "worktree"], 1, false]);
});

test("a copy that starts on the log follows the pane's worktree from its first draw", async () => {
  await goLog({ saved: { "git.last": "log" } });
  expect([view.tab, view.followOn, view.changesOn, view.changesPane.cur?.id.repo, changesRan()]).toEqual(["log", true, undefined, "/r/shop", ["rev-parse"]]);
});

test("the log shares Changes' pin, takes it to a window, and is given one by a window's props", async () => {
  await goLog();
  view.pinWorktree(TWO, cx);
  await pick("log");
  view.popOut();
  expect(did.opened.at(-1).props).toEqual({ placed: true, tab: "log", ...TWO });
  const win = await copy({ placed: true, overlay: "o2", tab: "log", ...TWO });
  expect([win.tab, win.changesPane.pin?.root, view.changesPane.cur.id.repo]).toEqual(["log", "/r/shop-2", "/r/shop-2"]);
  w.saved["pr-review.window"] = null;
  await pick("changes");
  expect(view.changesPane.cur.id.repo).toBe("/r/shop-2");
});

test("Refresh turns only while the log reads, never for Changes' or Pull requests' work", async () => {
  await goLog();
  await pick("log");
  const turns = () => calls(byId(draw(), "pr-refresh"), "child").some(([, icon]) => calls(icon, "spin").length);
  view.cur.loading = view.cur.prsLoading = view.changesPane.lanes.folder.busy = true;
  expect(turns()).toBe(false);
  const slow = hold();
  w.logHold = (name) => (name === "log" ? slow : undefined);
  await press("pr-refresh");
  expect(turns()).toBe(true);
  slow.answer();
  await show();
  expect(turns()).toBe(false);
});
