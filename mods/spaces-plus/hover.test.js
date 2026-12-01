// The card beside a row, with stand-ins for Herdr's modules (mods/stand-ins.js): the real init(), render(), rows and
// handlers. Nothing happens by itself here: the time, each draw, Spaces' 250 ms check (tick) and each thing the pointer
// does happen only when a test says so. So a test that sends one signal has every other one turned off.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand, initCx, textBox } from "../stand-ins.js";
import { READ } from "./git-read.js";
const { div } = await import("gpui-kit");
const { default: Spaces } = await import("./main.js");

// shop is a repo with a worktree in a space (checkout) and one in none (/w/tax). hotfix is a worktree, and twin a second
// space in it. notes isn't a repo. api and site are repos on two other machines.
const key = (folder, on = null) => JSON.stringify([on, folder]);
const SHOP = key("/r/shop/.git"), BILLING = key("/r/billing/.git"), WT = `wt-p:${key("/w/tax")}`, OTHERS = "others-o:shop", CLEAN = "clean-c:shop";
const SPACES = [["shop"], ["checkout"], ["hotfix"], ["twin"], ["notes"], ["api", "box"], ["site", "vps"]];
const TIP = { checkout: "feat/checkout. Right-click to archive or delete", hotfix: "fix/totals. Right-click to archive or delete", [WT]: "feat/tax. Right-click to archive or delete" };

let now, timers, cancels, drawing, root, saved, hidden, scroll, list, crew, extra, facts, gates, execs, ran, opened, view, cx, box;
const at = (ms) => { now = ms; setSystemTime(new Date(ms)); };
const quiet = async () => { for (const _ of "123") await new Promise((r) => setTimeout(r, 0)); }; // what's been answered is dealt with
const wait = (ms, fn, sleep = false) => {
  const timer = { ms, due: now + ms, fn, sleep };
  timers.push(timer);
  return { is_done: () => !timers.includes(timer), cancel: () => { if (drawing) throw new Error("cancelled in a draw"); if (cancels) timers = timers.filter((t) => t !== timer); } };
};
const booked = () => timers.filter((t) => !t.sleep).map((t) => t.ms); // sleeps are readHover's own
const pass = async (ms) => { // the time goes by, with no draw and no tick
  const end = now + ms;
  for (let next; (next = timers.filter((t) => t.due <= end).sort((a, b) => a.due - b.due)[0]);) {
    timers = timers.filter((t) => t !== next);
    at(Math.max(now, next.due));
    next.fn(cx);
    await quiet();
  }
  at(end);
  await quiet();
};
const zero = () => { const due = timers.filter((t) => t.ms === 0); timers = timers.filter((t) => t.ms !== 0); due.forEach((t) => t.fn(cx)); };
const tick = () => cx.every(250);
const draw = () => {
  const before = [view.hovered, view.answers?.size, view.reading?.size];
  drawing = true;
  try { root = view.render(cx); } finally { drawing = false; }
  expect([view.hovered, view.answers?.size, view.reading?.size]).toEqual(before);
  expect(view.hovered).toBe(before[0]);
  return root;
};

// What Git says in a folder, unless facts[folder] says otherwise. fail: the branch can't be read. gates[folder] (or one
// for a command, "folder status") holds the answers back until it's opened.
const shut = (name) => { let open; const held = new Promise((r) => { open = r; }); gates[name] = held; return () => { delete gates[name]; open(); return quiet(); }; };
function reply(args, cwd, on) {
  const f = { branch: `on-${cwd}`, subject: `last in ${cwd}`, head: `head${cwd}`, behind: 0, merge: 0, status: "", ...facts[cwd], ...facts[`${on}:${cwd}`] };
  const said = args.slice(READ.length), what = said.join(" "), ok = (stdout, code = 0) => ({ code, stdout, stderr: "" });
  expect(args.slice(0, READ.length)).toEqual(READ);
  if (what === "symbolic-ref --short -q HEAD") { if (f.fail) throw new Error("the machine is away"); return ok(`${f.branch}\n`); }
  if (what === "symbolic-ref --short -q refs/remotes/origin/HEAD") return ok("origin/main\n");
  if (what.endsWith("origin/main^{commit}")) return ok("base\n");
  if (what.endsWith("HEAD^{commit}")) return ok(`${f.head}\n`);
  if (what.startsWith("rev-list --left-right")) return ok("1\t0\n");
  if (what.startsWith("rev-list --count")) return ok(`${f.behind}\n`);
  if (said[0] === "log") return ok(`${Math.floor(now / 1000) - 3600} ${f.subject}\n`);
  if (said[0] === "status") return ok(f.status);
  if (said[0] === "merge-tree") return ok(f.merge === 1 && said.includes("--name-only") ? "tree\0a\0b\0" : "", f.merge);
  throw new Error(`unexpected: git ${what}`);
}

beforeEach(async () => {
  at(1_700_000_000_000);
  Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} } });
  [timers, execs, ran, opened, crew, extra, saved, facts, gates] = [[], [], [], [], [], [], {}, {}, {}];
  [drawing, hidden, scroll, cancels] = [false, false, 0, true];
  list = SPACES.map(([id, machine]) => ({ id, name: id, folder: `/r/${id}`, machine, active: id === "shop", status: "idle", tabs: [{ id: `t-${id}`, name: "1", named: false }] }));
  stand.herdr = { machines: () => ["box", "vps"].map((name) => ({ name, layout: "ready" })), settings: () => ({ zoom: 1.2 }), window: () => ({ active: false }),
    focused: () => null, theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => list, hc: async () => ({}), nextCommand: () => new Promise(() => {}),
    layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px: 268 }, hidden }] }), shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    run: (...a) => { ran.push(a); }, openOverlay: (o) => { opened.push(o); }, agents: () => crew,
    panes: () => [...SPACES.map(([id]) => ({ pane: `first-${id}`, tab: `t-${id}`, cwd: `/r/${id}` })), ...extra],
    exec: (command, args, { cwd, on }) => {
      if (drawing) throw new Error("read in a draw");
      execs.push({ command, args: args.slice(READ.length), cwd, on });
      return Promise.all([gates[`${cwd} ${args[READ.length]}`], gates[cwd]]).then(() => reply(args, cwd, on));
    } };
  cx = Object.assign(initCx(), { stop_propagation: () => { throw new Error("stopped an event"); }, notify: () => { if (drawing) throw new Error("redraw asked for in a draw"); cx.notified++; } });
  cx.sleep = (ms) => new Promise((done) => wait(ms, done, true));
  cx.timer.after = (ms, fn) => { if (drawing && ms !== 0) throw new Error(`a draw booked ${ms} ms`); return wait(ms, fn); };
  box = stand.input = textBox(cx);
  view = Object.create(Spaces.prototype);
  view.init({}, cx);
  const git = (id, branch, repo, more = {}) => ({ name: id, branch, ahead: 0, behind: 0, repo, top: `/r/${id}`, linked: false, ...more });
  Object.assign(view, {
    foldedSpaces: new Set(), folded: new Set(), othersOpen: new Set(["shop"]), reconnecting: {}, refreshGit() {}, refreshMachines() {},
    machines: ["box", "vps"].map((name) => ({ name, state: "connected" })),
    git: { [key("/r/shop")]: git("shop", "main", SHOP), [key("/r/checkout")]: git("checkout", "feat/checkout", SHOP, { linked: true }),
      [key("/r/hotfix")]: git("hotfix", "fix/totals", BILLING, { linked: true }), [key("/r/twin")]: git("twin", "fix/totals", BILLING, { linked: true, top: "/r/hotfix" }),
      [key("/r/notes")]: null, [key("/r/api", "box")]: git("api", "main", key("/r/api/.git", "box")), [key("/r/site", "vps")]: git("site", "main", key("/r/site/.git", "vps")) },
    trees: { [SHOP]: { list: [{ path: "/r/shop", branch: "main" }, { path: "/r/checkout", branch: "feat/checkout" }, { path: "/w/tax", branch: "feat/tax" }], track: {} } },
    list: { scroll_to_item() {}, offset: () => { if (drawing) throw new Error("scroll read in a draw"); return { x: 0, y: scroll }; } },
  });
  await quiet(); // init() asked for its machines, and redraws when they're in
  draw();
  cx.notified = 0;
});
afterEach(() => { setSystemTime(); });

const calls = (el, name) => (el?.calls ?? []).filter(([k]) => k === name);
const val = (el, name) => calls(el, name).at(-1)?.[1];
const inside = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" || k === "content" ? [a] : k === "children" ? a : []));
const all = (el) => [el, ...inside(el).flatMap(all)];
const byId = (id) => all(root).find((e) => val(e, "id") === id);
const rowOf = (id) => byId(id.includes(":") ? id : `space-${id}`);
const having = (name) => all(root).filter((e) => calls(e, name).length);
// What the pointer does, with the handlers of the last draw.
const point = (id, on = true) => val(rowOf(id), "on_hover")(on, cx);
const watcher = () => having("on_window_mouse_move")[0];
const BOUNDS = { x: 9, y: 130, width: 301.2, height: 33.6 }; // a row at zoom 1.2, in window px
const moveTo = (x, y, more) => ({ position: { x: BOUNDS.x + x, y: BOUNDS.y + y }, local_position: { x, y }, bounds: BOUNDS, ...more });
const move = (...a) => val(watcher(), "on_window_mouse_move")(moveTo(...a), cx);
const pressARow = () => having("on_mouse_down_out").forEach((e) => val(e, "on_mouse_down_out")({ button: "left" }, cx)); // before any other handler can stop it
// The card drawn: its row's id, and its words.
const popup = () => all(root).find((e) => e.calls?.[0][0] === "Popup");
const card = () => (val(popup(), "content") ? all(val(popup(), "content")).filter((e) => typeof e === "string") : null);
const cardRow = () => having("on_hover").find((e) => card() && all(e).includes(popup())) && val(having("on_hover").find((e) => all(e).includes(popup())), "id");
const reads = (cwd) => execs.filter((e) => e.args.join(" ") === "symbolic-ref --short -q HEAD" && (!cwd || e.cwd === cwd)).map((e) => e.cwd);
const arrive = (id) => { point(id); draw(); };
const open = async (id = "shop") => { arrive(id); await pass(400); draw(); expect([id, cardRow()]).toEqual([id, id.includes(":") ? id : `space-${id}`]); };
const gone = async () => { // the card and all that came with it, and it doesn't come back by itself
  draw();
  expect([watcher(), popup(), having("on_mouse_down_out"), booked()]).toEqual([undefined, undefined, [], []]);
  const { length } = execs;
  await pass(30000);
  tick();
  draw();
  expect([popup(), execs.length]).toEqual([undefined, length]);
};

describe("opening", () => {
  test("it reads after 150 ms on the row, and opens after 400 ms with that row's facts", async () => {
    arrive("shop");
    await pass(149);
    expect(execs).toEqual([]);
    await pass(1);
    expect([reads(), execs.every((e) => e.command === "git" && e.cwd === "/r/shop" && e.on === null)]).toEqual([["/r/shop"], true]);
    await pass(249);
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
    expect(execs.map((e) => [e.cwd, e.on])).toEqual(execs.map(() => ["/r/api", "box"]));
    execs = [];
    await open(WT);
    expect(execs.map((e) => [e.cwd, e.on])).toEqual(execs.map(() => ["/w/tax", null]));
  });
  test("moving across the list reads nothing, whether or not the departures are reported", async () => {
    for (const leaves of [true, false]) {
      for (const id of ["shop", "checkout", WT, "hotfix", "twin", "api", "site"]) { arrive(id); await pass(149); if (leaves) { point(id, false); draw(); } }
      arrive("notes");
      await gone();
    }
    expect(execs).toEqual([]);
  });
  for (const [ms, read] of [[149, 0], [151, 1], [399, 1]]) test(`leaving after ${ms} ms: ${read ? "its read finishes and is kept, but" : "no read, and"} no card opens`, async () => {
    arrive("shop");
    await pass(ms);
    point("shop", false);
    await gone();
    expect([reads().length, view.answers.size]).toEqual([read, read]);
  });
  test("leaving after 401 ms closes it", async () => { arrive("shop"); await pass(401); draw(); expect(card()).not.toBe(null); point("shop", false); await gone(); });
  test("a late answer opens it as soon as it's in, up to 12 s after the arrival, and it then stays its whole 12 s", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(11999);
    draw();
    expect([card(), Boolean(watcher()), booked().length]).toEqual([null, true, 1]);
    await answer();
    draw();
    expect(card()).not.toBe(null);
    await pass(11999);
    draw();
    expect(card()).not.toBe(null);
    await pass(1);
    await gone();
  });
  for (const timer of [true, false]) test(`an answer 12 s after the arrival doesn't open it${timer ? "" : ", even if the timer is late"}`, async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(6000);
    point("shop"); // neither of these gives it longer
    move(5, 5);
    await pass(timer ? 6000 : 5999);
    if (!timer) { timers = []; at(now + 1); }
    await answer();
    draw();
    expect(card()).toBe(null);
    await gone();
  });
  test("a repeated arrival or a move in the row never starts the 150 ms, the 400 ms or the open card's 12 s again", async () => {
    arrive("shop");
    for (const ms of [140, 10]) { await pass(ms); point("shop"); move(5, 5); }
    expect(reads().length).toBe(1);
    await pass(240);
    point("shop");
    await pass(10);
    draw();
    expect(card()).not.toBe(null);
    for (const _ of "12") { await pass(5950); point("shop"); move(9, 9); draw(); expect(card()).not.toBe(null); }
    await pass(100);
    await gone();
    arrive("shop"); // its departure was never reported, but this is a new arrival
    await pass(400);
    draw();
    expect(card()).not.toBe(null);
  });
  test("an arrival on the same row after the list scrolled is a new one: the hover it was on was about to end", async () => {
    await open();
    scroll = 12; // no tick yet
    arrive("shop");
    tick();
    expect([card(), Boolean(watcher())]).toEqual([null, true]);
    await pass(400);
    draw();
    expect(card()).not.toBe(null);
  });
  test("rows that aren't in a repo never open one, and pointing at them does nothing", async () => {
    for (const id of ["notes", OTHERS, CLEAN]) { arrive(id); point(id, false); arrive(id); await pass(500); expect([id, watcher(), booked(), cx.notified, execs]).toEqual([id, undefined, [], 0, []]); }
  });
  const REASONS = { "the filter box is open": [() => { view.filtering = true; }, () => { view.filtering = false; }], "there's a drag": [() => { view.pressed = "notes"; }, () => { view.pressed = null; }],
    "a dialog or our row menu is open": [() => { saved["emergence.over"] = { at: now, open: true }; }, () => { saved["emergence.over"] = { at: now, open: false }; }],
    "the sidebar is hidden": [() => { hidden = true; }, () => { hidden = false; }], "Spaces is folded": [() => { saved["sidebar.folds"] = { spaces: true }; }, () => { saved["sidebar.folds"] = {}; }] };
  for (const [name, [start, stop]] of Object.entries(REASONS)) test(`not while ${name}, when it arrives or just before it would open; then it works again`, async () => {
    start();
    point("shop");
    expect([booked(), cx.notified]).toEqual([[], 0]);
    stop();
    arrive("shop");
    await pass(399);
    start(); // no draw and no tick
    await pass(1);
    stop();
    await gone();
    await open();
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
    "the list scrolling (the 250 ms check)": () => { scroll = 12; tick(); },
    "the sidebar hiding (the 250 ms check)": () => { hidden = true; tick(); expect(cx.notified).toBe(0); hidden = false; },
  };
  for (const [name, send] of Object.entries(ONE)) for (const when of ["waiting", "open"]) test(`${when}: ${name}`, async () => {
    if (when === "open") await open();
    else { arrive("shop"); await pass(200); draw(); }
    cx.notified = 0;
    send();
    expect(view.hovered).toBe(null);
    if (!name.startsWith("the sidebar")) expect(cx.notified).toBe(1);
    await gone();
  });
  test("12 s after it opened, and not before", async () => {
    await open();
    await pass(11900);
    draw();
    expect([card() !== null, Boolean(watcher())]).toEqual([true, true]);
    await pass(100);
    await gone();
  });
  // What a draw finds: that draw leaves it out, and books the one timer that ends it.
  const FOUND = {
    "its space closes": ["checkout", () => { list = list.filter((s) => s.id !== "checkout"); }],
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
    cancels = false;
    arrive("shop");
    await pass(100);
    point("shop", false);
    arrive("shop"); // again, 100 ms later
    await pass(149); // the first would have read by now
    expect(execs).toEqual([]);
    await pass(1);
    expect(reads().length).toBe(1);
    await pass(249); // the first would have opened
    draw();
    expect(card()).toBe(null);
    await pass(1);
    draw();
    expect(card()).not.toBe(null);
    await pass(11950); // and the first wait's 12 s end, and this one's
    draw();
    expect(card()).not.toBe(null);
  });
  test("its answer isn't in, and the pointer leaves and comes back: one read, and it opens 400 ms after the new arrival", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(300);
    point("shop", false);
    arrive("shop");
    await pass(200);
    await answer();
    await pass(199);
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
    await pass(400);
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
    await pass(400);
    draw();
    expect(card()).not.toBe(null);
  });
});

describe("reads", () => {
  test("an answer is used for 10 s, by later hovers too; then it's read again", async () => {
    await open(); // its answer came 150 ms after the arrival
    point("shop", false);
    draw();
    await pass(9349); // 9.599 s old
    arrive("shop");
    await pass(400); // 9.999 s
    draw();
    expect([card() !== null, reads().length]).toEqual([true, 1]);
    point("shop", false);
    draw();
    await pass(1);
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(400);
    draw();
    expect([card(), reads().length]).toEqual([null, 2]); // never opened with the old one
    await answer();
    draw();
    expect(card()).not.toBe(null);
  });
  test("an answer that gets 10 s old between 150 ms and 400 ms is read again, and the card still opens", async () => {
    await open();
    point("shop", false);
    draw();
    await pass(9450); // 9.7 s old: 9.85 s when a read would start, 10.1 s when it would open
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
    list = Array.from({ length: 51 }, (_, i) => ({ ...list[2], id: `n${i}`, folder: `/r/${i}`, tabs: [] }));
    view.seen = new Set(list.map((s) => s.id));
    draw();
    for (const s of list) { arrive(s.id); await pass(150); point(s.id, false); draw(); }
    expect([view.answers.size, view.answers.has(key("/w/0")), view.answers.has(key("/w/1")), view.answers.has(key("/w/50"))]).toEqual([50, false, true, true]);
  });
  test("a failed read: no card, its tooltip comes back, and it isn't tried again for 10 s; a later answer takes the tooltip away", async () => {
    facts["/r/hotfix"] = { fail: true };
    arrive("hotfix");
    await pass(149);
    draw();
    expect(val(rowOf("hotfix"), "tooltip")).toBe(undefined);
    await pass(1);
    draw();
    expect([val(rowOf("hotfix"), "tooltip"), val(rowOf("checkout"), "tooltip"), watcher(), booked()]).toEqual([TIP.hotfix, undefined, undefined, []]);
    for (const ms of [0, 5000, 4999]) { await pass(ms); point("hotfix", false); arrive("hotfix"); expect([booked(), reads().length]).toEqual([[], 1]); }
    facts["/r/hotfix"] = {};
    await pass(1);
    const answer = shut("/r/hotfix");
    arrive("hotfix");
    await pass(400);
    draw();
    expect([reads().length, val(rowOf("hotfix"), "tooltip")]).toEqual([2, TIP.hotfix]); // until it's read again
    await answer();
    draw();
    expect([cardRow(), val(rowOf("hotfix"), "tooltip")]).toEqual(["space-hotfix", undefined]);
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
      expect(val(rowOf("checkout"), "tooltip")).toBe(fail ? TIP.checkout : undefined);
    }
  });
  test("the sidebar hidden with a read running: nothing opens or redraws, and the answer is kept", async () => {
    const answer = shut("/r/shop");
    arrive("shop");
    await pass(1000);
    hidden = true;
    cx.notified = 0;
    await answer(); // no draw and no tick
    expect([cx.notified, view.hovered, booked(), view.answers.size]).toEqual([0, null, [], 1]);
    hidden = false;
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
    await pass(549); // readHover gives up on it 400 ms into the read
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
  test("a read that fails at once frees its place", async () => {
    facts["/r/shop"] = { fail: true };
    const { exec } = stand.herdr;
    stand.herdr.exec = () => { throw new Error("no git"); };
    arrive("shop");
    await pass(150);
    expect([view.hovered, view.reading.size]).toEqual([null, 0]);
    stand.herdr.exec = exec;
    await open("checkout");
  });
  test("conflict checks: once for a pair of commits in a repo, each machine and repo has its own, and only 50 of those are kept", async () => {
    const same = { head: "h", behind: 2, merge: 1 }, checks = () => execs.filter((e) => e.args[0] === "merge-tree" && e.args.includes("--quiet")).map((e) => e.cwd);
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
  describe("while it's open, when its answer is 10 s old", () => {
    test("it's read again, once; new facts show and the 12 s don't start again", async () => {
      await open(); // 0.25 s after its answer
      facts["/r/shop"] = { subject: "newer" };
      await pass(9749);
      expect(reads().length).toBe(1);
      cx.notified = 0;
      await pass(1);
      expect([reads().length, cx.notified]).toEqual([2, 1]);
      draw();
      expect(card()).toContain("newer, 1h ago");
      await pass(2249);
      draw();
      expect([card() !== null, reads().length]).toEqual([true, 2]);
      await pass(1);
      await gone();
    });
    test("only once even when it opened with an answer nearly 10 s old", async () => {
      await open();
      point("shop", false);
      draw();
      await pass(9000);
      await open(); // 9.65 s old
      await pass(11999);
      expect(reads().length).toBe(2);
      draw();
      expect(card()).not.toBe(null);
    });
    test("the same facts ask for no redraw, and a failure keeps what's shown, with no tooltip until it closes", async () => {
      await open("checkout");
      const shown = card();
      cx.notified = 0;
      const last = reply([...READ, "log"], "/r/checkout").stdout;
      const { exec } = stand.herdr;
      stand.herdr.exec = async (...a) => { const r = await exec(...a); return a[1][READ.length] === "log" ? { ...r, stdout: last } : r; };
      await pass(9750);
      expect([reads().length, cx.notified]).toEqual([2, 0]);
      point("checkout", false);
      draw();
      view.answers.clear();
      await open("checkout");
      facts["/r/checkout"] = { fail: true };
      cx.notified = 0;
      await pass(9750);
      draw();
      expect([reads().length, cx.notified, card().slice(0, 3), val(rowOf("checkout"), "tooltip")]).toEqual([4, 0, shown.slice(0, 3), undefined]);
      point("checkout", false);
      draw();
      expect(val(rowOf("checkout"), "tooltip")).toBe(TIP.checkout);
    });
  });
});

describe("what's drawn", () => {
  const PROGRAM = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, tile: null, color: null };
  const join = (cwd, more = {}) => { const n = crew.length; crew = [...crew, { address: `a${n}`, pane: `pane${n}`, space: "shop", tab: "t-shop", status: "working", title: "✳ Add rate limits", program: PROGRAM, ...more }]; extra = [...extra, { pane: `pane${n}`, tab: "t-shop", cwd }]; };
  test("the card is 16 px past a 1 px trigger at the row's top right, and can't be clicked", async () => {
    await open();
    const holder = val(popup(), "content");
    expect([holder.calls.slice(0, 2), val(inside(holder)[0], "w")]).toEqual([[["div"], ["pl", 16]], 300]);
    expect(all(popup()).flatMap((e) => (e.calls ?? []).map(([k]) => k)).filter((k) => /^(on_|tooltip|hover|occlude|track_focus)/.test(k))).toEqual([]);
  });
  test("a working agent's task and icon replace the last commit, as they are at each draw, with no new read", async () => {
    await open();
    const { length } = execs, last = () => inside(inside(val(popup(), "content"))[0]).at(-1);
    join("/r/shop/src");
    draw();
    expect([card().at(-1), inside(last())[0].calls]).toEqual(["Add rate limits", [["svg", "icons/claude.svg"], ["size", 14], ["flex_none"], ["text_color", "foreground"]]]);
    crew = [{ ...crew[0], program: { ...PROGRAM, tile: "#111", color: "#eee" } }];
    draw();
    const tile = inside(last())[0];
    expect([val(tile, "size"), calls(tile, "flex_none").length, val(tile, "bg"), inside(tile)[0].calls]).toEqual([14, 1, "#111", [["svg", "icons/claude.svg"], ["size", 9], ["text_color", "#eee"]]]);
    crew = [{ ...crew[0], program: { ...PROGRAM, tint: false } }];
    draw();
    expect(["w", "h", "rounded"].map((k) => val(inside(last())[0], k)).concat(calls(inside(last())[0], "flex_none").length)).toEqual([14, 14, 5, 1]);
    crew = [{ ...crew[0], program: { ...PROGRAM, icon: null } }];
    draw();
    expect(inside(last())[0].calls[0]).toEqual(["svg", "mods/spaces-plus/bot.svg"]);
    list = list.map((s) => (s.id === "shop" ? { ...s, tabs: [{ ...s.tabs[0], name: "Limits", named: true }] } : s));
    draw();
    expect(card().at(-1)).toBe("Limits");
    saved["tabs.auto"] = { "t-shop": "Limits" };
    draw();
    expect(card().at(-1)).toBe("Add rate limits");
    crew = [{ ...crew[0], status: "idle" }];
    draw();
    expect([card().at(-1), execs.length]).toEqual(["last in /r/shop, 1h ago", length]);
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
    await pass(150);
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
      const [read, asked] = [execs.length, cx.notified];
      view.list.offset = () => { throw new Error("read the scroll"); };
      for (let i = 0; i < 240; i++) { at(now + 250); tick(); }
      draw();
      expect([timers, execs.length, cx.notified]).toEqual([[], read, asked]);
      view.list.offset = () => ({ x: 0, y: scroll });
    }
  });
});
