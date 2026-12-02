// File names from Git or a forge, drawn by diff-view.js (the file tree and a file's header): each control character,
// line separator and bidi control is written out, in the Git log's details, Changes' diff and a pull request's files.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, ok, listed, begin, end } from "./changes-setup.js";
import * as changes from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { draw, go, press } from "./tabs-setup.js";
import { ID, goLog, show, pick } from "./log-live-setup.js";

beforeEach(begin);
afterEach(end);

const C = (code) => String.fromCharCode(code), RLO = C(0x202e), LS = C(0x2028), ESC = C(0x1b);
const RAW = new RegExp(`[${ESC}${RLO}${LS}]`);
const out = (code) => `${C(92)}u${code.toString(16).padStart(4, "0")}`; // as it's written out: a backslash, u, 4 hex digits
// Git's quoting of a name: every byte under a space or over "~" as a backslash and three octal digits.
const q = (name) => `"${[...new TextEncoder().encode(name)].map((b) => (b < 0x20 || b > 0x7e ? `${C(92)}${b.toString(8).padStart(3, "0")}` : C(b))).join("")}"`;
const added = (name) => `diff --git ${q(`a/${name}`)} ${q(`b/${name}`)}\nnew file mode 100644\n--- /dev/null\n+++ ${q(`b/${name}`)}\n@@ -0,0 +1 @@\n+x\n`;
const renamed = (from, to) => `diff --git ${q(`a/${from}`)} ${q(`b/${to}`)}\nsimilarity index 90%\nrename from ${q(from)}\nrename to ${q(to)}\n`
  + `--- ${q(`a/${from}`)}\n+++ ${q(`b/${to}`)}\n@@ -1 +1 @@\n-x\n+y\n`;
// The review's three names, a folder with one, and a renamed file (first in the tree, so its header shows) from one.
const PATCH = renamed(`z${RLO}old.js`, `a${LS}moved.js`) + [`readme${RLO}exe.txt`, `b${ESC}[2Jfake.js`, `c${LS}line.js`, `d${ESC}ir/x.js`].map(added).join("");
const OUT = [`a${out(0x2028)}moved.js`, `from z${out(0x202e)}old.js`, `readme${out(0x202e)}exe.txt`, `b${out(0x1b)}[2Jfake.js`, `c${out(0x2028)}line.js`, `d${out(0x1b)}ir`];
const tips = (el) => all(el).flatMap((e) => calls(e, "tooltip").map(([, tip]) => tip));
const raw = (el) => [...words(el), ...tips(el)].filter((text) => typeof text === "string" && RAW.test(text));

test("the Git log's details: the file tree (folders, files and their tooltips) and the file's header write names out", async () => {
  await goLog();
  w.logGit = { diff: PATCH };
  await pick("log");
  val(byId(draw(), "log-rows"), "on_item_click")(ID(2), cx);
  await show();
  const moved = all(byId(draw(), "files")).find((e) => calls(e, "tooltip").some(([, tip]) => [`a${LS}moved.js`, `a${out(0x2028)}moved.js`].includes(tip)));
  val(moved, "on_click")({}, cx); // the renamed file's header
  await show();
  const box = byId(draw(), "log-detail");
  expect(raw(box)).toEqual([]);
  expect(OUT.filter((name) => !words(box).includes(name))).toEqual([]);
  expect(tips(box)).toEqual(expect.arrayContaining([`readme${out(0x202e)}exe.txt`, `d${out(0x1b)}ir/x.js`]));
});

test("Changes' diff: the picked file's header writes its name out", async () => {
  const name = `c${LS}line.js`;
  const modified = `diff --git ${q(`a/${name}`)} ${q(`b/${name}`)}\n--- ${q(`a/${name}`)}\n+++ ${q(`b/${name}`)}\n@@ -1 +1 @@\n-x\n+y\n`;
  await changes.open({ git: { status: () => ok(listed([".M", name])), diff: () => ok(modified) } });
  await changes.pick(name);
  const outside = (el) => (val(el, "id") === "changes-files" ? [] : [el, ...inside(el).flatMap(outside)]); // Changes' own list isn't diff-view.js's
  const said = outside(changes.draw()).filter((e) => typeof e === "string");
  expect([said.includes(`c${out(0x2028)}line.js`), said.filter((text) => RAW.test(text))]).toEqual([true, []]);
});

test("a pull request's file tree writes its folders' and files' names out, and its tooltips", async () => {
  await go({ gh: { "pr diff": PATCH } });
  await press("rail-1");
  const tree = byId(draw(), "files");
  expect(raw(tree)).toEqual([]);
  expect(OUT.filter((name) => !name.startsWith("from ")).filter((name) => !words(tree).includes(name))).toEqual([]);
  expect(view.cur.diffs.get(7).files.map(({ path }) => RAW.test(path))).toEqual([true, true, true, true, true]); // kept as Git gave them
});
