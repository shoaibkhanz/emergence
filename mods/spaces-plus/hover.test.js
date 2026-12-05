// The card beside a row: when it opens and closes, its reads, and what's drawn (hover-setup.js says how these work).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { READ, isMergeCheck } from "./git-read.js";
import * as lib from "./lib.js";
import { KEEP, LEFT, LIMIT, OPEN_AFTER, READ_AFTER, BOUNDS, CLEAN, OTHERS, SHOP, SPACES, WT, all, arrive, at, booked, calls, card, cardRow, cx, draw, facts, gone,
  having, inside, key, move, moveTo, now, open, pass, point, popup, pressARow, reads, reply, root, rowOf, saved, shut,
  tick, val, view, wait, watcher, world, zero, start, stop } from "./hover-setup.js";
const { div } = await import("gpui-kit");

beforeEach(start);
afterEach(stop);

describe("opening", () => {
  test("it reads once the read's wait is up, and opens once the open wait is up, with that row's facts", async () => {
    arrive("shop");
    await pass(READ_AFTER - 1);
    expect(world.execs).toEqual([]);
    await pass(1);
    expect([reads(), world.execs.every((e) => e.command === "git" && e.cwd === "/r/shop" && e.on === null)]).toEqual([["/r/shop"], true]);
    await pass(OPEN_AFTER - READ_AFTER - 1);
    draw();
    expect(card()).toBe(null); // the answer is in
    await pass(1);
    expect(cx.notified).toBe(2); // the arrival, and the card
    draw();
    expect([cardRow(), card()]).toEqual(["space-shop", ["on-/r/shop", "1 to push", "Nothing to commit", "last in /r/shop, 1h ago"]]);
    expect(reads()).toEqual(["/r/shop"]);
  });
  test("a row on another machine is read there, and a worktree with no space in its own folder", async () => {
    await open("api");
    expect(world.execs.map((e) => [e.cwd, e.on])).toEqual(world.execs.map(() => ["/r/api", "box"]));
    world.execs = [];
    await open(WT);
    expect(world.execs.map((e) => [e.cwd, e.on])).toEqual(world.execs.map(() => ["/w/tax", null]));
  });
  test("moving across the list reads nothing, whether or not the departures are reported", async () => {
    for (const leaves of [true, false]) {
      for (const id of ["shop", "checkout", WT, "hotfix", "twin", "api", "site"]) { arrive(id); await pass(READ_AFTER - 1); if (leaves) { point(id, false); draw(); } }
      arrive("notes");
      await gone();
    }
    expect(world.execs).toEqual([]);
  });
  for (const [ms, read] of [[READ_AFTER - 1, 0], [READ_AFTER + 1, 1], [OPEN_AFTER - 1, 1]]) test(`leaving after ${ms} ms: ${read ? "its read finishes and is kept, but" : "no read, and"} no card opens`, async () => {
    arrive("shop");
    await pass(ms);
    point("shop", false);
    await gone();
    expect([reads().length, view.answers.size]).toEqual([read, read]);
  });
  test("leaving just after the open wait closes it", async () => { arrive("shop"); await pass(OPEN_AFTER + 1); draw(); expect(card()).not.toBe(null); point("shop", false); await gone(); });
  test("a late answer opens it as soon as it's in, up to 12 s after the arrival, and it then stays its whole 12 s", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(LIMIT - 1);
    draw();
    expect([card(), Boolean(watcher()), booked().length]).toEqual([null, true, 1]);
    await answer();
    draw();
    expect(card()).not.toBe(null);
    await pass(LIMIT - 1);
    draw();
    expect(card()).not.toBe(null);
    await pass(1);
    await gone();
  });
  for (const timer of [true, false]) test(`an answer 12 s after the arrival doesn't open it${timer ? "" : ", even if the timer is late"}`, async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(LIMIT / 2);
    point("shop"); // neither of these gives it longer
    move(5, 5);
    await pass(timer ? LIMIT / 2 : LIMIT / 2 - 1);
    if (!timer) { world.timers = []; at(now + 1); }
    await answer();
    draw();
    expect(card()).toBe(null);
    await gone();
  });
  test("a repeated arrival or a move in the row never starts the read's wait, the open wait or the open card's 12 s again", async () => {
    arrive("shop");
    for (const ms of [READ_AFTER - 10, 10]) { await pass(ms); point("shop"); move(5, 5); }
    expect(reads().length).toBe(1);
    await pass(OPEN_AFTER - READ_AFTER - 10);
    point("shop");
    await pass(10);
    draw();
    expect(card()).not.toBe(null);
    for (const _ of "12") { await pass((LIMIT - 100) / 2); point("shop"); move(9, 9); draw(); expect(card()).not.toBe(null); }
    await pass(100);
    await gone();
    arrive("shop"); // its departure was never reported, but this is a new arrival
    await pass(OPEN_AFTER);
    draw();
    expect(card()).not.toBe(null);
  });
  test("an arrival on the same row after the list scrolled is a new one: the hover it was on was about to end", async () => {
    await open();
    world.scroll = 12; // no tick yet
    arrive("shop");
    tick();
    expect([card(), Boolean(watcher())]).toEqual([null, true]);
    await pass(OPEN_AFTER);
    draw();
    expect(card()).not.toBe(null);
  });
  test("rows that aren't in a repo never open one, and pointing at them does nothing", async () => {
    for (const id of ["notes", OTHERS, CLEAN]) { arrive(id); point(id, false); arrive(id); await pass(500); expect([id, watcher(), booked(), cx.notified, world.execs]).toEqual([id, undefined, [], 0, []]); }
  });
  const REASONS = { "the filter box is open": [() => { view.filtering = true; }, () => { view.filtering = false; }], "there's a drag": [() => { view.pressed = "notes"; }, () => { view.pressed = null; }],
    "a dialog or our row menu is open": [() => { saved["emergence.over"] = { at: now, open: true }; }, () => { saved["emergence.over"] = { at: now, open: false }; }],
    "the sidebar is hidden": [() => { world.hidden = true; }, () => { world.hidden = false; }], "Spaces is folded": [() => { saved["sidebar.folds"] = { spaces: true }; }, () => { saved["sidebar.folds"] = {}; }],
    "the window is too narrow": [() => { world.width = 710; }, () => { world.width = 711; }] }; // it needs 592 px, which is 710.4 at zoom 1.2
  for (const [name, [start, stop]] of Object.entries(REASONS)) test(`not while ${name}, when it arrives or just before it would open; then it works again`, async () => {
    start();
    point("shop");
    expect([booked(), cx.notified]).toEqual([[], 0]);
    stop();
    arrive("shop");
    await pass(OPEN_AFTER - 1);
    start(); // no draw and no tick
    await pass(1);
    stop();
    await gone();
    await open();
  });
  test("it needs 592 px beside a 268 px sidebar, and as if it's 480 px wide if its width isn't known", async () => {
    world.zoom = undefined;
    const sidebars = [[[{ id: "sidebar", size: { px: 268 } }], 592], ...[[], [{ id: "sidebar" }], [{ id: "sidebar", size: { weight: 1 } }], [{ id: "sidebar", size: { px: "268" } }]].map((s) => [s, 804])];
    for (const [children, room] of sidebars) {
      stand.herdr.layout = () => ({ id: "root", children });
      world.width = room - 1;
      arrive("shop");
      expect([children, booked(), watcher()]).toEqual([children, [], undefined]);
      world.width = room;
      await open();
      point("shop", false);
      draw();
    }
  });
  test("there's room if Herdr can't say how wide the window is, in handlers, timers and draws", async () => {
    const no = () => { throw new Error("no window now"); };
    for (const viewport_size of [() => ({ width: 0 }), () => ({ width: NaN }), () => ({ width: null }), () => ({}), () => null, no, undefined]) {
      globalThis.window = viewport_size && { viewport_size };
      await open();
      tick();
      draw();
      expect(card()).not.toBe(null);
      point("shop", false);
      draw();
    }
  });
  test("a dialog that was open when Herdr last stopped isn't open now", async () => { saved["emergence.over"] = { at: now - 1, open: true }; await open(); });
  test("the filter box closes it at once, and it works as before once the box closes", async () => {
    await open();
    view.openBox(); // the click on Filter, before its redraw
    expect(view.hovered).toBe(null);
    draw();
    expect([popup(), watcher()]).toEqual([undefined, undefined]);
    arrive("shop");
    await pass(500);
    expect(view.hovered).toBe(null);
    view.closeBox();
    draw();
    await open();
  });
});

// Each way of closing, by itself: nothing else is sent, no time goes by, and there's a draw or a tick only where it says.
describe("closing", () => {
  const ONE = {
    "its departure": () => point("shop", false),
    "another row's arrival": () => point("notes"),
    "a press on any row": () => pressARow(),
    "the pointer moving off the row": () => move(20, 33.7),
    "the list scrolling (the 250 ms check)": () => { world.scroll = 12; tick(); },
    "the sidebar hiding (the 250 ms check)": () => { world.hidden = true; tick(); world.hidden = false; },
  };
  for (const [name, send] of Object.entries(ONE)) for (const when of ["waiting", "open"]) test(`${when}: ${name}`, async () => {
    if (when === "open") await open();
    else { arrive("shop"); await pass(200); draw(); }
    cx.notified = 0;
    send();
    expect(view.hovered).toBe(null);
    expect(cx.notified).toBe(1); // a hidden sidebar's too: what layout() says may be behind
    await gone();
  });
  test("12 s after it opened, and not before", async () => {
    await open();
    await pass(LIMIT - 100);
    draw();
    expect([card() !== null, Boolean(watcher())]).toEqual([true, true]);
    await pass(100);
    await gone();
  });
  // What a draw finds: that draw leaves it out, and books the one timer that ends it.
  const FOUND = {
    "its space closes": ["checkout", () => { world.list = world.list.filter((s) => s.id !== "checkout"); }],
    "its repo is folded": ["checkout", () => view.foldedSpaces.add("shop")],
    "Other worktrees is folded": [WT, () => view.othersOpen.clear()],
    "its machine is folded": ["api", () => view.folded.add("box")],
    "its worktree is archived": [WT, () => { saved["spaces.archived"] = { [key("/w/tax")]: null }; }],
    "its space is in another worktree now": ["shop", () => { view.git[key("/r/shop")] = { ...view.git[key("/r/shop")], top: "/r/else" }; }],
    "its space has left the repo": ["shop", () => { view.git[key("/r/shop")] = null; }],
    "a drag starts": ["shop", () => { view.pressed = "shop"; }, true],
    "a dialog or our row menu opens": ["shop", () => { saved["emergence.over"] = { at: now, open: true }; }, true],
    "the filter box opens": ["shop", () => { view.filtering = true; }, true],
    "Spaces folds": ["shop", () => { saved["sidebar.folds"] = { spaces: true }; }, true],
    "the window gets too narrow": ["shop", () => { world.width = 710; }, true],
    "the window is zoomed too far in": ["shop", () => { world.zoom = 2.8; }, true],
  };
  for (const [name, [id, change, checked]] of Object.entries(FOUND)) {
    test(`${name}, found by a draw`, async () => {
      await open(id);
      const before = booked();
      change();
      for (const _ of "123") { draw(); expect([popup(), watcher(), having("on_mouse_down_out"), booked()]).toEqual([undefined, undefined, [], [...before, 0]]); }
      zero();
      await gone();
    });
    if (checked) test(`${name}, with no draw`, async () => { await open(id); change(); tick(); expect(view.hovered).toBe(null); await gone(); });
  }
  test("the press and the moves come from elements of their own, there only while a card is open or waiting", async () => {
    expect([watcher(), having("on_mouse_down_out"), popup()]).toEqual([undefined, [], undefined]);
    for (const id of ["shop", WT]) {
      arrive(id);
      const el = rowOf(id), [cover, outside, place] = inside(el).slice(-3), names = (e) => e.calls.map(([k]) => k);
      expect([calls(el, "relative").length > 0, watcher() === cover, having("on_mouse_down_out")]).toEqual([true, true, [outside]]);
      expect(cover.calls.slice(0, -1)).toEqual([["div"], ["absolute"], ["top", 0], ["bottom", 0], ["left", 0], ["right", 0]]);
      expect(names(cover).at(-1)).toBe("on_window_mouse_move"); // nothing else: no click, hover, occlude or id
      expect(outside.calls.slice(0, -1)).toEqual([["div"], ["absolute"], ["top", 0], ["left", -1], ["size", 1]]); // just left of the row: every press on a row is outside it
      expect([place.calls.slice(0, 4), popup().calls[0][2].calls, val(popup(), "anchor")]).toEqual([[["div"], ["absolute"], ["top", 0], ["right", 0]], [["div"], ["size", 1]], "top_left"]);
      expect(calls(popup(), "content")).toEqual([]);
      point(id, false);
      draw();
    }
    cx.focus = true; // the keyboard's 1 px ring, on the row under the cursor, is part of the row too
    view.cur = "s:shop";
    draw();
    arrive("shop");
    expect(["top", "bottom", "left", "right"].map((side) => val(watcher(), side))).toEqual([-1, -1, -1, -1]);
    expect(val(having("on_mouse_down_out")[0], "left")).toBe(-2); // still 1 px outside it
  });
  test("a move in the row, on its edge, or with numbers that make no sense keeps it open", async () => {
    await open();
    const keep = [[0, 0], [BOUNDS.width, BOUNDS.height], [150, 17], [-9, -9, { bounds: undefined }], [-9, -9, { bounds: { ...BOUNDS, width: 0 } }], [NaN, -9], [-Infinity, 5], [-9, -9, { local_position: undefined }]];
    for (const a of keep) { move(...a); expect(view.hovered).not.toBe(null); }
    move(BOUNDS.width + 0.1, 5);
    await gone();
  });
});

describe("only for its own hover", () => {
  test("an earlier hover's timers never act on a newer one, even on the same row and even if cancelling them fails", async () => {
    world.cancels = false;
    arrive("shop");
    await pass(READ_AFTER / 2);
    point("shop", false);
    arrive("shop"); // again, halfway through the first one's read's wait
    await pass(READ_AFTER - 1); // the first would have read by now
    expect(world.execs).toEqual([]);
    await pass(1);
    expect(reads().length).toBe(1);
    await pass(OPEN_AFTER - READ_AFTER - 1); // the first would have opened
    draw();
    expect(card()).toBe(null);
    await pass(1);
    draw();
    expect(card()).not.toBe(null);
    await pass(LIMIT - 50); // and the first wait's 12 s end, and this one's
    draw();
    expect(card()).not.toBe(null);
  });
  test("its answer isn't in, and the pointer leaves and comes back: one read, and it opens the open wait after the new arrival", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(OPEN_AFTER - 100); // its read has started
    point("shop", false);
    arrive("shop");
    await pass(READ_AFTER + 50); // this one's read's wait is up
    await answer();
    await pass(OPEN_AFTER - READ_AFTER - 51);
    draw();
    expect([card(), reads()]).toEqual([null, ["/r/shop"]]);
    await pass(1);
    draw();
    expect([cardRow(), reads()]).toEqual(["space-shop", ["/r/shop"]]);
  });
  test("A, then B before A answers: A's answer opens nothing and B's card has B's facts; A's is kept", async () => {
    const [a, b] = [shut("/r/api"), shut("/r/shop")];
    arrive("api");
    await pass(1000);
    arrive("shop"); // A's departure is never reported
    await pass(1000);
    cx.notified = 0;
    await a();
    draw();
    expect([card(), cx.notified]).toEqual([null, 0]);
    point("api", false); // A's departure, late: B stays
    await b();
    draw();
    expect([cardRow(), card()[0]]).toEqual(["space-shop", "on-/r/shop"]);
    await open("api");
    expect([card()[0], reads("/r/api").length]).toEqual(["on-/r/api", 1]);
  });
  for (const fail of [false, true]) for (const when of ["waiting", "open"]) test(`A's late ${fail ? "failure" : "answer"} changes nothing while B's card is ${when}`, async () => {
    facts["/r/api"] = { fail };
    const a = shut("/r/api"), b = when === "waiting" ? shut("/r/shop") : () => {};
    arrive("api");
    await pass(200);
    arrive("shop");
    await pass(500);
    draw();
    const { hovered } = view, shown = card(), timed = booked();
    expect(Boolean(shown)).toBe(when === "open");
    cx.notified = 0;
    await a();
    expect(view.hovered).toBe(hovered);
    draw();
    expect([card(), booked(), cx.notified, view.answers.has(key("/r/api", "box"))]).toEqual([shown, timed, 0, true]);
    await b();
    draw();
    expect([cardRow(), card()[0]]).toEqual(["space-shop", "on-/r/shop"]);
  });
  test("two rows in the same worktree share one read, but only the hovered row has a card", async () => {
    await open("hotfix");
    arrive("twin");
    expect(card()).toBe(null);
    await pass(OPEN_AFTER);
    draw();
    expect([cardRow(), having("on_window_mouse_move").length, card()[0], reads()]).toEqual(["space-twin", 1, "on-/r/hotfix", ["/r/hotfix"]]);
  });
  test("an earlier hover's press, move and 0 ms end never close a newer one", async () => {
    await open();
    const [moved, pressed] = [val(watcher(), "on_window_mouse_move"), val(having("on_mouse_down_out")[0], "on_mouse_down_out")];
    view.pressed = "shop";
    draw(); // books the end
    view.pressed = null;
    point("shop", false);
    point("shop"); // no draw yet, so Herdr still has the last one's handlers
    moved(moveTo(-50, -50), cx);
    pressed({ button: "left" }, cx);
    zero();
    await pass(OPEN_AFTER);
    draw();
    expect(card()).not.toBe(null);
  });
});

describe("reads", () => {
  test("an answer is used for 10 s, by later hovers too; then it's read again", async () => {
    await open(); // its answer came at READ_AFTER, and it opened at OPEN_AFTER
    point("shop", false);
    draw();
    await pass(KEEP - 1 - 2 * OPEN_AFTER + READ_AFTER); // KEEP - 1 - OPEN_AFTER old
    arrive("shop");
    await pass(OPEN_AFTER); // KEEP - 1
    draw();
    expect([card() !== null, reads().length]).toEqual([true, 1]);
    point("shop", false);
    draw();
    await pass(1);
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(OPEN_AFTER);
    draw();
    expect([card(), reads().length]).toEqual([null, 2]); // never opened with the old one
    await answer();
    draw();
    expect(card()).not.toBe(null);
  });
  test("an answer that gets 10 s old between the read's wait and the open wait is read again, and the card still opens", async () => {
    await open();
    point("shop", false);
    draw();
    await pass(KEEP - READ_AFTER - OPEN_AFTER); // KEEP - READ_AFTER old when a read would start, KEEP + OPEN_AFTER - 2 * READ_AFTER when it would open
    await open();
    expect(reads().length).toBe(2);
  });
  test("if the clock goes back, an answer from later isn't used", async () => {
    await open();
    point("shop", false);
    at(now - 60000);
    await open();
    expect(reads().length).toBe(2);
  });
  test("at most the newest 50 answers are kept", async () => {
    for (let i = 0; i < 51; i++) { facts[`/w/${i}`] = {}; view.git[key(`/r/${i}`)] = { ...view.git[key("/r/hotfix")], top: `/w/${i}` }; }
    world.list = Array.from({ length: 51 }, (_, i) => ({ ...world.list[2], id: `n${i}`, folder: `/r/${i}`, tabs: [] }));
    view.seen = new Set(world.list.map((s) => s.id));
    draw();
    for (const s of world.list) { arrive(s.id); await pass(READ_AFTER); point(s.id, false); draw(); }
    expect([view.answers.size, view.answers.has(key("/w/0")), view.answers.has(key("/w/1")), view.answers.has(key("/w/50"))]).toEqual([50, false, true, true]);
  });
  test("a failed read: a card with the name says Git can't be read, never a tooltip; it isn't read again for 10 s, then a later answer fills the card", async () => {
    const UNREAD = ["fix/totals", "Can't read its Git: the folder may be gone"];
    facts["/r/hotfix"] = { fail: true };
    arrive("hotfix");
    await pass(OPEN_AFTER);
    draw();
    expect([cardRow(), card(), val(rowOf("hotfix"), "tooltip"), reads().length]).toEqual(["space-hotfix", UNREAD, undefined, 1]);
    point("hotfix", false);
    await pass(5000);
    arrive("hotfix");
    await pass(OPEN_AFTER);
    draw();
    expect([card(), reads().length]).toEqual([UNREAD, 1]); // the same answer, not read again
    point("hotfix", false);
    facts["/r/hotfix"] = {};
    await pass(5000);
    arrive("hotfix");
    await pass(OPEN_AFTER);
    draw();
    expect([reads().length, cardRow(), card().includes(UNREAD[1]), val(rowOf("hotfix"), "tooltip")]).toEqual([2, "space-hotfix", false, undefined]);
  });
  test("a failed read on a space that isn't a linked worktree: its card has a name, not \"detached\"", async () => {
    facts["/r/shop"] = { fail: true };
    await open("shop");
    expect(card()[0]).not.toBe("detached");
    expect(card()[1]).toBe("Can't read its Git: the folder may be gone");
  });
  test("with nothing hovered, a read that ends asks for no redraw, answered or failed", async () => {
    for (const fail of [false, true]) {
      facts["/r/checkout"] = { fail };
      view.answers.clear();
      const answer = shut("/r/checkout");
      arrive("checkout");
      await pass(200);
      point("checkout", false);
      cx.notified = 0;
      await answer();
      expect([cx.notified, view.answers.size]).toEqual([0, 1]);
      draw();
      expect(val(rowOf("checkout"), "tooltip")).toBe(undefined);
    }
  });
  test("the sidebar hidden with a read running: nothing opens, one redraw is asked for, and the answer is kept", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(1000);
    world.hidden = true;
    cx.notified = 0;
    await answer(); // no draw and no tick
    expect([cx.notified, view.hovered, booked(), view.answers.size]).toEqual([1, null, [], 1]);
    world.hidden = false;
    await gone();
  });
  test("this computer and the other machines each read one place at a time, so a slow machine never holds this one up", async () => {
    const [slow, here] = [shut("/r/api"), shut("/r/shop")];
    for (const id of ["api", "shop"]) { arrive(id); await pass(1000); }
    expect(reads()).toEqual(["/r/api", "/r/shop"]);
    for (const id of ["checkout", "site", "hotfix"]) { arrive(id); await pass(1000); draw(); expect([id, reads().length, card()]).toEqual([id, 2, null]); }
    await here(); // the newest one waiting starts; checkout, which waited before it, never does
    draw();
    expect([reads(), cardRow()]).toEqual([["/r/api", "/r/shop", "/r/hotfix"], "space-hotfix"]);
    arrive("site");
    await pass(1000);
    expect(reads().length).toBe(3); // box is still slow
    await slow();
    draw();
    expect([reads().at(-1), cardRow()]).toEqual(["/r/site", "space-site"]);
    expect([view.answers.size, view.reading.size]).toEqual([4, 0]); // a read that was running is finished and kept
  });
  test("a slow status check leaves its line out, and the next read here waits for it", async () => {
    const status = shut("/r/shop status");
    arrive("shop");
    await pass(READ_AFTER + 400 - 1); // readHover gives up on it 400 ms into the read
    draw();
    expect(card()).toBe(null);
    await pass(1);
    draw();
    expect(card()).toEqual(["on-/r/shop", "1 to push", "last in /r/shop, 1h ago"]);
    arrive("checkout");
    await pass(1000);
    expect(reads()).toEqual(["/r/shop"]);
    await status();
    draw();
    expect([reads(), cardRow()]).toEqual([["/r/shop", "/r/checkout"], "space-checkout"]);
  });
  for (const fail of [true, false]) test(fail ? "a failed read starts no more commands, and keeps its place until those it did start end"
    : "an answered read keeps its place through both parts of a slow conflict check", async () => {
    const { exec } = stand.herdr, running = [], places = [];
    facts["/r/shop"] = { branch: "feat/x", behind: 2, merge: 1 };
    stand.herdr.exec = async (command, args, o) => { // each takes 500 ms; failed: shop's folder isn't a repo any more
      running.push(o.cwd);
      places.push(new Set(running).size);
      await new Promise((done) => wait(500, done, true));
      running.splice(running.indexOf(o.cwd), 1);
      return fail && o.cwd === "/r/shop" ? { code: 128, stdout: "", stderr: "" } : exec(command, args, o);
    };
    arrive("shop");
    await pass(READ_AFTER + 10);
    arrive("checkout"); // it waits for the place
    await pass(8000);
    draw();
    expect([Math.max(...places), cardRow()]).toEqual([1, "space-checkout"]); // never two places' commands at once
    expect(world.execs.filter((e) => e.cwd === "/r/shop" && isMergeCheck(e.args)).length).toBe(fail ? 0 : 2);
  });
  test("a command may take 5 s, but the conflict check's merge-tree, whose answer is kept, has Herdr's own limit", async () => {
    facts["/r/checkout"] = { behind: 2, merge: 1 };
    await open("checkout");
    const limits = (conflict) => world.execs.filter((e) => isMergeCheck(e.args) === conflict).map((e) => e.timeout);
    expect([limits(true), limits(false)]).toEqual([[undefined, undefined], Array(9).fill(5000)]); // hash-object is one of the 9
    expect(world.execs.filter((e) => e.args[0] === "hash-object").length).toBe(1);
  });
  test("only merge-tree, in both calls of a check, never downloads; no other command has that option", async () => {
    facts["/r/checkout"] = { behind: 2, merge: 1 };
    await open("checkout");
    const merges = world.execs.filter((e) => isMergeCheck(e.args));
    expect(merges.length).toBe(2);
    expect(world.execs.filter((e) => e.lazy).length).toBe(2);
    expect(world.execs.every((e) => e.lazy === isMergeCheck(e.args))).toBe(true);
  });
  test("a read that fails at once frees its place", async () => {
    facts["/r/shop"] = { fail: true };
    const { exec } = stand.herdr;
    stand.herdr.exec = () => { throw new Error("no git"); };
    arrive("shop");
    await pass(READ_AFTER);
    expect([Boolean(view.hovered), view.reading.size]).toEqual([true, 0]); // its card says Git can't be read
    stand.herdr.exec = exec;
    await open("checkout");
  });
  test("conflict checks: once for a pair of commits in a repo, each machine and repo has its own, and only 50 of those are kept", async () => {
    const same = { head: "h", behind: 2, merge: 1 }, checks = () => world.execs.filter((e) => isMergeCheck(e.args) && e.args.includes("--quiet")).map((e) => e.cwd);
    Object.assign(facts, { "/r/checkout": same, "/w/tax": same, "/r/hotfix": same, "/r/api": { ...same, merge: 129 }, "/r/site": same });
    await open("api"); // its Git is too old to check, which isn't an answer for the others
    expect(card()).toContain("2 behind main");
    for (const id of ["checkout", WT, "hotfix", "site"]) { await open(id); expect([id, card()]).toEqual([id, expect.arrayContaining(["Would conflict with main: 2 files"])]); }
    expect(checks()).toEqual(["/r/api", "/r/checkout", "/r/hotfix", "/r/site"]); // /w/tax is in checkout's repo
    expect(view.conflicts.size).toBe(4);
    for (let i = 0; i < 49; i++) view.conflicts.set(`old ${i}`, new Map());
    await open("shop");
    expect(view.conflicts.size).toBeLessThanOrEqual(53);
    view.answers.clear();
    view.conflicts = new Map(Array.from({ length: 50 }, (_, i) => [`old ${i}`, new Map()]));
    await open("site");
    expect([view.conflicts.size, view.conflicts.has("old 0"), view.conflicts.has(key("/r/site/.git", "vps"))]).toEqual([50, false, true]);
  });
  describe("a conflict check that ends with 128 isn't kept", () => {
    const missing = { head: "h", behind: 2, merge: 128 };
    const checks = (cwd) => world.execs.filter((e) => isMergeCheck(e.args) && e.args.includes("--quiet") && (!cwd || e.cwd === cwd)).length;
    test("it runs once for each read of its row and never loops, and an answer is kept", async () => {
      facts["/r/checkout"] = missing;
      await open("checkout");
      expect([checks(), reads().length]).toEqual([1, 1]);
      expect(card()).toContain("2 behind main");
      const due = now + LEFT; // when its answer is KEEP old
      while (now + 250 < due) { await pass(250); point("checkout"); move(5, 5); tick(); draw(); } // up to just before
      expect([checks(), reads().length]).toEqual([1, 1]);
      await pass(due - now);
      expect([checks(), reads().length]).toEqual([2, 2]);
      for (let i = 0; i < 240; i++) { await pass(250); tick(); draw(); } // the pointer's departure is never reported
      expect([checks(), reads().length]).toEqual([2, 2]);
      facts["/r/checkout"] = { ...missing, merge: 1 }; // the files have arrived
      await open("checkout");
      expect([checks(), card()]).toEqual([3, expect.arrayContaining(["Would conflict with main: 2 files"])]);
      await pass(KEEP); // read again, with nothing left to check
      expect([checks(), reads().length]).toEqual([3, 4]);
    }, 30000);
    test("however slow, each starts at least 10 s after the one before, and only while someone keeps pointing at the row", async () => {
      const { exec } = stand.herdr, started = [];
      facts["/r/checkout"] = missing;
      stand.herdr.exec = async (command, args, o) => {
        if (args.includes("merge-tree")) { started.push(now); await new Promise((done) => wait(KEEP + 500, done, true)); }
        return exec(command, args, o);
      };
      for (let i = 0; i < 240; i++) { arrive("checkout"); await pass(250); tick(); }
      const gaps = started.slice(1).map((at, i) => at - started[i]);
      expect(gaps.length).toBeGreaterThan(3);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(KEEP);
      point("checkout", false);
      const { length } = started;
      for (let i = 0; i < 240; i++) { await pass(250); tick(); draw(); }
      expect(started.length).toBe(length);
    }, 30000);
  });
  describe("while it's open, when its answer is 10 s old", () => {
    test("it's read again, once; new facts show and the 12 s don't start again", async () => {
      await open(); // OPEN_AFTER - READ_AFTER after its answer
      facts["/r/shop"] = { subject: "newer" };
      await pass(LEFT - 1);
      expect(reads().length).toBe(1);
      cx.notified = 0;
      await pass(1);
      expect([reads().length, cx.notified]).toEqual([2, 1]);
      draw();
      expect(card()).toContain("newer, 1h ago");
      await pass(LIMIT - LEFT - 1);
      draw();
      expect([card() !== null, reads().length]).toEqual([true, 2]);
      await pass(1);
      await gone();
    });
    test("only once even when it opened with an answer nearly 10 s old", async () => {
      await open();
      point("shop", false);
      draw();
      await pass(KEEP - 350 - (2 * OPEN_AFTER - READ_AFTER));
      await open(); // KEEP - 350 old
      await pass(LIMIT - 1);
      expect(reads().length).toBe(2);
      draw();
      expect(card()).not.toBe(null);
    });
    test("the same facts ask for no redraw, and a failure keeps what's shown, with no tooltip then or after it closes", async () => {
      await open("checkout");
      const shown = card();
      cx.notified = 0;
      const last = reply([...READ, "log"], "/r/checkout").stdout;
      const { exec } = stand.herdr;
      stand.herdr.exec = async (...a) => { const r = await exec(...a); return a[1][READ.length] === "log" ? { ...r, stdout: last } : r; };
      await pass(LEFT);
      expect([reads().length, cx.notified]).toEqual([2, 0]);
      point("checkout", false);
      draw();
      view.answers.clear();
      await open("checkout");
      facts["/r/checkout"] = { fail: true };
      cx.notified = 0;
      await pass(LEFT);
      draw();
      expect([reads().length, cx.notified, card().slice(0, 3), val(rowOf("checkout"), "tooltip")]).toEqual([4, 0, shown.slice(0, 3), undefined]);
      point("checkout", false);
      draw();
      expect(val(rowOf("checkout"), "tooltip")).toBe(undefined);
    });
  });
});

describe("what's drawn", () => {
  const PROGRAM = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, tile: null, color: null };
  const join = (cwd, more = {}) => { const n = world.crew.length; world.crew = [...world.crew, { address: `a${n}`, pane: `pane${n}`, space: "shop", tab: "t-shop", status: "working", title: "✳ Add rate limits", program: PROGRAM, ...more }]; world.extra = [...world.extra, { pane: `pane${n}`, tab: "t-shop", cwd }]; };
  test("the card is 24 px past a 1 px trigger at the row's top right, and can't be clicked", async () => {
    await open();
    const holder = val(popup(), "content");
    expect([holder.calls.slice(0, 2), val(inside(holder)[0], "w"), lib.CARD_W]).toEqual([[["div"], ["pl", 24]], 300, 300]); // the card is drawn 300 px wide, which is CARD_W, what the room is worked out with
    expect(all(popup()).flatMap((e) => (e.calls ?? []).map(([k]) => k)).filter((k) => /^(on_|tooltip|hover|occlude|track_focus)/.test(k))).toEqual([]);
  });
  test("a working agent's task and icon replace the last commit, as they are at each draw, with no new read", async () => {
    await open();
    const { length } = world.execs, last = () => inside(inside(val(popup(), "content"))[0]).at(-1);
    join("/r/shop/src");
    draw();
    expect([card().at(-1), inside(last())[0].calls]).toEqual(["Add rate limits", [["svg", "icons/claude.svg"], ["size", 14], ["flex_none"], ["text_color", "foreground"]]]);
    world.crew = [{ ...world.crew[0], program: { ...PROGRAM, tile: "#111", color: "#eee" } }];
    draw();
    const tile = inside(last())[0];
    expect([val(tile, "size"), calls(tile, "flex_none").length, val(tile, "bg"), inside(tile)[0].calls]).toEqual([14, 1, "#111", [["svg", "icons/claude.svg"], ["size", 9], ["text_color", "#eee"]]]);
    world.crew = [{ ...world.crew[0], program: { ...PROGRAM, tint: false } }];
    draw();
    expect(["w", "h", "rounded"].map((k) => val(inside(last())[0], k)).concat(calls(inside(last())[0], "flex_none").length)).toEqual([14, 14, 5, 1]);
    world.crew = [{ ...world.crew[0], program: { ...PROGRAM, icon: null } }];
    draw();
    expect(inside(last())[0].calls[0]).toEqual(["svg", "mods/spaces-plus/bot.svg"]);
    world.list = world.list.map((s) => (s.id === "shop" ? { ...s, tabs: [{ ...s.tabs[0], name: "Limits", named: true }] } : s));
    draw();
    expect(card().at(-1)).toBe("Limits");
    saved["tabs.auto"] = { "t-shop": "Limits" };
    draw();
    expect(card().at(-1)).toBe("Add rate limits");
    world.crew = [{ ...world.crew[0], status: "idle" }];
    draw();
    expect([card().at(-1), world.execs.length]).toEqual(["last in /r/shop, 1h ago", length]);
  });
  test("an agent in another worktree (one inside it too), on another machine, or somewhere unknown isn't this row's", async () => {
    view.trees = { [SHOP]: { ...view.trees[SHOP], list: [...view.trees[SHOP].list, { path: "/r/shop/.claude/worktrees/x", branch: "x" }] } };
    view.git[key("/r/inner")] = { ...view.git[key("/r/hotfix")], top: "/r/shop/inner" }; // known from a space, not from a list
    for (const cwd of ["/r/shopping", "/r/checkout", "/r/shop/.claude/worktrees/x/src", "/r/shop/inner/src", null]) join(cwd);
    join("/r/shop", { space: "api" });
    join("/r/shop", { status: "blocked" });
    draw();
    await open();
    expect(card().at(-1)).toBe("last in /r/shop, 1h ago");
    join("/r/shop", { title: "Mine" });
    join("/r/shop", { title: "Second" });
    draw();
    expect(card().at(-1)).toBe("Mine");
  });
  test("every branch given to when() returns its element, as Herdr needs, with the card open and with a tooltip", async () => {
    facts["/r/hotfix"] = { fail: true };
    arrive("hotfix");
    await pass(READ_AFTER);
    await open();
    const when = all(root).flatMap((e) => calls(e, "when").filter(([, on]) => on).map(([, , f]) => f));
    expect(when.length).toBeGreaterThan(5);
    for (const branch of when) { const el = div(); expect(branch(el)).toBe(el); }
  });
  test("rows have no tooltip to start with, and the list's scrollbar shows as the other sections' do", () => {
    expect([...SPACES.map(([id]) => id), WT, OTHERS, CLEAN].map((id) => val(rowOf(id), "tooltip"))).toEqual(Array(10).fill(undefined));
    const bar = all(root).find((e) => e.calls?.[0][0] === "Scrollbar");
    expect(calls(bar, "mode")).toEqual([]);
  });
  test("60 s with nothing hovered: no timers, reads, scroll reads or redraws, before any hover or after one", async () => {
    for (const before of [() => {}, async () => { await open(); point("shop", false); }]) {
      await before();
      draw();
      await pass(1000);
      const [read, asked] = [world.execs.length, cx.notified];
      view.list.offset = () => { throw new Error("read the scroll"); };
      for (let i = 0; i < 240; i++) { at(now + 250); tick(); }
      draw();
      expect([world.timers, world.execs.length, cx.notified]).toEqual([[], read, asked]);
      view.list.offset = () => ({ x: 0, y: world.scroll });
    }
  });
});
