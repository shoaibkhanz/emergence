// Jump drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to see what ↵ on the new-worktree row asks Herdr
// for: its dialog creates a branch it's given at once.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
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
