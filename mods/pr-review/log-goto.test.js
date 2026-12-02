// Go to belongs to the worktree it was asked in: a pane that moves, or openLog, ends its note and its search and
// resets the box. Load more from its note picks the commit once it's listed. Stand-in Git.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, hold, begin, end } from "./changes-setup.js";
import { byId, words } from "../sidebar-setup.js";
import { draw } from "./tabs-setup.js";
import { goLog, logRuns, pick, press, show, ID } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const FOUND = `abcd${"0".repeat(36)}`;
const resolve = ({ args }) => (args.at(-1) === "abcd^{commit}" ? { code: 0, stdout: `${FOUND}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
const note = () => words(byId(draw(), "log-missing"))[0] ?? null;

async function missing() {
  await goLog();
  w.logGit = { resolve };
  await pick("log");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  expect(note()).toBe("That commit isn't in this list.");
}

test("the pane moves to another repo: Go to's note ends and the box shows that repo's text", async () => {
  await missing();
  w.cwd = "/r/other";
  await show(); await show();
  expect([view.changesPane.cur.id.repo, note(), view.logUi.query.value(), view.logUi.goto]).toEqual(["/r/other", null, "", null]);
});

test("openLog ends Go to's note and empties the box", async () => {
  await missing();
  view.openLog({ id: { repo: "/r/shop", machine: null } }, { ref: null, oid: null }, cx);
  await show();
  expect([note(), view.logUi.query.value(), view.logUi.goto]).toEqual([null, "", null]);
});

test("a search that's waiting when the pane moves never runs", async () => {
  await goLog();
  const slow = hold();
  w.logGit = { resolve };
  await pick("log");
  w.logHold = (name) => (name === "log" ? slow : undefined);
  await press("pr-refresh");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  w.cwd = "/r/other";
  await show();
  w.logHold = null;
  slow.answer();
  await show(); await show();
  expect([logRuns().filter(({ args }) => args.at(-1) === "abcd^{commit}").length, view.logUi.find, note()]).toEqual([0, null, null]);
});

test("Go to's commit is scrolled to once it's listed and picked, after the read, never by a draw", async () => {
  await goLog();
  const at = ID(2).slice(0, 7);
  w.logGit = { resolve: ({ args }) => (args.at(-1) === `${at}^{commit}` ? { code: 0, stdout: `${ID(2)}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" }) };
  await pick("log");
  const scrolled = [], changed = [], list = view.logList;
  let drawing = false;
  view.logUi.scroll = { scroll_to_item: (i) => scrolled.push([i, drawing]) };
  view.logList = function (...args) {
    const was = JSON.stringify(this.logUi);
    drawing = true;
    try { return list.apply(this, args); } finally { drawing = false; if (JSON.stringify(this.logUi) !== was) changed.push(was); }
  };
  view.setLog({ filter: { ...view.log.filter, text: "c" } }, cx);
  await show();
  view.logUi.query.set_value(at);
  await press("log-goto");
  expect([view.log.picked, scrolled, changed, view.logUi.reveal, view.log.filter.text]).toEqual([ID(2), [[1, false]], [], null, ""]);
});
