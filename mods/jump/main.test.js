// Jump drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to see what ↵ on the new-worktree row asks Herdr
// for: its dialog creates a branch it's given at once.
import { test, expect, beforeEach } from "bun:test";
import { dirname, join } from "node:path";
import { stand, colors } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
import { rowKey } from "./lib.js";
const { default: Jump } = await import("./main.js");

const opened = [], space = { id: "s1", name: "app", folder: "/r/app", machine: null, tabs: [{ id: "t1", name: "app" }] };
let typed = "", submit = null;
beforeEach(() => {
  stand.input = { value: () => typed, focus() {}, set_selected_range() {}, on: (event, f) => { if (event === "submit") submit = f; } };
  stand.herdr = { agents: () => [], spaces: () => [space], panes: () => [{ tab: "t1", terminal: "x", cwd: "/r/app", branch: "main" }],
    focused: () => ({ tab: "t1" }), theme: () => colors, props: () => ({ overlay: "o" }), openOverlay: (o) => opened.push(o), home: () => "/home" };
});

function enter(text) {
  const view = new Jump(), cx = { timer: { after() {} }, spawn() {}, notify() {} };
  stand.said.length = opened.length = 0;
  typed = text;
  view.init({}, cx);
  view.wts = [{ path: "/r/app", key: "app", repo: "app", branch: "main", main: true, machine: null, at: 0 }];
  view.render(cx);
  submit({}, cx);
  return { said: stand.said.filter((s) => s.startsWith("New worktree")), asked: opened.map((o) => [o.mod, o.props.action, o.props.branch]) };
}

test("↵ on \"new\" opens Herdr's worktree dialog without a branch, so it asks for one; a name is still created as typed", () => {
  for (const text of ["new", "new worktree"]) expect({ text, ...enter(text) }).toEqual({ text, said: ["New worktree…"], asked: [["worktree", "new", null]] });
  expect(enter("fix-typo")).toEqual({ said: ["New worktree"], asked: [["worktree", "new", "fix-typo"]] });
});

test("a colon lists the prefixes; ↵ on one puts it in the box", () => {
  const set = [];
  stand.input.set_value = (v) => set.push(v);
  enter(":");
  expect(stand.said).toContain("s:");
  expect(stand.said).toContain("sessions");
  expect(set).toEqual(["s:"]);
});

test("s: searches as Jump does: s:new still opens Herdr's worktree dialog without a branch", () => {
  expect(enter("s:new")).toEqual({ said: ["New worktree…"], asked: [["worktree", "new", null]] });
  expect(enter("s:fix-typo")).toEqual({ said: ["New worktree"], asked: [["worktree", "new", "fix-typo"]] });
});

// ---- Keys: ctrl-r brings back the last search; ctrl-j/k move ----

const keyHandler = (el) => el.calls.find((c) => c[0] === "on_key_down")[1];
const ctrl = (key) => ({ key, keystroke: `ctrl-${key}`, modifiers: { control: true, platform: false, alt: false, shift: false, function: false } });
function open(text, saved) {
  const writes = [], set = [];
  stand.herdr = { ...stand.herdr, shared: (k) => (k === "jump.last" ? saved : undefined), setShared: (k, v) => writes.push([k, v]) };
  stand.input.set_value = (v) => { set.push(v); typed = v; };
  typed = text;
  const view = new Jump(), cx = { timer: { after() {} }, spawn() {}, notify() {}, stop_propagation() {} };
  view.init({}, cx);
  view.wts = [{ path: "/r/app", key: "app", repo: "app", branch: "main", main: true, machine: null, at: 0 }];
  return { view, el: view.render(cx), cx, set, last: () => writes.filter(([k]) => k === "jump.last") };
}

test("ctrl-r brings back the last search and its row", () => {
  const { view, el, cx, set } = open("", { query: "check", sel: "tab:t1" });
  keyHandler(el)(ctrl("r"), cx);
  expect(set).toEqual(["check"]);
  expect(view.sel).toBe("tab:t1");
});

test("ctrl-r with nothing saved does nothing", () => {
  const { el, cx, set } = open("", undefined);
  expect(() => keyHandler(el)(ctrl("r"), cx)).not.toThrow();
  expect(set).toEqual([]);
});

test("closing with a search saves it for ctrl-r; an empty box saves nothing", async () => {
  const typedOne = open("check");
  await typedOne.view.close();
  expect(typedOne.last()).toEqual([["jump.last", { query: "check", sel: null }]]);
  const empty = open("");
  await empty.view.close();
  expect(empty.last()).toEqual([]);
});

test("ctrl-j and ctrl-k move like ↓ and ↑ when they reach the window", () => {
  for (const key of ["j", "k"]) {
    const { view, el, cx } = open("");
    keyHandler(el)(ctrl(key), cx);
    expect(view.sel).not.toBe(null); // move() picked a row, as ↓/↑ do
  }
});

// ---- Opening it, with real Git (shared/hostile-repo.js) ----

// Opens Jump with a pane in `cwd` -> the worktrees it lists.
async function openedIn(cwd, exec) {
  const tasks = [], cx = { timer: { after() {} }, spawn: (f) => tasks.push(f(cx)), notify() {}, sleep: async () => {} }, view = new Jump();
  Object.assign(stand.herdr, { exec, panes: () => [{ tab: "t1", terminal: "x", cwd }] });
  view.init({}, cx);
  await Promise.all(tasks);
  return view.wts;
}

// Without the option, the dates read can crash Git on a Mac (after the failed download). So it's never run without it,
// even to see that it would run the download: Git's own refusal shows that the option is what stops it.
test("a repo's committed Git folder: with a pane in it, opening Jump runs none of its programs, as Git refuses to read its dates", async () => {
  const careful = (kit, exec) => openedIn(kit, async (cmd, args, o) => {
    if (args.includes("for-each-ref") && !(args[0] === "-c" && args[1] === "safe.bareRepository=explicit")) throw new Error("not run: it can crash Git");
    return exec(cmd, args, o);
  });
  for (const ssh of [false, true]) expect(await programsRun(careful, false, ssh)).toEqual({ ran: [], refused: ["for-each-ref"] });
}, 30000);

test("an ordinary repo's worktrees keep their dates; a real bare repo's worktrees are still listed, without dates", async () => {
  let ordinary, bare, at;
  await programsRun(async (kit, exec) => {
    const clone = dirname(kit), home = join(dirname(clone), "home"), git = (cwd, ...args) => exec("git", args, { cwd });
    await git(clone, "worktree", "add", "-q", "-b", "wt", join(home, "wt"));
    await git(clone, "clone", "-q", "--bare", clone, join(home, "app.git"));
    for (const b of ["main", "wt"]) await git(join(home, "app.git"), "worktree", "add", "-q", join(home, `bare-${b}`), b);
    at = Number((await git(clone, "log", "-1", "--format=%ct")).stdout) * 1000;
    ordinary = await openedIn(clone, exec);
    bare = await openedIn(join(home, "app.git"), exec);
  });
  const shown = (wts) => wts.map((w) => [w.branch, w.at]);
  expect(at).toBeGreaterThan(0);
  expect(shown(ordinary)).toEqual([["main", at], ["wt", at]]);
  expect(shown(bare)).toEqual([["main", 0], ["wt", 0]]);
}, 30000);

test("opening Jump ticks its welcome card, once", () => {
  const saved = {}, wrote = [];
  Object.assign(stand.herdr, { shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; wrote.push(k); } });
  const cx = { timer: { after() {} }, spawn() {}, notify() {} };
  new Jump().init({}, cx);
  new Jump().init({}, cx);
  expect(wrote.filter((k) => k.startsWith("welcome."))).toEqual(["welcome.tried.jump"]);
});

// ---- Review fixes ----

test("↵ on a listed prefix and ctrl-r leave the cursor at the end, so typing goes after s:", () => {
  const ranges = [];
  const { el, cx, view } = open(":", { query: "check", sel: null });
  stand.input.set_selected_range = (r) => ranges.push(r);
  view.go(view.list().rows[0], cx);
  keyHandler(el)(ctrl("r"), cx);
  expect(ranges).toEqual([{ start: 2, end: 2 }, { start: 5, end: 5 }]);
});

test("ctrl-j and ctrl-k go opposite ways, and one press that arrives twice (key and keys.json command) moves once", () => {
  const two = { ...space, tabs: [{ id: "t1", name: "app" }, { id: "t2", name: "api" }] };
  stand.herdr.spaces = () => [two];
  stand.herdr.panes = () => [{ tab: "t1", terminal: "x", cwd: "/r/app", branch: "main" }, { tab: "t2", terminal: "y", cwd: "/r/app", branch: "main" }];
  const { view, el, cx } = open("");
  const keys = () => view.list().rows.map((r) => rowKey(r));
  const start = view.list().rows[view.list().pick];
  keyHandler(el)(ctrl("j"), cx);
  const down = view.sel;
  view.command("down", cx); // the same press, through keys.json "mod:jump"
  expect(view.sel).toBe(down);
  expect(keys().indexOf(down)).not.toBe(keys().indexOf(rowKey(start)));
  keyHandler(el)(ctrl("k"), cx);
  expect(view.sel).toBe(rowKey(start));
});

test("the hint row names what : shows: all prefixes", () => {
  open("");
  expect(stand.said).toContain("all prefixes");
});
