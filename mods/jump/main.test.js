// Jump drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to see what ↵ on the new-worktree row asks Herdr
// for: its dialog creates a branch it's given at once.
import { test, expect, beforeEach } from "bun:test";
import { dirname, join } from "node:path";
import { stand, colors } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
const { default: Jump } = await import("./main.js");

const opened = [], space = { id: "s1", name: "app", folder: "/r/app", machine: null, tabs: [{ id: "t1", name: "app" }] };
let typed = "", submit = null;
beforeEach(() => {
  stand.input = { value: () => typed, focus() {}, on: (event, f) => { if (event === "submit") submit = f; } };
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

// ---- Opening it, with real Git (shared/hostile-repo.js) ----

// Opens Jump with a pane in `cwd` -> the worktrees it lists.
async function openedIn(cwd, exec) {
  const tasks = [], cx = { timer: { after() {} }, spawn: (f) => tasks.push(f(cx)), notify() {}, sleep: async () => {} }, view = new Jump();
  Object.assign(stand.herdr, { exec, panes: () => [{ tab: "t1", terminal: "x", cwd }] });
  view.init({}, cx);
  await Promise.all(tasks);
  return view.wts;
}

test("a repo's committed Git folder: opening Jump with a pane in it runs none of its programs", async () => {
  for (const ssh of [false, true]) {
    expect(await programsRun(openedIn, true, ssh)).toEqual(["for-each-ref"]); // it would, without the option
    expect(await programsRun(openedIn, false, ssh)).toEqual([]);
  }
}, 30000);

test("an ordinary repo's worktrees keep their dates; a real bare repo's branches are still listed, without dates", async () => {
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
