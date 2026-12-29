// Following the focused pane's worktree without Changes (followWorktree): it's found and kept, and nothing else is read
// (changes-setup.js says how).
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, ok, kindOf, start, settle, draw, c, hold, later, wake, changed, pick, begin, end } from "./changes-setup.js";

beforeEach(begin);
afterEach(end);

const TWO = { root: "/r/shop-2", machine: null };
const asked = (n = 0) => w.runs.slice(n).map((r) => [kindOf(r.args), r.cwd]);
const live = () => w.watches.filter((x) => x.live).length;
const sync = async () => { view.syncChanges(cx); await settle(); }; // as its tab's draw would
const move = async (cwd) => { w.cwd = cwd; await sync(); return c().cur?.id.repo ?? null; };
async function follow() { await start(); view.followWorktree(true, cx); await settle(); }

test("the worktree is found and follows the pane, with a redraw, and only its folder is ever asked about", async () => {
  await follow();
  expect([c().cur.id, view.worktreeToSend(), cx.notified > 0]).toEqual([{ repo: "/r/shop", machine: null }, { repo: "/r/shop", machine: null }, true]);
  const redraws = cx.notified;
  expect([await move("/r/shop/lib"), await move("/r/shop-2"), cx.notified > redraws]).toEqual(["/r/shop", "/r/shop-2", true]);
  view.refreshChanges(cx); // the folder again
  await settle();
  for (const on of [false, true]) view.followWorktree(on, cx); // and again, though nothing's drawn in between
  await settle();
  for (const kind of ["list", "file"]) view.readChanges(kind, cx);
  for (let i = 0; i < 3; i++) await later(10000);
  expect([asked(), w.watches, c().visit]).toEqual([["/r/shop", "/r/shop/lib", "/r/shop-2", "/r/shop-2", "/r/shop-2"].map((cwd) => ["rev-parse", cwd]), [], null]);
});

test("a pinned worktree stays until the pane moves to another repo or worktree, and goes to the window", async () => {
  await follow();
  const redraws = cx.notified;
  view.pinWorktree(TWO, cx);
  expect([c().cur.id.repo, view.worktreeToSend().repo, cx.notified > redraws]).toEqual(["/r/shop-2", "/r/shop-2", true]);
  expect([await move("/r/shop/lib"), await move("/r/other"), c().pin, view.worktreeToSend().repo]).toEqual(["/r/shop-2", "/r/other", null, "/r/other"]);
  expect([asked().every(([kind]) => kind === "rev-parse"), w.watches]).toEqual([true, []]);
});

test("turned off, or not shown, it stops: a check's answer is dropped, and nothing starts until it's back, when it's asked again", async () => {
  const off = { "turned off": () => { view.followWorktree(false, cx); return () => view.followWorktree(true, cx); },
    hidden: () => { w.hidden = true; return () => { w.hidden = false; }; },
    "under a window": () => { w.saved["pr-review.window"] = "o2"; return () => { w.saved["pr-review.window"] = null; }; },
    "out of sight": () => { w.visible = false; return () => { w.visible = true; }; } };
  for (const [why, stop] of Object.entries(off)) {
    await follow();
    const slow = hold(), top = w.git["rev-parse"];
    w.git["rev-parse"] = () => slow;
    await move("/r/shop-2");
    const n = w.runs.length, redraws = cx.notified, back = stop();
    slow.answer(ok("/r/shop-2\n"));
    await settle();
    expect([why, await move("/r/other"), c().folder]).toEqual([why, "/r/shop", null]);
    await later(10000);
    expect([why, w.runs.length, cx.notified]).toEqual([why, n, redraws]);
    w.git["rev-parse"] = top;
    back();
    await sync();
    expect([why, c().cur.id.repo, asked(n)]).toEqual([why, "/r/other", [["rev-parse", "/r/other"]]]);
  }
});

// In either order: another tab may follow it too.
test("Changes' reads and its watch start and stop with Changes, while following goes on; without it, following ends with Changes", async () => {
  await follow();
  view.showChanges(true, cx);
  draw();
  await settle();
  expect([asked().map(([kind]) => kind), live()]).toEqual([["rev-parse", "status", "worktree", "count", "count"], 1]);
  await pick("a.js");
  await changed(); // a read waits 150 ms
  const slow = hold();
  w.git.status = w.git.diff = () => slow;
  view.refreshChanges(cx);
  await settle();
  const n = w.runs.length, files = c().cur.diffs.get("changes").files;
  view.showChanges(false, cx);
  expect([live(), c().visit, c().folder === null]).toEqual([0, null, false]); // the folder isn't asked about again
  slow.answer(ok(""));
  await wake(150);
  for (let i = 0; i < 3; i++) await later(10000);
  expect([asked(n), c().cur.diffs.get("changes").files === files, live()]).toEqual([[], true, 0]);
  expect([await move("/r/shop-2"), asked(n)]).toEqual(["/r/shop-2", [["rev-parse", "/r/shop-2"]]]);
  view.showChanges(true, cx);
  view.followWorktree(false, cx);
  await settle();
  expect([live(), c().visit?.s === c().cur, await move("/r/shop")]).toEqual([1, true, "/r/shop"]);
  view.showChanges(false, cx);
  const then = w.runs.length;
  expect([await move("/r/other"), w.runs.length, live()]).toEqual(["/r/shop", then, 0]);
});

test("before a copy's first frame, nothing starts", async () => {
  await start();
  view.followWorktree(true, cx);
  expect(w.runs).toEqual([]);
  await settle();
  expect(asked()).toEqual([["rev-parse", "/r/shop"]]);
});
