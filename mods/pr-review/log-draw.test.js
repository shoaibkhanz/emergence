// What the Git log's tab draws: its rows and tree, and each state. Through the real init() and render(), with stand-in
// Git (log-live-setup.js). Every draw refuses notify(), new boxes and handles, handlers in rows, and Herdr's functions in
// rows (the stand-ins and drawingCx), so each of these also checks that.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, failed, hold, begin, end } from "./changes-setup.js";
import { stand, colors } from "../stand-ins.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { draw } from "./tabs-setup.js";
import { ID, commits, record, status, goLog, show, press, pick } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const AT = "2026-12-01T10:00:00Z"; // two hours before the tests' now
// One commit as `git log -z` prints it: [oid, parents, refs, subject, author, at, co-authors].
const commit = ([oid, parents = [], refs = "", subject = "s", author = "ann", at = AT, co = ""]) => `${[oid, parents.join(" "), author, at, at, refs, co, subject].join("\0")}\0`;
const maxOf = (args) => Number(args.find((arg) => arg.startsWith("--max-count=")).slice(12));
async function open(git = {}, more = {}) { await goLog(more); w.logGit = git; await pick("log"); }
const list = () => byId(draw(), "log-rows");
const rows = () => inside(list());
// tree, subject, labels, author, age: a wide row draws the labels first; a tall one, the subject and age over the rest.
const parts = (row) => {
  const [tree, ...rest] = inside(row);
  if (rest.length > 1) { const [labels, subject, author, age] = rest; return [tree, subject, labels, author, age]; }
  const [[subject, age], [labels, author]] = inside(rest[0]).map(inside);
  return [tree, subject, labels, author, age];
};
const layers = (row) => inside(parts(row)[0]).map((layer) => inside(layer)[0].calls[0]); // ["paint_path", path, color]
const body = () => inside(inside(byId(draw(), "pr-review"))[1]);
const says = () => body().flatMap(words);
const tips = (el) => all(el).flatMap((e) => calls(e, "tooltip").map(([, tip]) => tip));

test("10,000 commits with 30 on screen: only those 30 are drawn, each with a key, and drawn twice they're the same", async () => {
  await open({ log: ({ args }) => commits(Math.min(10001, maxOf(args))) });
  view.setLog({ limit: 10000 }, cx);
  await show();
  stand.visible = { start: 5000, end: 5030 };
  const drawn = rows(), keys = list().calls[0][3];
  expect([view.log.data.rows.length, keys.length, new Set(keys).size, drawn.length, words(drawn[0])[0]]).toEqual([10000, 10000, 10000, 30, "c5001"]);
  expect(JSON.stringify(rows().map(words))).toBe(JSON.stringify(drawn.map(words)));
  expect(says()).toContain("The log stops at 10,000 commits.");
  expect(says()).not.toContain("Load 1,000 more");
});

test("the tree comes from the read's lanes: drawing never works them out again", async () => {
  await open();
  view.log.data.lanes = view.log.data.lanes.map(() => ({ at: 2, pieces: [["all", 5, 5]], more: false }));
  const [line, dot] = layers(rows()[0]);
  expect([line[1].ops, dot[1].ops[0]]).toEqual([[["move_to", 81, 0], ["line_to", 81, 34]], ["move_to", 42.5, 17]]); // lane 5 at 11 + 5 × 14; the dot at lane 2
});

test("a range drawn away from the first row: each row has its own lane", async () => {
  await open();
  view.log.data.lanes = view.log.data.lanes.map((_, i) => ({ at: i, pieces: [], more: false }));
  stand.visible = { start: 1, end: 3 };
  expect(rows().map((row) => layers(row).at(-1)[1].ops[0])).toEqual([["move_to", 11 + 14 + 3.5, 17], ["move_to", 11 + 28 + 3.5, 17]]);
});

test("agents and panes are read once a draw, before the list; a worktree on screen has its agent's state", async () => {
  await open({ status: status(2) }, { agents: [{ address: "a1", pane: "p1", status: "working" }], panes: [{ pane: "p1", cwd: "/r/shop/src" }] });
  const read = { agents: 0, panes: 0 }, was = { ...stand.herdr };
  for (const name of ["agents", "panes"]) stand.herdr[name] = () => { read[name]++; return was[name](); };
  const wip = rows()[0];
  const marks = all(parts(wip)[2]).filter((e) => e.calls?.[0][1] === "mods/workspace-chrome/spinner.svg");
  expect([read, words(wip).slice(0, 2), marks.length]).toEqual([{ agents: 1, panes: 1 }, ["main", "Uncommitted changes, 2 files"], 1]);
});

// Lines are 1.5 px, lanes 14 px apart from 11 px, rows 34 px: a branch off main, merged back, and an uncommitted row.
const SHAPES = [[ID(1), [ID(2), ID(3)], "HEAD -> refs/heads/main", "Merge feat"], [ID(3), [ID(2)], "refs/heads/feat", "On feat"], [ID(2), [], "", "First"]];
test("main is the first lane, a merge is a ring with a muted subject, and uncommitted lines are dashed", async () => {
  await open({ log: () => SHAPES.map(commit).join(""), status: status(1, ID(3)), list: ({ cwd }) => record(cwd, `HEAD ${ID(3)}`, "branch refs/heads/feat"),
    "symbolic-ref": "refs/remotes/origin/main\n", resolve: ({ args }) => ({ code: 0, stdout: `${args.at(-1) === "refs/remotes/origin/main^{commit}" ? ID(1) : ""}\n`, stderr: "" }) });
  const [merge, wip, feat] = rows();
  expect([view.log.data.rows.map(({ oid }) => oid), view.log.data.mainTip]).toEqual([[ID(1), `wip:/r/shop`, ID(3), ID(2)], ID(1)]);
  const ring = layers(merge).at(-1)[1], fill = layers(feat).at(-1)[1], dashed = layers(wip).filter(([, path]) => path.dash);
  expect([ring.stroke, ring.fill, ring.ops[0], fill.fill, calls(parts(merge)[1], "text_color").at(-1)[1]]).toEqual([1.5, undefined, ["move_to", 14.5, 17], true, colors.muted]);
  expect(dashed.map(([, path]) => path.stroke)).toEqual([1.5, 1.5]); // its line down, and its ring
  expect(layers(wip).flatMap(([, path]) => path.ops).filter(([op]) => op === "line_to")).toContainEqual(["line_to", 25, 34]);
});

// Local main has a commit origin/main doesn't: lane 0 starts from it. With no local main listed, from origin/main.
test.each([["HEAD -> refs/heads/main", ID(1), 0], ["HEAD", ID(2), 1]])("lane 0 starts from local main, else origin/main; the base for behind stays origin/main (%s)", async (refs, tip, first) => {
  const log = [[ID(1), [ID(2)], refs, "Not pushed yet"], [ID(2), [ID(3)], "refs/remotes/origin/main", "Pushed"], [ID(3), [], "", "First"]];
  await open({ log: () => log.map(commit).join(""), "symbolic-ref": "refs/remotes/origin/main\n",
    resolve: ({ args }) => ({ code: 0, stdout: `${args.at(-1) === "refs/remotes/origin/main^{commit}" ? ID(2) : ""}\n`, stderr: "" }) });
  expect([view.log.data.mainTip, view.log.data.base.oid, view.log.data.lanes.map(({ at }) => at)]).toEqual([tip, ID(2), [first, 0, 0]]);
});

test("the eighth place is dimmed, and stands for every lane after it", async () => {
  const tips = Array.from({ length: 10 }, (_, i) => [ID(100 + i), [ID(1)], `refs/heads/b${i}`, `b${i}`]);
  await open({ log: () => [...tips, [ID(1), [], "HEAD -> refs/heads/main"]].map(commit).join("") });
  const last = rows().at(-1), colorsOf = layers(last).map(([, , color]) => color);
  expect(colorsOf.some((color) => color.length === 9 && color.endsWith("73"))).toBe(true);
  expect(Math.max(...layers(rows()[9]).flatMap(([, path]) => path.ops.map(([, x]) => x).filter(Number.isFinite)))).toBe(11 + 7 * 14 + 3.5); // b9's dot, at the eighth place
});

test.each([["rows", "Lines aren't drawn for this many commits."], ["parents", "Lines aren't drawn for this many commits."], ["none", null]])(
  "past a line limit (%s) it says so; any filter but Branch only shows dots, saying nothing", async (plain, said) => {
    await open();
    view.log.data.plain = said && plain;
    expect(says().includes(said)).toBe(Boolean(said));
    view.setLog({ filter: { ...view.log.filter, author: "ann" } }, cx);
    await show();
    expect([view.log.data.plain, says().includes("Lines aren't drawn for this many commits.")]).toEqual([null, false]);
  });

const CUT = 300, BOX = String.fromCharCode(1), LS = String.fromCharCode(0x2028);
test("subjects, names and paths are one line: cut first, then control characters and U+2028 written out; a bad date has no age", async () => {
  const subject = `${"s".repeat(CUT - 1)}${BOX}${BOX}tail`, author = `Ann${LS}Lee\n`;
  await open({ log: () => [[ID(1), [], "HEAD -> refs/heads/main", subject, author, "not a date"], [ID(2), [], "", `a${LS}b`, "bo", AT]].map(commit).join("") });
  const [bad, good] = rows();
  expect(words(bad)).toEqual(["main", `${"s".repeat(CUT - 1)}\\u0001…`, "Ann\\u2028Lee\\n", ""]);
  expect(words(good)).toEqual(["a\\u2028b", "bo", "2h"]);
  expect(tips(bad)[0].split("\n")[0]).toBe(`${"s".repeat(CUT - 1)}\\u0001…`);
});

test("labels never hide the subject completely, and a commit with an agent has the bot mark", async () => {
  await open({ log: () => commit([ID(1), [], "HEAD -> refs/heads/main, refs/heads/a, refs/heads/b, tag: refs/tags/v1", "s", "ann", AT, "Claude <c@x>"]) });
  const [tree, subject, labels, author] = parts(rows()[0]);
  expect([val(subject, "min_w"), val(labels, "min_w"), calls(labels, "overflow_hidden").length, val(tree, "w")]).toEqual([521, 0, 1, 22]);
  expect([words(labels), all(author).some((e) => e.calls?.[0][1] === "mods/pr-review/bot.svg")]).toEqual([["main", "a", "b", "+1"], true]);
});

// A row's text room is its width less the tree (22 px for one lane), 12 px at the right, four 8 px gaps, the author's
// 62 and the age's 28: 1,400 → 1,242. The subject keeps half of it, and never under 120 px. Under 480 the message has a
// line to itself, and the labels' room is the row's less the tree, 12, two gaps and the author's 106: 370 → 212.
const MANY = "HEAD -> refs/heads/main, refs/heads/a, refs/heads/b, tag: refs/tags/v1";
const chips = (labels) => inside(labels).map((chip) => ({ text: words(chip)[0], cap: val(inside(chip).find((e) => calls(e, "max_w").length), "max_w") ?? null, tip: val(chip, "tooltip") }));
test.each([[1400, ["main", "a", "b", "+1", "s", "ann", "2h"], 621, [160, 160, 160, 160]], [370, ["s", "2h", "main", "a", "b", "+1", "ann"], 0, [160, 160, 160, 160]]])(
  "at %d px a row draws its subject, the labels that fit, author and age, as its width has them", async (width, drawn, floor, caps) => {
    await open({ log: () => commit([ID(1), [], MANY]) });
    Object.assign(view, { width });
    const row = rows()[0], [, subject, labels] = parts(row);
    expect([words(row), val(subject, "min_w"), chips(labels).map(({ cap }) => cap)]).toEqual([drawn, floor, caps]);
    expect(chips(labels).at(-1).tip).toBe("v1");
  });

test("in a narrow row a long label list ends in +N, whose tooltip lists the rest written out, and the last label that fits shrinks", async () => {
  const names = ["first-long-branch-name-here-for-sure", "b\u0001", "c", "d", "e", "f"];
  await open({ log: () => commit([ID(1), [], `HEAD -> refs/heads/main, ${names.map((n) => `refs/heads/${n}`).join(", ")}`]) });
  Object.assign(view, { width: 370 });
  expect(chips(parts(rows()[0])[2]).map(({ text }) => text)).toEqual(["main", names[0], "+5"]);
  expect(chips(parts(rows()[0])[2]).at(-1).tip).toBe(["b\\u0001", "c", "d", "e", "f"].join("\n"));
  Object.assign(view, { width: 600 }); // text room 442: the subject keeps 221, main takes 55 of the rest, then the long name shrinks
  const shrunk = chips(parts(rows()[0])[2]);
  expect(shrunk.map(({ text, cap }) => [text, cap])).toEqual([["main", 27], [names[0], 104], ["+5", 14]]);
});

test("at 370 px with five lanes, as in the demo, a row has its subject on a line of its own, and its branch under it", async () => {
  await open({ status: status(2) }, { agents: [{ address: "a1", pane: "p1", status: "working" }], panes: [{ pane: "p1", cwd: "/r/shop/src" }] });
  Object.assign(view, { width: 370 });
  view.log.data.lanes = view.log.data.lanes.map(() => ({ at: 4, pieces: [], more: false })); // the tree is 78 px
  const [wip, top] = rows();
  expect([words(wip), val(parts(wip)[1], "min_w"), chips(parts(wip)[2]).map(({ tip }) => tip)]).toEqual([["Uncommitted changes, 2 files", "", "main", ""], 0, ["main\nChecked out in /r/shop"]]);
  expect([words(parts(top)[2]), val(top, "h"), list().calls[0][2]]).toEqual([["main"], 52, 52]);
});

test("a row's width is the panel's, less the file column beside it from 1,100 while a commit is picked, or the window's less the list and the details beside the log", async () => {
  await open();
  Object.assign(view, { width: 370 });
  expect(view.logRowWidth()).toBe(368);
  Object.assign(view, { width: 1147 });
  expect(view.logRowWidth()).toBe(1145); // nothing picked: no file column
  view.logOpened(ID(1), cx);
  await show();
  expect(view.logRowWidth()).toBe(440); // the file column takes the rest, up to 840
  Object.assign(view, { width: 1500 });
  expect(view.logRowWidth()).toBe(1500 - 2 - 840);
  Object.assign(view, { width: 1099 });
  expect(view.logRowWidth()).toBe(1097); // the details are under the log
  Object.assign(view, { panel: false, W: 900 });
  expect(view.logRowWidth()).toBe(900 - 2 - 225);
  Object.assign(view, { W: 700 });
  expect(view.logRowWidth()).toBe(698);
});

test("fitLabels: labels that fit are given back as they are; with no room for even +N, none are drawn", async () => {
  const { fitLabels } = await import("./log-draw.js");
  const labels = [{ icon: "tag", text: "v1", strong: false, state: null, title: "refs/tags/v1" }];
  expect([fitLabels(labels, 1000)[0] === labels[0], fitLabels(labels, 20), fitLabels([], 0)]).toEqual([true, [], []]);
});

const DARK = new Proxy({},{ get: (_t, k) => (k === "background" ? "#0b0b0c" : "#808080") });
const LIGHT = new Proxy({}, { get: (_t, k) => ({ background: "#ffffff", foreground: "#111111", ansi4: "#2222aa", ansi5: "#aa22aa", ansi6: "#22aaaa" })[k] ?? "#808080" });
test.each([[280, DARK, "#d6d6da"], [360, LIGHT, "#111111"], [640, DARK, "#d6d6da"], [1400, LIGHT, "#111111"]])(
  "at %d px, the lanes take the theme's colours", async (width, theme, first) => {
    await open();
    Object.assign(view, { width });
    stand.herdr.theme = () => theme;
    expect(layers(rows()[0]).at(-1)[2]).toBe(first);
  });

// ---- states ----

test("nothing focused, and not a repo", async () => {
  await goLog({ cwd: null });
  await pick("log");
  expect(says()).toEqual(["Focus a terminal in a git repository to see its log."]);
  await goLog({ git: { "rev-parse": () => failed("fatal: not a git repository") } });
  await pick("log");
  expect(says()).toEqual(["This folder isn't a git repository."]);
});

test("first load, no commits, and no matches with Clear filters", async () => {
  await goLog();
  const slow = hold();
  w.logHold = (name) => (name === "list" ? slow : undefined);
  await pick("log");
  expect(says()).toEqual(["Loading the log…"]);
  w.logHold = undefined;
  w.logGit = { head: { code: 1, stdout: "", stderr: "" }, log: "" };
  slow.answer();
  await show();
  expect(says().slice(-1)).toEqual(["This repository has no commits yet."]);
  view.setLog({ filter: { ...view.log.filter, author: "zz" } }, cx);
  await show();
  expect(says().slice(-2)).toEqual(["No commits match these filters.", "Clear filters"]);
  w.logGit = {};
  await press("log-clear-all");
  expect([view.log.filter.author, view.log.data.rows.length]).toEqual([null, 3]);
});

test("an error with no rows offers Try again; with rows, they stay under the error", async () => {
  await open({ log: failed("fatal: bad log") });
  expect(says()).toEqual(["fatal: bad log", "Try again"]);
  w.logGit = {};
  await press("log-retry");
  w.logGit = { log: failed("fatal: worse") };
  view.setLog({ filter: { ...view.log.filter, author: "x" } }, cx);
  await show();
  expect([words(byId(draw(), "log-error")), rows().length]).toEqual([["fatal: worse", "Try again"], 3]);
});

test("unknown worktrees are counted, with their paths; one of them is never shown as clean", async () => {
  await open({ list: ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/odd", `HEAD ${ID(1)}`, "detached"),
    status: ({ path }) => (path === "/r/odd" ? failed("no") : status()) });
  const note = byId(draw(), "log-unknown");
  expect([words(note), val(note, "tooltip")]).toEqual([["Couldn't check 1 worktree"], "/r/odd\nCommits only on their detached HEADs may be missing."]);
  await press("log-filter-branch");
  expect(words(byId(draw(), "log-menu")).filter((x) => x !== "")).toEqual(["Worktrees", "shop", "main · No changes", "Branches", "main",
    "Pull requests", "#7 Fix the tax", "No branch here is at its head commit", "#8 Add a search", "No branch here is at its head commit"]); // the stand-in forge's two, at no commit here
});

test("a look that fails says the worktrees couldn't be checked, and the log still reads", async () => {
  await open({ list: failed("fatal: no list") });
  expect([words(byId(draw(), "log-unknown")), val(byId(draw(), "log-unknown"), "tooltip"), rows().length]).toEqual([["Couldn't check worktrees"], "fatal: no list", 3]);
});

test("the agent filter's stop is said, and so is a long log's", async () => {
  await open({ log: ({ args }) => commits(Math.min(1001, maxOf(args))) });
  view.log.data.stopped = true;
  expect(says()).toEqual(expect.arrayContaining(["Searched the newest 10,000 commits. There are more.", "Load 1,000 more"]));
});

test("with no forge, the log works and never mentions one", async () => {
  await open({}, { gh: { "repo view": new Error("no known GitHub host") } });
  expect([rows().length, says().some((x) => /GitHub|GitLab/.test(x))]).toEqual([3, false]);
});
