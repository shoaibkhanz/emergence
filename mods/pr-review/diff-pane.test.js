// diffPane (diff-view.js): a diff pane's own state, inheriting the view's methods. Over stand-ins for Herdr.
import { test, expect, beforeEach } from "bun:test";
import { stand } from "../stand-ins.js";
const { diffPane } = await import("./diff-view.js");

const START = { cur: null, finding: false, findHit: null, findMemo: null, findEvery: false, inFind: false, typing: false, marks: null, hx: 0,
  codeW: undefined, diffW: undefined, diffH: undefined, bar: null, reveal: false, dragging: false, narrow: false, railOpen: false };
// A view with its own values for every field a pane starts, and a jump() that says whose it was.
const makeView = () => {
  const jumps = [];
  return { jumps, ...Object.fromEntries(Object.keys(START).map((k) => [k, `the view's ${k}`])), findQ: "the view's", treeScroll: "the view's",
    jump(by) { jumps.push([this, by]); }, line: () => "the view's line" };
};
const fields = (p) => Object.fromEntries(Object.keys(START).map((k) => [k, Object.hasOwn(p, k) ? p[k] : "inherited"]));

beforeEach(() => { stand.input = null; });

test("diffPane with nothing more: inherits the view's methods, with its own copy of every field they write, its own find box and file list", () => {
  const view = makeView(), p = diffPane(view);
  expect([Object.getPrototypeOf(p) === view, fields(p), stand.inputOptions, p.line(), typeof p.findQ.type, typeof p.treeScroll.scroll_to_item])
    .toEqual([true, START, { placeholder: "Find in this file" }, "the view's line", "function", "function"]);
});

test("diffPane: its find box finds as you type, and steps on submit, on the pane", () => {
  const view = makeView(), p = diffPane(view);
  p.findQ.type("x");
  p.findQ.submit();
  expect(view.jumps.map(([on, by]) => [on === p, by])).toEqual([[true, 0], [true, 1]]);
});

test("diffPane with more: the caller's fields and methods win over the pane's and the view's, and what's given isn't changed", () => {
  const view = makeView(), own = { narrow: true, finding: true, canExpand: () => false, line: () => "its own line", states: new Map() };
  const given = { ...own }, p = diffPane(view, own);
  expect([p.narrow, p.finding, p.canExpand(), p.line(), p.states === own.states, p.hx, p.cur, own]).toEqual([true, true, false, "its own line", true, 0, null, given]);
});

test("diffPane: two panes share nothing, with each other or the view", () => {
  const view = makeView(), a = diffPane(view), b = diffPane(view);
  a.finding = true;
  a.hx = 40;
  a.marks = [1];
  expect([a.findQ === b.findQ, a.treeScroll === b.treeScroll, b.finding, b.hx, b.marks, view.finding, view.hx]).toEqual([false, false, false, 0, null, "the view's finding", "the view's hx"]);
  b.findQ.type("y");
  expect(view.jumps.map(([on, by]) => [on === b, on === a, by])).toEqual([[true, false, 0]]);
});

test("diffPane: focus and blur on its find box change the pane's typing and inFind, never the view's", () => {
  const handlers = {};
  stand.input = { on: (event, fn) => { handlers[event] = fn; return true; } };
  const view = makeView(), p = diffPane(view), seen = () => [p.typing, p.inFind, view.typing, view.inFind];
  handlers.focus({}, {});
  const focused = seen();
  handlers.blur({}, {});
  expect([focused, seen()]).toEqual([[true, true, "the view's typing", "the view's inFind"], [false, false, "the view's typing", "the view's inFind"]]);
});
