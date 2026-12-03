// Hostile subjects, names, branches, paths and errors in what the log draws, its tooltips and its menus: each is cut,
// and its control characters, line and paragraph separators and bidi controls are written out. A newline in a path
// never makes a tooltip line. Stand-in Git.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, failed, begin, end } from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { draw } from "./tabs-setup.js";
import { ID, record, status, goLog, pick, press, show } from "./log-live-setup.js";
const { shown, writtenOut } = await import("./log-draw.js"); // after the stand-ins

beforeEach(begin);
afterEach(end);

const C = (n) => String.fromCharCode(n);
const RLO = C(0x202e), LS = C(0x2028), PS = C(0x2029), ESC = C(0x1b), NEL = C(0x85), LRI = C(0x2066), LRM = C(0x200e);
const LONG = "x".repeat(20000);
const AT = "2026-12-01T10:00:00Z";
const commit = ([oid, parents, refs, subject, author]) => `${[oid, parents.join(" "), author, AT, AT, refs, "", subject].join("\0")}\0`;
const BRANCH = `evil${LS}${RLO}gnp.exe`;
const PATH = `/r/odd\n${ESC}[31m${LS}${RLO}`;
const LOG = () => [
  [ID(1), [ID(2)], `HEAD -> refs/heads/main, refs/heads/${BRANCH}, tag: refs/tags/${LONG}`, `fix ${RLO}txt.exe${ESC}[2J${NEL}${LS}${PS}\r\n${LONG}`, `Ann${RLO}\n${LS}${LONG}`],
  [ID(2), [], "", `${LRI}${LRM}${LONG}`, "bo"],
].map(commit).join("");
const TREES = ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + record(PATH, `HEAD ${ID(1)}`, "detached")
  + record(`/r/w\n${LS}2`, `HEAD ${ID(2)}`, "detached");
const STATUS = ({ path }) => (path === PATH ? failed("no") : path === `/r/w\n${LS}2` ? `# branch.oid ${ID(2)}\0# branch.head (detached)\0? a\0` : status());
const BIDI = "\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069";
const BAD = new RegExp(`[\\x00-\\x1f\\x7f-\\x9f${LS}${PS}${BIDI}]`);

function texts() {
  const log = byId(draw(), "log");
  const tips = all(log).flatMap((e) => calls(e, "tooltip").map(([, tip]) => tip)).filter((x) => typeof x === "string");
  return { drawn: words(log), tips };
}
// 300 characters are kept, then written out: here no text has more than 12 to write out, each 6 long at most.
const LONGEST = 300 + 12 * 5 + 1;
const lines = (tips) => tips.flatMap((tip) => tip.split("\n"));

test("hostile text is cut, written out, and stays one line; a path's newline never makes a tooltip line", async () => {
  await goLog();
  w.logGit = { log: LOG, list: TREES, status: STATUS, branches: `refs/heads/${BRANCH}\0commit\0${ID(1)}\0\0\n` };
  await pick("log");
  const { drawn, tips } = texts();
  expect(drawn.filter((s) => BAD.test(s) || s.length > LONGEST)).toEqual([]);
  expect(lines(tips).filter((s) => BAD.test(s) || s.length > LONGEST)).toEqual([]);
  expect(tips).toContain(`/r/odd\\n\\u001b[31m\\u2028\\u202e\nCommits only on their detached HEADs may be missing.`);
  expect(tips).toContain(`Uncommitted changes, 1 file\n/r/w\\n\\u20282`);
  expect(drawn.some((s) => s.startsWith("\\u2066\\u200exxx"))).toBe(true);
  await press("log-filter-branch");
  expect(words(byId(draw(), "log-menu")).filter((s) => BAD.test(s) || s.length > LONGEST)).toEqual([]);
});

test("error text: a gone ref with U+2028, a look error and a branch error", async () => {
  await goLog();
  await pick("log");
  view.setLog({ filter: { ...view.log.filter, refs: [`refs/heads/a${LS}${ESC}b`] } }, cx);
  w.logGit = { ids: "", list: failed(`fatal: bad${LS}${ESC}[2J path${RLO}`), branches: failed(`fatal: x${LS}${ESC}y`) };
  await show();
  const { drawn, tips } = texts();
  await press("log-filter-branch");
  const menu = words(byId(draw(), "log-menu"));
  expect(words(byId(draw(), "log-error"))[0]).toBe("\"refs/heads/a\\u2028\\u001bb\" isn't a branch or tag");
  expect([...drawn, ...lines(tips), ...menu].filter((s) => BAD.test(s))).toEqual([]);
});

test("the Branch menu's hint writes out the branch read's error", async () => {
  await goLog();
  w.logGit = { branches: failed(`fatal: bad ref refs/heads/x${RLO}y${LS}z${ESC}[2J`) };
  await pick("log");
  await press("log-filter-branch");
  const menu = words(byId(draw(), "log-menu"));
  expect([menu.filter((s) => typeof s === "string" && BAD.test(s)), menu.includes("fatal: bad ref refs/heads/x\\u202ey\\u2028z\\u001b[2J")]).toEqual([[], true]);
});

// Before any rows: the first read's error, and the worktree's own (Changes'), each in place of the log.
test("the first read's error from Git is written out", async () => {
  await goLog();
  w.logGit = { log: failed(`fatal: refs/heads/${RLO}evil${ESC}[2J`) };
  await pick("log");
  const drawn = words(draw());
  expect([drawn.filter((s) => BAD.test(s)), drawn.includes("fatal: refs/heads/\\u202eevil\\u001b[2J")]).toEqual([[], true]);
});

test("openLog's gone ref, on a first read, is written out", async () => {
  await goLog();
  w.logGit = { ids: "" };
  view.openLog({ id: { repo: "/r/other", machine: null } }, { ref: `refs/heads/${RLO}gone`, oid: null }, cx);
  await show();
  const drawn = words(draw());
  expect([drawn.filter((s) => BAD.test(s)), drawn.includes("refs/heads/\\u202egone isn't in this repo any more")]).toEqual([[], true]);
});

test("the worktree's own error is written out: with no worktree, and in a note over a pinned one's rows", async () => {
  const folder = failed(`fatal: not a ${RLO}repo${ESC}[2J`), said = "fatal: not a \\u202erepo\\u001b[2J";
  await goLog({ git: { "rev-parse": () => folder } });
  await pick("log");
  const none = words(draw());
  w.git["rev-parse"] = ({ cwd }) => ({ code: 0, stdout: `${cwd}\n`, stderr: "" });
  view.openLog({ id: { repo: "/r/shop", machine: null } }, { ref: null, oid: null }, cx);
  await show();
  w.git["rev-parse"] = () => folder;
  w.cwd = "/r/elsewhere";
  await show();
  await show();
  const note = words(byId(draw(), "log-home-error"));
  expect([none.filter((s) => BAD.test(s)), none.includes(said), note]).toEqual([[], true, [said]]);
});

test("Go to's error is written out", async () => {
  await goLog();
  w.logGit = { resolve: () => Promise.reject(new Error(`no${LS}${RLO}git`)) };
  await pick("log");
  view.logUi.query.set_value("abcd");
  await press("log-goto");
  expect(words(byId(draw(), "log-search-error"))).toEqual(["no\\u2028\\u202egit"]);
});

// A commit's details: its subject, the branches that have it, its body and its errors. A body line isn't cut.
const detail = async (git) => {
  await goLog();
  w.logGit = git;
  await pick("log");
  val(byId(draw(), "log-rows"), "on_item_click")(ID(2), cx);
  await show();
  return ["log-detail", "log-detail-diff"].flatMap((id) => words(byId(draw(), id))); // from 1,100 the diff is drawn apart
};
const WIDE = `${"b".repeat(400)}${RLO}`;
const MESSAGE = `fix ${RLO}txt.exe${ESC}[2J${LS}x\n\nbody ${RLO}y${PS}${LRM}${NEL}${LRI}\n${WIDE}\n`;

test("the details write out the subject, each branch and the body, and never cut a body line", async () => {
  const drawn = await detail({ holding: `refs/heads/${BRANCH}\0\nrefs/heads/main\0\n`, show: ({ args }) => (args.includes("-s") ? MESSAGE : "") });
  expect(drawn.filter((s) => BAD.test(s))).toEqual([]);
  expect(drawn).toEqual(expect.arrayContaining(["fix \\u202etxt.exe\\u001b[2J\\u2028x", "On evil\\u2028\\u202egnp.exe,", "main",
    "body \\u202ey\\u2029\\u200e\\u0085\\u2066", `${"b".repeat(400)}\\u202e`]));
});

test("six long branch names wrap whole, a name to a chunk, to at most three lines; only a name wider than the line is cut, and the tooltip has every name", async () => {
  const names = Array.from({ length: 7 }, (_, i) => `feature/${"long-name-".repeat(8)}${i}`);
  await detail({ holding: names.map((name) => `refs/heads/${name}\0\n`).join("") });
  const on = byId(draw(), "log-on"), said = `On ${names.slice(0, 6).join(", ")} and 1 more`;
  const chunks = [`On ${names[0]},`, ...names.slice(1, 5).map((name) => `${name},`), names[5], "and 1 more"];
  expect([words(on), calls(on, "truncate").length, calls(on, "flex_wrap").length, val(on, "max_h"), calls(on, "overflow_hidden").length, val(on, "line_height"), val(on, "tooltip")])
    .toEqual([chunks, 0, 1, 48, 1, "16px", said]);
  expect(inside(on).map((chunk) => [calls(chunk, "min_w").length, calls(chunk, "truncate").length])).toEqual(chunks.map(() => [1, 1]));
});

test("the details show the author and the co-authors' names, written out: an agent and a hostile name, six then how many more", async () => {
  const co = ["Claude Opus 5.5 <noreply@anthropic.com>", `Bo${ESC}[2J${RLO}b <bo@x.org>`, "<only@mail.org>", "c4 <c4@x>", "c5", "c6 <c6@x>", "c7", "c8"].join("\x1d");
  const one = (oid, parents, author, coAuthors) => `${[oid, parents, author, AT, AT, "", coAuthors, "s"].join("\0")}\0`;
  const drawn = await detail({ log: () => one(ID(1), ID(2), "ann", "") + one(ID(2), "", `Ann${RLO}${LS}`, co) });
  expect(drawn.filter((s) => BAD.test(s))).toEqual([]);
  expect(drawn).toContain("Ann\\u202e\\u2028 with Claude Opus 5.5, Bo\\u001b[2J\\u202eb, <only@mail.org>, c4, c5, c6 and 2 more");
});

const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const UNSEEN = [...span(0, 0x1f), ...span(0x7f, 0x9f), 0x2028, 0x2029, 0x200e, 0x200f, ...span(0x202a, 0x202e), ...span(0x2066, 0x2069)];
test("each control character, separator and bidi control is written out, cut or not", () => {
  const kept = UNSEEN.filter((code) => [shown(`a${C(code)}b`), shown(`${C(code)}${LONG}`), writtenOut(`a${C(code)}b`)].some((s) => s.includes(C(code))));
  expect(kept).toEqual([]);
});

test.each(["holding", "diff"])("an error from %s is written out", async (name) => {
  const drawn = await detail({ [name]: failed(`fatal: x${LS}${ESC}y${RLO}z`) });
  expect(drawn.filter((s) => BAD.test(s))).toEqual([]);
  expect(drawn).toContain("fatal: x\\u2028\\u001by\\u202ez");
});
