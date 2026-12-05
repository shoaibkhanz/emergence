// The card beside a row, when something fails once (hover-setup.js says how these work). It's still reported: thrown by
// the timer or the handler, or it rejects the read. Then there's no hover, or it still has its one timer, and
// everything works for a new arrival.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { isMergeCheck } from "./git-read.js";
import { KEEP, LEFT, LIMIT, OPEN_AFTER, READ_AFTER, arrive, at, booked, card, cardRow, cx, draw, facts, gone, move, now, open, pass, point, popup, pressARow, quiet, reads, rowOf,
  shut, tick, val, view, wait, watcher, world, zero, start, stop } from "./hover-setup.js";

let errors, release;
beforeEach(async () => {
  await start();
  errors = [];
  release = () => {};
  cx.spawn = (f) => f(cx).catch((e) => { errors.push(e.message); });
});
afterEach(stop);

const OF = { layout: () => stand.herdr, shared: () => stand.herdr, offset: () => view.list, spawn: () => cx, notify: () => cx, after: () => cx.timer };
// Its nth call from now fails, and no other.
const fails = (name, nth = 1) => {
  const of = OF[name](), real = of[name];
  of[name] = (...a) => { if (--nth) return real(...a); of[name] = real; throw new Error(`${name} failed`); };
};
const tried = async (act) => { try { await act(); } catch (e) { errors.push(e.message); } await quiet(); };
const works = async () => { await gone(); await release(); await open("hotfix"); };

test("the list's scroll can't be read at the open card's 10 s: it's not left open with no timer", async () => {
  await open();
  fails("offset");
  await tried(() => pass(10000));
  const left = booked();
  for (let i = 0; i < 240; i++) { at(now + 250); tick(); }
  draw();
  expect([errors, left, card()]).toEqual([["offset failed"], [], null]);
});

// Up to just before each step, then what makes it happen.
const atOpen = async () => { arrive("shop"); await pass(OPEN_AFTER - 1); return () => pass(1); };
const STEPS = {
  "a first arrival": async () => () => point("shop"),
  "a repeated arrival": async () => { await open(); return () => point("shop"); },
  "another row's arrival": async () => { await open(); return () => point("checkout"); },
  "the end of the read's wait": async () => { arrive("shop"); await pass(READ_AFTER - 1); return () => pass(1); },
  "the end of the open wait": atOpen,
  // Its answer is KEEP - READ_AFTER old when the read's wait ends, so not read, but too old when the open wait ends.
  "the end of the open wait, when its answer has got too old": async () => { await open(); point("shop", false); draw(); await pass(KEEP - READ_AFTER - OPEN_AFTER); return atOpen(); },
  "the wait's end": async () => { release = shut("/r/shop"); arrive("shop"); await pass(LIMIT - 1); return () => pass(1); },
  "the open card's 10 s": async () => { await open(); await pass(LEFT - 1); return () => pass(1); },
  "the open card's 12 s": async () => { await open(); await pass(LIMIT - 1); return () => pass(1); },
  "a read's answer": async () => { const answer = shut("/r/shop"); arrive("shop"); await pass(1000); return answer; },
  "an open card's new answer": async () => { await open(); facts["/r/shop"] = { subject: "newer" }; const answer = shut("/r/shop"); await pass(LEFT); return answer; },
  "a read's end, with another row waiting": async () => { const status = shut("/r/shop status"); arrive("shop"); await pass(1000); arrive("checkout"); await pass(1000); return status; },
  "the 250 ms check": async () => { await open(); return tick; },
};
for (const step of Object.keys(STEPS)) for (const check of ["layout", "shared", "offset"]) test(`${check}() fails in the check at ${step}: the hover ends`, async () => {
  const act = await STEPS[step]();
  fails(check);
  await tried(act);
  expect([errors, view.hovered]).toEqual([[`${check} failed`], null]);
  await works();
});

// What a step does itself: the call that fails, which one it is, the step, and the one timer left (ms; 0: no hover).
const WORK = [
  ["after", 1, "a first arrival", 0], ["notify", 1, "a first arrival", READ_AFTER],
  ["after", 1, "another row's arrival", 0], ["notify", 1, "another row's arrival", 0],
  ["after", 1, "the end of the read's wait", 0], ["spawn", 1, "the end of the read's wait", OPEN_AFTER - READ_AFTER],
  ["after", 1, "the end of the open wait", 0], ["after", 2, "the end of the open wait", LIMIT - OPEN_AFTER], ["notify", 1, "the end of the open wait", LEFT],
  ["spawn", 1, "the end of the open wait, when its answer has got too old", LIMIT - OPEN_AFTER],
  ["after", 1, "a read's answer", LIMIT - OPEN_AFTER], ["notify", 1, "a read's answer", KEEP], ["notify", 1, "an open card's new answer", LIMIT - LEFT],
  ["after", 1, "the open card's 10 s", 0], ["spawn", 1, "the open card's 10 s", LIMIT - LEFT],
  ["notify", 1, "the open card's 12 s", 0], ["notify", 1, "the wait's end", 0], ["notify", 1, "the 250 ms check", 0],
  ["spawn", 1, "a read's end, with another row waiting", LIMIT - OPEN_AFTER],
];
for (const [what, nth, step, left] of WORK) test(`${what}() fails at ${step} (its call ${nth}): ${left ? `its ${left} ms timer is still booked` : "no hover is left"}`, async () => {
  const act = await STEPS[step]();
  if (step === "the 250 ms check") view.pressed = "shop"; // so that it ends the hover
  fails(what, nth);
  await tried(act);
  view.pressed = null;
  expect([errors, Boolean(view.hovered), booked()]).toEqual([[`${what} failed`], left > 0, left ? [left] : []]);
  if (left) await pass(2 * LIMIT); // at most a 12 s wait, then 12 s open
  expect(view.hovered).toBe(null);
  await works();
});

describe("and", () => {
  test("a read fails while its conflict check's first command runs: the check finishes, its place is kept, and no other command starts", async () => {
    const { exec } = stand.herdr;
    facts["/r/checkout"] = { behind: 2, merge: 1, head: "h1" };
    let bad = true;
    stand.herdr.exec = async (c, args, o) => {
      if (bad && args.includes("status")) return { code: 0, stdout: "# branch.ab nonsense\0", stderr: "" }; // can't be parsed
      if (bad && args.includes("--quiet") && args.includes("merge-tree")) await new Promise((r) => wait(1000, r, true));
      return exec(c, args, o);
    };
    const merges = () => world.execs.filter((e) => isMergeCheck(e.args)).length;
    arrive("checkout");
    await pass(1000);
    expect([Boolean(view.hovered?.answer?.failed), [...view.answers.values()].map((a) => Boolean(a.failed)), view.reading.size, merges()]).toEqual([true, [true], 1, 0]); // the first merge-tree is held in the stand-in, not yet recorded
    const { length } = world.execs;
    await pass(1000);
    expect([view.reading.size, merges(), world.execs.slice(length).map((e) => e.args[1])]).toEqual([0, 2, ["merge-tree", "merge-tree"]]);
    expect(world.execs.slice(length).every((e) => isMergeCheck(e.args))).toBe(true);
    bad = false;
    await pass(11000); // the failed answer has got too old
    await open("checkout");
    expect([card().join(" ").includes("Would conflict with main: 2 files"), merges()]).toEqual([true, 2]);
  });
  test("two reads started on one side before either task's body runs: only one reads, and the hover waiting gets its answer", async () => {
    const later = [], status = shut("/r/shop status");
    arrive("shop");
    await pass(1000);
    arrive("checkout");
    await pass(OPEN_AFTER - 1); // waiting for the place
    cx.spawn = (f) => { later.push(f); }; // Herdr runs the body some time after spawn
    await status();
    await pass(1);
    expect(later.length).toBe(2); // the read's end, and the open wait's step
    later.forEach((f) => f(cx).catch((e) => errors.push(e.message)));
    await quiet();
    expect([errors, reads("/r/checkout").length]).toEqual([[], 1]);
    draw();
    expect(cardRow()).toBe("space-checkout");
  });
  test("cancelling its timer fails: the closing redraw is still asked for, and the old timer does nothing", async () => {
    await open();
    cx.notified = 0;
    view.hoverTimer.cancel = () => { throw new Error("cancel failed"); };
    await tried(() => point("shop", false));
    expect([errors, view.hovered, cx.notified]).toEqual([["cancel failed"], null, 1]);
    await open("hotfix");
    await pass(LIMIT - 1);
    expect(view.hovered).not.toBe(null);
  });
  test("an answer's check fails while status is running: its place is kept until that ends, then the row waiting gets it", async () => {
    const status = shut("/r/shop status");
    arrive("shop");
    await pass(READ_AFTER + 400 - 1);
    fails("layout");
    await tried(() => pass(1)); // readHover gives up on status, 400 ms into the read
    expect([view.hovered, view.reading.size]).toEqual([null, 1]);
    arrive("checkout");
    await pass(1000);
    expect(reads()).toEqual(["/r/shop"]);
    await status();
    draw();
    expect([errors, reads(), cardRow()]).toEqual([["layout failed"], ["/r/shop", "/r/checkout"], "space-checkout"]);
  });
  test("drawing the card fails: the list is drawn without it, the hover and its timer stay, and it's back once it works", async () => {
    await open();
    const left = booked(), { agents } = stand.herdr;
    stand.herdr.agents = () => { throw new Error("agents failed"); };
    cx.notified = 0;
    for (let draws = 0; draws < 3; draws++) {
      draw();
      expect([Boolean(rowOf("shop")), Boolean(rowOf("site")), val(popup(), "content"), Boolean(watcher())]).toEqual([true, true, undefined, true]);
    }
    expect([errors, booked(), cx.notified]).toEqual([[], left, 0]);
    stand.herdr.agents = agents;
    draw();
    expect(cardRow()).toBe("space-shop");
  });
  const CLOSES = { "its row's departure": () => point("shop", false), "another row's arrival": () => point("checkout"), "the pointer moving off": () => move(-5, -5),
    "a press": () => pressARow(), "the 250 ms check": () => { world.scroll = -9; tick(); }, "its 12 s": () => pass(12000) };
  for (const [name, close] of Object.entries(CLOSES)) test(`while drawing the card fails, ${name} still ends its hover`, async () => {
    await open();
    const { turn } = view.hovered, { agents } = stand.herdr;
    stand.herdr.agents = () => { throw new Error("agents failed"); };
    draw();
    await close();
    expect([errors, view.hovered?.turn === turn]).toEqual([[], false]);
    stand.herdr.agents = agents;
    if (view.hovered) point("checkout", false);
    world.scroll = 0;
    await works();
  });
  test("a check fails in a draw, once or every time: the list is drawn without the card, and its hover ends", async () => {
    for (const times of [1, Infinity]) {
      await open();
      const { layout } = stand.herdr;
      let n = 0;
      stand.herdr.layout = () => { if (n++ < times) throw new Error("layout failed"); return layout(); };
      draw();
      expect([times, Boolean(rowOf("shop")), popup()]).toEqual([times, true, undefined]);
      if (times === 1) await pass(12000); // the next draw would show it again: its timers end it
      else zero();
      stand.herdr.layout = layout;
      expect(view.hovered).toBe(null);
      await works();
      point("hotfix", false);
      draw();
    }
  });
});
