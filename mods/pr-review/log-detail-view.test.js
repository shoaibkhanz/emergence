// A picked commit's details in the Git log, through the real init() and render(), with stand-in Git and gh
// (log-live-setup.js, tabs-setup.js): what's read and when, what's drawn, and its actions.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, failed, hold, begin, end } from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { draw, key } from "./tabs-setup.js";
import { ID, commits, status, patch, goLog, logExec, logRan, logRuns, show, press, pick, later } from "./log-live-setup.js";
import { READ } from "./git-read.js";

beforeEach(begin);
afterEach(end);

const AT = "2026-12-01T10:00:00Z";
// One row of `git log -z`: its number, its parents' numbers, and its subject.
const row = (n, parents, subject = `c${n}`) => `${[ID(n), parents.map(ID).join(" "), "ann", AT, AT, n === 1 ? "HEAD -> refs/heads/main" : "", "", subject].join("\0")}\0`;
const MERGE = row(1, [2, 3], "Merge side") + row(2, [4]) + row(3, [4]) + row(4, []);
const DETAIL = ["show", "holding", "diff", "status"];
let copied, opened;
async function open(git = {}, more = {}) {
  await goLog({ width: 1000, ...more }); // the details all in one box under the log
  w.logGit = git;
  await pick("log");
  copied = []; opened = [];
  Object.assign(cx, { write_to_clipboard: (text) => copied.push(text), open_url: (url) => opened.push(url) });
}
const click = async (oid) => { val(byId(draw(), "log-rows"), "on_item_click")(oid, cx); await show(); };
// Its words, and each diff line's text whole too: a line is drawn in a part for each colour.
const detail = () => {
  const el = byId(draw(), "log-detail");
  return [...words(el), ...all(el).filter((e) => /^r-\d/.test(val(e, "id") ?? "")).map((e) => words(e).slice(3).join(""))];
};
const details = (n = 0) => logRan(n).filter((name) => DETAIL.includes(name));
const merged = (...prs) => prs.map(([number, oid]) => ({ number, title: `PR ${number}`, mergeCommit: oid && { oid } }));

test("nothing is read for the commit the log picks by itself; a person's pick shows its whole message, its branches and its changes", async () => {
  await open({ holding: "refs/heads/b\0\nrefs/heads/main\0\nrefs/remotes/origin/HEAD\0refs/remotes/origin/main\nrefs/remotes/origin/main\0\n" });
  expect([view.log.picked, details(), byId(draw(), "log-detail")]).toEqual([ID(1), [], undefined]);
  const n = w.runs.length;
  await click(ID(2));
  expect(details(n)).toEqual(["show", "holding", "diff"]);
  expect(detail()).toEqual(expect.arrayContaining(["Subject line", "The body.", "On b,", "main,", "origin/main", "diff 03 02", "a.js"]));
  const diff = logRuns(n).find(({ args }) => args.includes("diff")).args;
  expect([READ.every((option, i) => diff[i] === option), diff.slice(-3)]).toEqual([true, [ID(3), ID(2), "--"]]);
});

test("over its changes the message is one line until the chevron or its subject opens it, and it stays open for every repo", async () => {
  await open();
  delete w.saved["pr-review.log-message"]; // as a new person has it
  await click(ID(2));
  const parts = () => ["log-message", "log-by", "log-on"].map((id) => Boolean(byId(draw(), id)));
  expect([detail().includes("Subject line"), parts(), Boolean(byId(draw(), "log-copy")), Boolean(byId(draw(), "a.js") ?? detail().includes("a.js"))])
    .toEqual([true, [false, false, false], true, true]);
  val(byId(draw(), "log-more"), "on_click")(null, cx);
  expect([w.saved["pr-review.log-message"], parts()]).toEqual([true, [true, true, true]]);
  val(byId(draw(), "log-subject"), "on_click")(null, cx);
  expect([w.saved["pr-review.log-message"], parts()]).toEqual([false, [false, false, false]]);
});

// Only the message's body may give way: its subject, author and branches keep their height.
test("with a message body, the head's other lines never shrink, and the body scrolls under 160 px", async () => {
  await open();
  await click(ID(2));
  const lines = inside(inside(byId(draw(), "log-detail"))[0]), message = lines.find((el) => val(el, "id") === "log-message");
  expect(lines.map((el) => val(el, "id") ?? words(el)[0])).toEqual(["Subject line", "log-line", "log-message", "log-by", "log-on"]);
  expect(lines.filter((el) => el !== message).map((el) => calls(el, "flex_none").length)).toEqual([1, 1, 1, 1]);
  expect([val(message, "max_h"), calls(message, "overflow_y_scrollbar").length, calls(message, "flex_none").length]).toEqual([160, 1, 0]);
});

test("Copy writes the full ID, and Open on the web opens the loaded project's page for it; with no forge there's no Open", async () => {
  await open();
  await click(ID(2));
  await press("log-copy");
  await press("log-open");
  expect([copied, opened]).toEqual([[ID(2)], [`https://github.com/a/b/commit/${ID(2)}`]]);
  await open({}, { gh: { "repo view": new Error("not a GitHub repository") } });
  await click(ID(2));
  expect([Boolean(byId(draw(), "log-copy")), byId(draw(), "log-open")]).toEqual([true, undefined]);
});

test("a merge resolved by hand shows Conflicts first, then each parent, from one --remerge-diff; another view loads when it's picked", async () => {
  await open({ log: MERGE, show: ({ args }) => (args.includes("-s") ? "Merge side\n" : patch("by hand")) });
  const was = w.runs.length;
  await click(ID(1));
  expect(detail()).toEqual(expect.arrayContaining(["Conflicts", `Parent 1, ${ID(2).slice(0, 7)}`, `Parent 2, ${ID(3).slice(0, 7)}`, "by hand"]));
  expect(logRuns(was).filter(({ args }) => args.includes("--remerge-diff")).length).toBe(1);
  const n = w.runs.length;
  await press("log-view-2");
  expect([details(n), detail()]).toEqual([["diff"], expect.arrayContaining(["diff 03 01"])]);
});

test("a merge whose Conflicts check fails shows its message, its branches and each parent, and no error", async () => {
  await open({ log: MERGE, show: ({ args }) => (args.includes("-s") ? "Merge side\n" : args.includes("--remerge-diff") ? { code: 1, stdout: "", stderr: "fatal: odd" } : patch("p")) });
  await click(ID(1));
  const words = detail();
  expect(words).toEqual(expect.arrayContaining(["Merge side", "On main", `Parent 1, ${ID(2).slice(0, 7)}`, `Parent 2, ${ID(3).slice(0, 7)}`, "diff 02 01"]));
  expect([words.includes("Conflicts"), words.some((text) => text.includes("odd"))]).toEqual([false, false]);
});

test("compare runs only when it's pressed: diff <ID> against the working tree, with READ, each time; new files aren't compared, and it says so", async () => {
  await open({ status: status(1) });
  await click(ID(2));
  const before = w.runs.length, compared = (n) => logRuns(n).filter(({ args }) => args.includes("diff") && args.at(-2) === ID(2) && args.at(-3).startsWith("--"));
  expect(compared(0)).toEqual([]);
  await press("log-compare");
  const [run] = compared(before);
  expect([READ.every((option, i) => run.args[i] === option), detail()]).toEqual([true, expect.arrayContaining(["Working tree", "New files aren't compared", "diff 02"])]);
  await press("log-compare");
  expect(compared(before).length).toBe(2);
});

test.each([[1147, "under the log"], [470, "with the file alone"]])("at %i Compare's note is drawn once, %s", async (width) => {
  await open({ status: status(1) }, { width });
  await click(ID(2));
  await press("log-compare");
  if (width < 480) await press("tree-0");
  expect(words(draw()).filter((text) => text === "New files aren't compared").length).toBe(1);
  if (width >= 480) expect(detail()).toContain("New files aren't compared");
});

test("a draw never reads: picking by key starts nothing until after the draw", async () => {
  await open();
  await click(ID(2));
  key("down");
  const n = w.runs.length;
  draw(); draw();
  expect(w.runs.length).toBe(n);
  await show();
  expect([view.log.picked, details(n)]).toEqual([ID(3), ["show", "holding", "show"]]); // the first commit's view is a show
});

test("details wait for the log's own read, one command at a time, never more than four with it", async () => {
  await open();
  const gate = hold();
  w.logHold = (name) => (name === "log" ? gate : undefined);
  view.refreshLog(cx);
  await show();
  const n = w.runs.length;
  await click(ID(2));
  expect(details(n)).toEqual([]);
  w.logHold = null;
  gate.answer();
  await show();
  expect([details(n), w.most <= 4, view.log.picked]).toEqual([["show", "holding", "diff"], true, ID(2)]);
});

test("an old answer never replaces a newer one: a read that's lost is ignored when its last command ends", async () => {
  await open({ show: "Old message\n" });
  const gate = hold();
  w.logHold = (name) => (name === "holding" ? gate : undefined);
  await click(ID(2)); // its message is read, then it waits for its branches
  await later(36000);
  expect(detail()).toContain("Git didn't answer. Try again.");
  w.logHold = null;
  w.logGit.show = "New message\n";
  await press("log-detail-retry");
  expect(detail()).toEqual(expect.arrayContaining(["New message", "On main"]));
  w.logGit.holding = "refs/heads/old\0\n";
  gate.answer();
  await show();
  expect([detail().includes("New message"), detail().includes("Old message"), detail().includes("On old")]).toEqual([true, false, false]);
});

test("the last 20 views are kept, across commits: an older one is read again", async () => {
  await open({ log: commits(25) });
  for (let n = 1; n <= 21; n++) await click(ID(n));
  const n = w.runs.length;
  await click(ID(21));
  await click(ID(2));
  expect(details(n).filter((name) => name === "diff").length).toBe(0);
  await click(ID(1));
  expect(details(n).filter((name) => name === "diff").length).toBe(1);
});

test("nothing is read while the log is hidden or on another tab; it's read once the log shows", async () => {
  await open();
  val(byId(draw(), "log-rows"), "on_item_click")(ID(2), cx);
  await pick("changes");
  const n = w.runs.length;
  await later(10000);
  expect(details(n)).toEqual([]);
  await pick("log");
  expect(details(n)).toEqual(["show", "holding", "diff"]);
});

test("merged pull requests label the commit they were merged as; of two replies that arrive out of order, the newer is kept", async () => {
  const late = hold();
  await open({}, { gh: { "pr list --state merged": late } });
  await later(36000); // the first reply never came
  w.gh["pr list --state merged"] = merged([13, ID(2)], [14, null]);
  view.refreshLog(cx);
  await show();
  expect(words(draw())).toContain("#13");
  late.answer(JSON.stringify(merged([12, ID(2)])));
  await show();
  expect([words(draw()).includes("#13"), words(draw()).includes("#12")]).toEqual([true, false]);
});

const prList = () => w.runs.filter(({ args }) => args.join(" ").includes("--state merged")).length;
const repoView = () => w.runs.filter(({ args }) => args.join(" ").startsWith("repo view")).length;

test("the forge's lookup runs once per Refresh while the log shows, with nothing picked, and no more over 2 minutes", async () => {
  await open();
  const first = [repoView(), prList()];
  await later(120000);
  const after = [repoView(), prList()];
  view.refreshLog(cx);
  await show();
  expect({ first, after, refreshed: [repoView(), prList()] }).toEqual({ first: [2, 1], after: [2, 1], refreshed: [3, 2] }); // the first repo view is Pull requests' own
});

test("one lookup at a time: one whose answer comes after a Refresh is dropped, and then the lookup runs again", async () => {
  const late = hold();
  await open({}, { gh: { "pr list --state merged": late } });
  view.refreshLog(cx);
  await show();
  const during = prList();
  w.gh["pr list --state merged"] = merged([13, ID(2)]);
  late.answer(JSON.stringify(merged([12, ID(2)])));
  await show();
  expect([during, words(draw()).includes("#13"), words(draw()).includes("#12"), prList()]).toEqual([1, true, false, 2]);
});

test("a lookup's answer that comes after a Refresh is never kept: with the next lookup held, its labels don't show", async () => {
  const late = hold();
  await open({}, { gh: { "pr list --state merged": late } });
  view.refreshLog(cx);
  await show();
  w.gh["pr list --state merged"] = new Promise(() => {}); // the lookup after it never answers
  late.answer(JSON.stringify(merged([12, ID(2)])));
  await show();
  expect([words(draw()).includes("#12"), view.logMerged(), prList()]).toEqual([false, [], 2]);
});

test("the forge lookup's Git command has the log's 30 s limit", async () => {
  await open();
  const n = w.runs.length;
  view.refreshLog(cx);
  await show();
  expect(w.runs.slice(n).filter(({ args }) => args.includes("get-url")).map(({ timeout }) => timeout)).toEqual([30000]);
});

test("the forge lookup doesn't run while the log is hidden, even after a Refresh; it runs once the log shows", async () => {
  await open();
  await pick("changes");
  const was = prList();
  view.refreshLog(cx);
  await later(3000);
  const hidden = prList();
  await pick("log");
  expect([hidden, prList()]).toEqual([was, was + 1]);
});

// gh and glab's `repo view` held, as Herdr would run them: each ends once the clock passes the limit it was given, and
// never without one. ghMost: the most gh running at once.
let hung = [], ghNow = 0, ghMost = 0;
async function limited(args, options, program) {
  if (!w.hang || !["gh", "glab"].includes(program) || args[0] !== "repo") return logExec(args, options, program);
  if (program === "gh") ghMost = Math.max(ghMost, ++ghNow);
  try {
    return await new Promise((done) => hung.push({ end: options.timeout ? Date.now() + options.timeout : Infinity, done }));
  } finally { if (program === "gh") ghNow--; }
}
const expire = (all = false) => { const over = hung.filter(({ end }) => all || end <= Date.now()); hung = hung.filter((h) => !over.includes(h)); over.forEach(({ done }) => done(failed("timed out", 124))); };
const seconds = async (n) => { for (let i = 0; i < n; i++) { await later(1000); expire(); } };

test("a hung repo view: a lost lookup's gh has ended before a Refresh starts the next, so one gh runs at a time", async () => {
  hung = []; ghNow = 0; ghMost = 0;
  await open({}, { exec: limited });
  w.hang = true;
  view.refreshLog(cx); await show();
  await seconds(36);
  view.refreshLog(cx); await show();
  await seconds(36);
  view.refreshLog(cx); await show();
  const most = ghMost;
  expire(true);
  await show();
  expect([most, prList()]).toEqual([1, 1]);
}, 60000);

test("the forge lookup is for the worktree it was asked for, even if its task starts later", async () => {
  await open();
  w.late = [];
  view.refreshLog(cx);
  const [forge, ...rest] = w.late, cur = view.changesPane.cur;
  w.late = null;
  view.changesPane.cur = null; // the pane has moved by the time the task starts
  forge();
  view.changesPane.cur = cur;
  rest.forEach((task) => task());
  await show();
  expect(prList()).toBe(2);
});

test("a slow gh holds nothing else: with its merged list held, a click's details load and the log keeps looking", async () => {
  const slow = hold();
  await open({}, { gh: { "pr list --state merged": slow } });
  const n = w.runs.length;
  await click(ID(2));
  await later(20000);
  expect([details(n), logRan(n).includes("list"), detail()]).toEqual([["show", "holding", "diff"], true, expect.arrayContaining(["Subject line", "On main"])]);
  slow.answer("[]");
  await show();
});

test("openLog with a commit's ID opens its details, as a person's pick does; without one, the log picks by itself and nothing is read", async () => {
  await open();
  const n = w.runs.length;
  view.openLog(view.changesPane.cur, { ref: null, oid: ID(2) }, cx);
  await show();
  expect([view.log.picked, details(n), detail()]).toEqual([ID(2), ["show", "holding", "diff"], expect.arrayContaining(["Subject line", "diff 03 02"])]);
  view.openLog(view.changesPane.cur, { ref: null }, cx);
  await show();
  expect([view.log.picked, byId(draw(), "log-detail")]).toEqual([ID(1), undefined]);
});

test("Esc closes the diff's find box before anything else", async () => {
  await open();
  await click(ID(2));
  await press("find-open");
  expect([view.logDiff.finding, key("escape"), view.logDiff.finding, view.tab]).toEqual([true, true, false, "log"]);
});

test("with a menu and the diff's find open, Esc closes the menu, and only the next closes the find", async () => {
  await open();
  await click(ID(2));
  await press("find-open");
  await press("log-filter-date");
  const state = () => [Boolean(view.logUi.menu), view.logDiff.finding];
  expect([state(), key("escape"), state(), key("escape"), state()]).toEqual([[true, true], true, [false, true], true, [false, false]]);
});

test("the branches that have the commit are read again after a look that finds new refs", async () => {
  await open();
  await click(ID(2));
  expect(detail()).toContain("On main");
  w.logGit.refs = `${ID(1)} refs/heads/main \n${ID(2)} refs/heads/new \n`;
  w.logGit.holding = "refs/heads/main\0\nrefs/heads/new\0\n";
  await later(6000);
  expect(detail()).toEqual(expect.arrayContaining(["On main,", "new"]));
});

// Usage's blame.py, beside the log's own Git: w.blame is what it answers.
const asked = () => w.runs.filter(({ args }) => args.some((arg) => String(arg).endsWith("usage/blame.py"))).map(({ args }) => JSON.parse(args.at(-1)));
const withBlame = (blame, more = {}) => open({}, { ...more, exec: async (args, options, program) => {
  if (program !== "python3") return logExec(args, options, program);
  const got = typeof blame === "function" ? await blame() : blame;
  return typeof got === "string" ? { code: 1, stdout: "", stderr: got } : { code: 0, stdout: JSON.stringify(got), stderr: "" };
} });
const session = () => { const el = byId(draw(), "log-session"); return el && words(el).join(""); };

test("the session that committed it is named, asked once a commit, and its ID can be copied", async () => {
  await withBlame({ h: "claude", id: "abc-123", start: Date.parse("2026-11-30T09:00:00Z") });
  expect(asked()).toEqual([]); // only for a commit a person picked
  await click(ID(2));
  expect([asked(), session()]).toEqual([[{ repo: "/r/shop", oid: ID(2) }], expect.stringMatching(/^Committed in a Claude Code session, started .*30/)]);
  await press("log-session-copy");
  expect(copied).toEqual(["abc-123"]);
  await click(ID(3)); await click(ID(2));
  expect(asked().map(({ oid }) => oid)).toEqual([ID(2), ID(3)]);
});

test("a commit no session is known for says nothing, one Usage hasn't read yet says so, and a failed lookup is no error", async () => {
  await withBlame({});
  await click(ID(2));
  expect(session()).toBeUndefined();
  await withBlame({ unread: true });
  await click(ID(2));
  expect(session()).toBe("Usage hasn't read the latest sessions yet, so this commit's isn't known");
  await withBlame("no python3");
  await click(ID(2));
  expect([session(), detail().includes("Subject line")]).toEqual([undefined, true]);
});

test("a commit Usage hasn't read yet is asked about again once a minute, and on Refresh, until it's known", async () => {
  let got = { unread: true };
  await withBlame(() => got);
  await click(ID(2));
  await later(30000);
  expect(asked()).toHaveLength(1);
  await later(31000);
  expect([asked().length, session()]).toEqual([2, expect.stringMatching(/^Usage hasn't/)]);
  got = { h: "codex", id: "x", start: Date.parse(AT) };
  view.refreshLog(cx); await show();
  expect([asked().length, session()]).toEqual([3, expect.stringMatching(/^Committed in a Codex session/)]);
  await later(61000);
  expect(asked()).toHaveLength(3);
});

test("a slow lookup holds up nothing, and its answer is that commit's only", async () => {
  let answer;
  await withBlame(() => new Promise((r) => { answer ??= r; }));
  await click(ID(2));
  expect([detail().includes("a.js"), session()]).toEqual([true, undefined]);
  await click(ID(3));
  answer({ h: "omp", id: "x", start: Date.parse(AT) });
  await show();
  expect(session()).toBeUndefined();
  await click(ID(2));
  expect(session()).toMatch(/^Committed in an omp session/);
});

test("a repo on another machine isn't asked about: its sessions aren't on this Mac", async () => {
  await withBlame({ h: "pi", id: "x", start: 0 }, { space: "far" });
  await click(ID(2));
  expect([detail().includes("Subject line"), asked(), session()]).toEqual([true, [], undefined]);
});
