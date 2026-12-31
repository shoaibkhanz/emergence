// Changes: no read can get stuck, and which folder it follows (changes-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, FILES, ok, failed, listed, patch, ran, kindOf, start, settle, draw, open, c, d, picked, click, pick, wake, changed, later, says,
  rowsOf, hold, begin, end } from "./changes-setup.js";

beforeEach(begin);
afterEach(end);

const LOST = "Git didn't answer. Try again.", NONE = "This folder isn't a git repository.";
const never = () => new Promise(() => {});
const none = () => failed("fatal: not a git repository (or any of the parent directories): .git");
const live = () => w.watches.filter((x) => x.live).length;
const counts = () => Object.fromEntries(["rev-parse", "status", "worktree", "diff"].map((kind) => [kind, ran(kind).length]));
const go = async (cwd) => { w.cwd = cwd; draw(); await settle(); return c().cur?.name ?? null; };
// Hidden, and noticed; then shown again.
const reshow = async () => { view.showChanges(false, cx); view.showChanges(true, cx); draw(); await settle(); };

describe("a copy's first frame", () => {
  test("opened on a worktree by a link: nothing starts before that frame, then it's watched and read once", async () => {
    await start();
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    view.showChanges(true, cx);
    draw();
    view.refreshChanges(cx);
    expect([w.runs, w.watches]).toEqual([[], []]);
    await settle();
    expect([rowsOf().length, ran("status").length, live()]).toEqual([3, 1, 1]);
  });

  test("a visit that's over by then starts nothing, and one whose wait never ends is started again at its next read", async () => {
    await start({ holds: [16] });
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    view.showChanges(true, cx);
    view.openChanges(null, { root: "/r/shop", machine: null }, cx);
    const first = w.sleeps.splice(0); // Herdr loses these
    await later(9000);
    expect([w.runs, w.watches, w.sleeps]).toEqual([[], [], []]);
    await later(1000);
    await wake(16);
    expect([ran("status").map((r) => r.cwd), w.watches.map((x) => x.path)]).toEqual([["/r/shop"], ["/r/shop"]]);
    first.forEach((s) => s.wake());
    await settle();
    expect([ran("status").length, w.watches.length]).toEqual([1, 1]);
  });
});

describe("a read that never answers", () => {
  const lane = (kind) => c().cur.lanes[kind];
  test.each(["status", "worktree"])("%s: after 15 s it says so; the read that waited starts, and the old answer changes nothing", async (kind) => {
    await open();
    const lost = hold(), next = hold();
    w.git[kind] = () => lost;
    view.refreshChanges(cx);
    await settle();
    w.git[kind] = () => next;
    await later(15000);
    expect([counts()[kind], lane("list").busy, lane("list").again, says().includes(LOST)]).toEqual([2, true, true, false]);
    await later(1);
    expect([counts()[kind], lane("list").busy, lane("list").again, rowsOf().length]).toEqual([3, true, false, 3]);
    expect(says()).toEqual(expect.arrayContaining([LOST, "Try again"]));
    view.refreshChanges(cx); // one waits for the new read
    lost.answer(ok(kind === "status" ? listed([".M", "late.js"]) : "worktree /r/late\n"));
    await settle();
    expect([counts()[kind], lane("list").busy, rowsOf().length, c().cur.worktrees.length]).toEqual([3, true, 3, 3]);
    w.git[kind] = () => ok(kind === "status" ? listed([".M", "now.js"]) : "worktree /r/shop\n");
    next.answer(w.git[kind]());
    await settle();
    expect([counts()[kind], lane("list").busy, says().includes(LOST)]).toEqual([4, false, false]);
  });

  test("with nothing waiting, nothing starts until something asks: Try again does", async () => {
    await open();
    await later(9999);
    w.git.status = never;
    view.refreshChanges(cx);
    await settle();
    c().visit.due = Infinity; // no 10 s read meanwhile
    await later(15001);
    expect([counts().status, lane("list").busy, rowsOf().length]).toEqual([2, false, 3]);
    await later(5000);
    expect([counts().status, says().includes(LOST)]).toEqual([2, true]);
    w.git.status = () => ok(listed([".M", "a.js"]));
    await click("changes-retry");
    expect([counts().status, rowsOf().length, says().includes(LOST)]).toEqual([3, 1, false]);
  });

  test("the first list: the error fills the view", async () => {
    await open({ git: { status: never } });
    expect(says()).toContain("Loading changes…");
    await later(15001);
    expect(says()).toEqual(expect.arrayContaining([LOST, "Try again"]));
    expect(says()).not.toContain("Loading changes…");
  });

  test("a diff: it says so in its place, and the old answer never shows", async () => {
    await open();
    const lost = hold();
    w.git.diff = () => lost;
    await pick("a.js");
    c().visit.due = Infinity;
    await later(15001);
    expect([says().includes(LOST), says().includes("Loading diff…"), lane("file").busy]).toEqual([true, false, false]);
    const next = hold();
    w.git.diff = () => next;
    await click("changes-retry");
    lost.answer(ok(patch("a.js", "late")));
    await settle();
    expect([picked().rows, lane("file").busy]).toEqual([[], true]);
    next.answer(ok(patch("a.js", "now")));
    await settle();
    expect([picked().rows.at(-1).text, says().includes(LOST), lane("file").busy]).toEqual(["now", false, false]);
  });

  test("the folder check: it says so, and Try again asks again", async () => {
    const lost = hold();
    await open({ git: { "rev-parse": () => lost } });
    w.git["rev-parse"] = never;
    await reshow();
    view.refreshChanges(cx);
    await later(15000);
    expect([counts()["rev-parse"], says()]).toEqual([1, ["Loading changes…"]]);
    await later(1);
    expect([counts()["rev-parse"], says()]).toEqual([2, [LOST, "Try again"]]); // the one that waited
    lost.answer(ok("/r/late\n"));
    await settle();
    expect(c().cur).toBeNull();
    w.git["rev-parse"] = () => ok("/r/shop\n");
    await later(15001);
    await click("changes-retry");
    expect([c().cur.name, rowsOf().length, says().includes(LOST)]).toEqual(["shop", 3, false]);
  });

  test("the same folder's check: its worktree is still shown and read, with the error", async () => {
    await open();
    w.git["rev-parse"] = never;
    await reshow();
    expect([counts().status, live()]).toEqual([2, 1]);
    await later(15001);
    expect([c().cur.name, rowsOf().length, counts()["rev-parse"]]).toEqual(["shop", 3, 2]);
    expect(says()).toEqual(expect.arrayContaining([LOST, "Try again"]));
    view.showChanges(false, cx);
    w.git["rev-parse"] = () => ok("/r/shop\n");
    await later(15001); // lost, or not, while it's hidden: nothing starts
    expect(counts()["rev-parse"]).toBe(2);
    view.showChanges(true, cx);
    await settle();
    expect([c().cur.name, says().includes(LOST)]).toEqual(["shop", false]);
  });

  test("a clock that's set back doesn't keep it waiting", async () => {
    await open({ git: { status: never } });
    await later(-3600000);
    expect(says()).toContain(LOST);
  });

  test("however often it's asked for, each kind of read starts at most once in 15 s, and busy stays true or false", async () => {
    await open();
    await pick("a.js");
    const started = {}, asks = [reshow, () => pick("new.js"), () => view.refreshChanges(cx), () => pick("a.js"),
      () => (says().includes("Try again") ? click("changes-retry") : null),
      () => { w.hidden = true; cx.every(1000); w.hidden = false; draw(); },
      () => { view.openChanges(null, { root: "/r/shop-2", machine: null }, cx); view.openChanges(null, { root: "/r/shop", machine: null }, cx); }];
    w.exec = (args) => { (started[kindOf(args)] ??= []).push(Date.now()); return never(); };
    for (let s = 0; s < 70; s++) { // each second: a change, and one of the ways to ask
      if (live()) { await changed(); await wake(150); }
      await asks[s % asks.length]();
      expect([typeof lane("list").busy, typeof lane("file").busy]).toEqual(["boolean", "boolean"]);
      await later(1000);
    }
    expect(Object.keys(started).sort()).toEqual(["diff", "rev-parse", "status", "worktree"]);
    for (const [kind, at] of Object.entries(started)) {
      expect([kind, at.length >= 4, at.slice(1).filter((t, i) => t - at[i] <= 15000)]).toEqual([kind, true, []]);
    }
  }, 20000);
});

describe("a read that throws", () => {
  const odd = (thrown) => ({ code: 0, stderr: "", get stdout() { throw thrown; } });
  test.each([[null, "Git's answer couldn't be read"], [undefined, "Git's answer couldn't be read"], [{ message: null }, "Git's answer couldn't be read"],
    [Object.create(null), "Git's answer couldn't be read"], [7, "Git's answer couldn't be read"], ["in words", "in words"], [new Error("why\nmore"), "why"]])(
    "a list read that throws %p says so in words, keeps the list, and doesn't skip the one that waits", async (thrown, words) => {
      await open();
      const slow = hold();
      w.git.status = () => slow;
      view.refreshChanges(cx);
      await settle();
      view.refreshChanges(cx); // one waits
      const next = hold();
      w.git.status = () => next;
      slow.answer(odd(thrown));
      await settle();
      expect([counts().status, rowsOf().length]).toEqual([3, 3]);
      expect(says()).toEqual(expect.arrayContaining([words, "Try again"]));
      next.answer(ok(listed(...FILES)));
      await settle();
      expect(says()).not.toContain(words);
    });

  test("a command that throws null, for each kind of read", async () => {
    await open();
    await pick("a.js");
    w.exec = () => { throw null; };
    await click("file-1");
    view.refreshChanges(cx);
    await settle();
    expect([rowsOf().length, says().filter((x) => x === "Git couldn't be run").length]).toEqual([3, 2]); // the list's, and the file's
    await go("/r/shop-2");
    expect(says()).toEqual(["Git couldn't be run", "Try again"]);
  });
});

describe("an answer that Herdr may have cut off", () => {
  const most = 2796202; // characters, at up to 3 bytes each: under 8 MiB
  test("a list: the last one is kept, whole, and it says so", async () => {
    await open();
    const long = listed(...Array.from({ length: 60 }, (_, i) => ["A.", `${i}-${"x".repeat(50000)}`]), ["U", "conflicted.js"]);
    for (const cut of [long.slice(0, most + 1), `${listed([".M", "a.js"])}? part-of-a-na`, long.slice(0, most)]) {
      w.git.status = () => ok(cut);
      await later(10000);
      expect([rowsOf(), says().includes("Too many changes to show here."), says().includes("Try again")]).toEqual([[["b.js", "M"], ["a.js", "M"], ["new.js", "A"]], true, true]);
    }
    w.git.status = () => ok(`${listed([".M", "a.js"], [".M", "b.js"])}! `.padEnd(most - 1, "x") + "\0"); // "!": ignored, so it isn't listed
    await later(10000);
    expect([rowsOf().length, says().includes("Too many changes to show here.")]).toEqual([2, false]);
  });

  test("a list with over 10,000 NULs isn't parsed: the last one is kept, and it says so, until there are fewer", async () => {
    await open();
    const { split } = String.prototype, parsed = [];
    String.prototype.split = function (by, ...more) { if (by === "\0") parsed.push(by); return split.call(this, by, ...more); };
    try {
      for (const [nuls, rows, many, limited, parses] of [[10001, 3, true, false, 0], [10000, 1000, false, true, 1], [10001, 1000, true, true, 0], [3, 1, false, false, 1]]) {
        const list = listed(...Array.from({ length: nuls - 2 }, (_, i) => ["?", `f${i}`]));
        w.git.status = () => ok(list);
        parsed.length = 0;
        await later(10000);
        expect([nuls, rowsOf().length, says().includes("Too many changes to show here."), says().includes("1,000 files, more aren't shown"), parsed.length]).toEqual([nuls, rows, many, limited, parses]);
      }
    } finally { String.prototype.split = split; }
  });

  test("the worktrees: the last ones are kept, with an error", async () => {
    await open();
    const trees = `worktree /r/one\n\nworktree /r/two\n`;
    w.git.worktree = () => ok(trees.padEnd(most + 1, "x"));
    await later(10000);
    expect([c().cur.worktrees.length, c().cur.treesError, rowsOf().length]).toEqual([3, "Too many worktrees to show here.", 3]);
    await click("changes-worktree");
    expect(says()).toContain("Too many worktrees to show here.");
    w.git.worktree = () => ok(trees); // it doesn't end in NUL
    await later(10000);
    expect([c().cur.worktrees.length, c().cur.treesError]).toEqual([2, null]);
  });
});

test("writtenOut: each control character as JSON writes it, or else, with DEL, C1, the line separators and bidi controls, as \\u and 4 hex digits; without asking it again, and every other as it is", async () => {
  const { writtenOut } = await import("./ui.js"), { stringify } = JSON, every = Array.from({ length: 65536 }, (_, i) => String.fromCharCode(i));
  const hex = (code) => `\\u${code.toString(16).padStart(4, "0")}`;
  const others = new Set([0x7f, ...Array.from({ length: 0x20 }, (_, i) => 0x80 + i), 0x2028, 0x2029, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);
  const wants = [...every.map((ch, code) => (ch < " " ? stringify(ch).slice(1, -1) : others.has(code) ? hex(code) : ch)), "a\\nb\\u0001\\u007f\\\""];
  JSON.stringify = () => { throw new Error("asked again"); };
  try { expect([...every, "a\nb\x01\x7f\\\""].findIndex((path, i) => writtenOut(path) !== wants[i])).toBe(-1); } finally { JSON.stringify = stringify; }
});

describe("a picked file with a fixed message, which no command is run for", () => {
  const SEPARATE = "A separate Git repo";
  // Picked, with its wait not over yet.
  async function waiting() {
    await open({ git: { status: () => ok(listed([".M", "a.js"], ["?", "inner/"])) }, holds: [0] });
    await pick("inner/");
    expect([ran("diff"), w.sleeps.map((s) => s.ms), says().includes(SEPARATE), says().includes("Loading diff…")]).toEqual([[], [0], false, true]);
  }
  test("it waits, then shows it and redraws", async () => {
    await waiting();
    const redraws = cx.notified;
    await wake(0);
    expect([says().includes(SEPARATE), cx.notified > redraws, ran("diff"), c().cur.lanes.file.busy]).toEqual([true, true, [], false]);
  });

  test.each([[".M"], [".D"], ["U"], ["?"]])("a name that isn't UTF-8 (%s): no preview, and Git isn't asked about another name", async (xy) => {
    await open({ git: { status: () => ok(listed([xy, "caf\ufffd.txt"])), diff: () => ok() } });
    await pick("caf\ufffd.txt");
    expect([picked().file, picked().say, ran("diff")]).toEqual(["caf\ufffd.txt", "No preview", []]);
  });

  test("hidden by then: nothing is shown or redrawn, and it's read once it's back", async () => {
    await waiting();
    const redraws = cx.notified;
    w.hidden = true;
    await wake(0);
    expect([picked().say, cx.notified, w.sleeps]).toEqual([null, redraws, []]);
    w.hidden = false;
    draw();
    await settle();
    await wake(0);
    expect(says()).toContain(SEPARATE);
  });

  test("another file picked by then: only that one's shows", async () => {
    await waiting();
    await pick("a.js");
    await wake(0);
    expect([picked().rows.at(-1).text, d().files.map((f) => f.say), ran("diff").length]).toEqual(["x", [null, null], 1]);
  });

  test("a wait that never ends is lost after 15 s, like any read, and its late answer is dropped", async () => {
    await waiting();
    const [lost] = w.sleeps.splice(0);
    c().visit.due = Infinity;
    await later(15001);
    expect([says().includes(LOST), c().cur.lanes.file.busy]).toEqual([true, false]);
    lost.wake();
    await settle();
    expect([picked().say, says().includes(LOST)]).toEqual([null, true]);
  });
});

// Nothing here calls the 1 s timer while it's hidden: each wait has to notice by itself.
describe("hidden, nothing starts", () => {
  const started = () => [w.runs.length, w.watches.length, w.sleeps.length];
  const show = async () => { w.hidden = false; draw(); await settle(); };
  test("in the 150 ms after a change, or just before one", async () => {
    await open();
    await pick("a.js");
    await changed();
    const before = started();
    w.hidden = true;
    await wake(150);
    expect([started(), c().visit, live()]).toEqual([[before[0], before[1], 0], null, 0]);
    await show();
    const again = started();
    w.hidden = true;
    await changed();
    await wake(150);
    expect([started(), c().visit]).toEqual([again, null]);
  });

  test("in the folder check's 16 ms, then the visit's; the check runs once it's shown", async () => {
    await start({ holds: [16] });
    view.showChanges(true, cx);
    draw();
    w.hidden = true;
    await wake(16);
    expect([w.runs, w.sleeps]).toEqual([[], []]);
    await show();
    await wake(16);
    expect([counts(), w.sleeps.length]).toEqual([{ "rev-parse": 1, status: 0, worktree: 0, diff: 0 }, 1]);
    w.hidden = true;
    await wake(16);
    expect([w.runs.length, w.watches, w.sleeps, c().visit]).toEqual([1, [], [], null]);
    await show();
    await wake(16);
    expect([counts(), live(), rowsOf().length]).toEqual([{ "rev-parse": 2, status: 1, worktree: 1, diff: 0 }, 1, 3]);
  });

  test("in the visit's 16 ms on another machine, where nothing's watched: not even a read's task", async () => {
    await start({ space: "far", holds: [16] });
    view.showChanges(true, cx);
    draw();
    await settle(); // its first frame
    await wake(16); // the folder check's
    expect([counts()["rev-parse"], w.sleeps.length]).toEqual([1, 1]);
    Object.assign(w, { hidden: true, late: [] });
    await wake(16);
    expect([w.late, w.runs.length, c().visit]).toEqual([[], 1, null]);
  });

  test("while its folder is checked: the answer is dropped, and it's asked again once it's shown", async () => {
    const slow = hold();
    await open({ git: { "rev-parse": () => slow } });
    w.hidden = true;
    const redraws = cx.notified;
    slow.answer(ok("/r/old\n"));
    await settle();
    expect([c().cur, c().home, cx.notified, started()]).toEqual([null, null, redraws, [1, 0, 0]]);
    w.git["rev-parse"] = () => ok("/r/shop\n");
    await show();
    expect([c().cur.name, counts()]).toEqual(["shop", { "rev-parse": 2, status: 1, worktree: 1, diff: 0 }]);
  });

  test.each(["list", "file"])("while the %s is read: its answer is dropped, and nothing follows it", async (kind) => {
    await open();
    await pick("a.js");
    const slow = hold(), command = kind === "list" ? "status" : "diff", answer = { status: ok(listed([".M", "a.js"])), diff: ok(patch("a.js", "old")) };
    w.git[command] = () => slow;
    view.refreshChanges(cx);
    await settle();
    view.readChanges(kind, cx); // another waits
    const before = started(), redraws = cx.notified;
    w.hidden = true;
    slow.answer(answer[command]);
    await settle();
    expect([started(), cx.notified, rowsOf().length, picked().rows.at(-1).text]).toEqual([before, redraws, 3, "x"]);
    w.git[command] = () => ok(kind === "list" ? listed([".M", "a.js"]) : patch("a.js", "new"));
    await show();
    expect([rowsOf().length, picked().rows.at(-1).text]).toEqual(kind === "list" ? [1, "x"] : [3, "new"]);
  });

  test("when Herdr starts a read's task late", async () => {
    await open();
    await pick("a.js");
    const before = w.runs.length;
    w.late = [];
    view.refreshChanges(cx);
    await pick("new.js");
    const tasks = w.late;
    w.late = null;
    expect(tasks.length).toBe(3); // the folder's, the list's and the file's
    w.hidden = true;
    tasks.forEach((task) => task());
    await settle();
    expect([w.runs.length, c().cur.lanes.list.busy, c().cur.lanes.file.busy, c().visit]).toEqual([before, false, false, null]);
  });
});

describe("the focused folder is checked again", () => {
  const ways = { "Refresh": async () => { view.refreshChanges(cx); await settle(); }, "showing it": reshow };
  test.each(Object.keys(ways))("on %s, once: a repo made there meanwhile shows", async (way) => {
    await open({ git: { "rev-parse": none } });
    expect(says()).toEqual([NONE]);
    w.git["rev-parse"] = () => ok("/r/shop\n");
    for (let i = 0; i < 6; i++) { draw(); await later(10000); }
    expect([counts()["rev-parse"], says()]).toEqual([1, [NONE]]); // never on a timer
    await ways[way]();
    expect([counts()["rev-parse"], c().cur.name, rowsOf().length]).toEqual([2, "shop", 3]);
    await ways[way]();
    expect(counts()["rev-parse"]).toBe(3);
  });

  test("an old check's answer is ignored, even for the same folder", async () => {
    const first = hold(), second = hold();
    await open({ git: { "rev-parse": () => first } });
    w.git["rev-parse"] = () => second;
    view.refreshChanges(cx);
    first.answer(none());
    await settle();
    expect([counts()["rev-parse"], says()]).toEqual([2, ["Loading changes…"]]);
    second.answer(ok("/r/shop\n"));
    await settle();
    expect(c().cur.name).toBe("shop");
  });

  test("a failed check of the same folder keeps its worktree, and says why", async () => {
    await open();
    w.git["rev-parse"] = () => { throw new Error("box is asleep"); };
    view.refreshChanges(cx);
    await settle();
    expect([c().cur.name, rowsOf().length]).toEqual(["shop", 3]);
    expect(says()).toEqual(expect.arrayContaining(["box is asleep", "Try again"]));
    expect(await go("/r/shop-2")).toBeNull();
    expect(says()).toEqual(["box is asleep", "Try again"]);
    w.git["rev-parse"] = none;
    await click("changes-retry");
    expect(says()).toEqual([NONE]);
  });

  const checks = async () => { view.refreshChanges(cx); await settle(); await reshow(); return c().cur.name; };
  test("that never ends a pin: one set with no focused pane, or from a folder that's since gone", async () => {
    await open();
    w.cwd = null;
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    expect(await go("/r/shop")).toBe("shop-2");
    expect(await checks()).toBe("shop-2");
    expect(await go("/r/shop-2/lib")).toBe("shop-2"); // another folder: now it follows the pane
    expect(c().pin).toBeNull();
    await open({ cwd: "/r/shop/old" });
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    expect(await go("/r/shop/lib")).toBe("shop-2");
    const top = w.git["rev-parse"];
    w.git["rev-parse"] = (run) => (run.cwd === "/r/shop/old" ? failed("fatal: gone") : top(run));
    expect(await checks()).toBe("shop-2");
    w.git["rev-parse"] = () => failed("fatal: for now");
    expect(await checks()).toBe("shop-2");
    w.git["rev-parse"] = (run) => (run.cwd === "/r/shop/old" ? failed("fatal: gone") : top(run));
    expect(await checks()).toBe("shop-2"); // it failed in between, but it's the same folder and repo
    expect(await go("/r/shop/docs")).toBe("shop");
  });

  test("but a pin ends if another repo is found there", async () => {
    await open();
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    const top = w.git["rev-parse"];
    w.git["rev-parse"] = (run) => (run.cwd === "/r/new" ? none() : top(run));
    expect(await go("/r/new")).toBe("shop-2");
    expect(await checks()).toBe("shop-2");
    w.git["rev-parse"] = top; // git init there
    expect(await checks()).toBe("new");
  });

  test("shown again with a pin from that folder: still one check", async () => {
    await open();
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    await settle();
    const n = counts()["rev-parse"];
    await reshow();
    expect([counts()["rev-parse"], c().cur.name]).toEqual([n + 1, "shop-2"]);
  });
});

test("a count Git never answered is asked for again", async () => {
  let stuck = true, asked = 0;
  await open({ git: { count: () => { asked++; return stuck ? never() : ok(""); } } });
  const first = asked;
  stuck = false;
  for (let i = 0; i < 30; i++) { await later(10000); await wake(10000); }
  expect([first > 0, asked > first, c().cur.lanes.counts.busy]).toEqual([true, true, false]);
});
