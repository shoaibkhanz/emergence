// The Git log's window: its list of worktrees, branches, pull requests, remotes and tags (navRows), its conflict checks,
// and its columns. Through the real init() and render(), with stand-in Git and gh (log-live-setup.js, tabs-setup.js),
// and real Git for what a check leaves in .git.
import { test, expect, beforeEach, afterEach, setDefaultTimeout } from "bun:test";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { w, view, cx, hold, begin, end } from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { draw, forge, key } from "./tabs-setup.js";
import { ID, commits, record, status, logRuns, goLog, show, press, pick, later, patch } from "./log-live-setup.js";
import { READ, conflictsWith, isMergeCheck } from "./git-read.js";
import { fingerprint } from "./log-read.js";
import { colors } from "../stand-ins.js";
import { allowed, gitFolder } from "./log-setup.js";
const { navArgs, navRows } = await import("./log-nav.js"); // after the stand-ins
const { mark } = await import("./ui.js");

setDefaultTimeout(60000); // real Git is slow on a busy machine
beforeEach(begin);
afterEach(end);

// ---- navRows ----

const tree = (path, ref, head, more = {}) => ({ path, ref, head, files: 0, ...more });
const branch = (kind, name, oid, behind = null) => ({ kind, name, oid, behind, ahead: behind === null ? null : 0,
  ref: { branch: `refs/heads/${name}`, remote: `refs/remotes/${name}`, tag: `refs/tags/${name}` }[kind] });
const BRANCHES = [branch("branch", "main", ID(1), 0), branch("branch", "feat", ID(2), 3), branch("remote", "origin/main", ID(9), 0), branch("tag", "v1", ID(1))];
const WORKTREES = [tree("/r/shop", "refs/heads/main", ID(1)), tree("/r/shop-a", "refs/heads/feat", ID(2), { state: "working" }),
  tree("/r/shop-b", null, ID(3)), tree("/r/odd", null, null, { files: null })];
const PRS = [{ number: 9, title: "Feat", headRefOid: ID(2) }, { number: 10, title: "Elsewhere", headRefOid: "head" }];

test("navRows: Worktrees, Branches, Open pull requests, Remotes and Tags (as the Branch menu says), in that order; each row's name, behind, mark, state and filter", () => {
  const rows = navRows({ worktrees: WORKTREES, branches: BRANCHES, prs: PRS, conflicts: new Map([[ID(2), { files: 2 }]]) });
  expect(rows).toEqual([
    { group: "Worktrees", name: "shop", behind: null, conflict: null, state: null, filter: "refs/heads/main" },
    { group: "Worktrees", name: "shop-a", behind: 3, conflict: { files: 2 }, state: "working", filter: "refs/heads/feat" },
    { group: "Worktrees", name: "shop-b", behind: null, conflict: null, state: null, filter: ID(3) }, // detached: its commit; unknown ones are left out
    { group: "Branches", name: "main", behind: null, conflict: null, state: null, filter: "refs/heads/main" },
    { group: "Branches", name: "feat", behind: 3, conflict: null, state: null, filter: "refs/heads/feat" },
    { group: "Open pull requests", name: "#9 Feat", behind: 3, conflict: null, state: null, filter: "refs/heads/feat" }, // a branch at its head
    { group: "Open pull requests", name: "#10 Elsewhere", behind: null, conflict: null, state: null, filter: null }, // none here: not clickable
    { group: "Remotes", name: "origin/main", behind: null, conflict: null, state: null, filter: "refs/remotes/origin/main" },
    { group: "Tags", name: "v1", behind: null, conflict: null, state: null, filter: "refs/tags/v1" },
  ]);
});

test("navRows: a pull request picks the first branch or remote branch at its head commit, never a tag", () => {
  const branches = [branch("tag", "v1", ID(1)), branch("branch", "main", ID(1)), branch("remote", "origin/main", ID(1))];
  const rows = navRows({ worktrees: null, branches, prs: [{ number: 9, title: "Feat", headRefOid: ID(1) }], conflicts: new Map() });
  expect(rows.find(({ group }) => group === "Open pull requests").filter).toBe("refs/heads/main");
});

test("navRows leaves out empty groups, and takes no list at all", () => {
  const rows = navRows({ worktrees: WORKTREES.slice(0, 1), branches: BRANCHES.slice(2, 3), prs: null, conflicts: new Map() });
  expect(rows.map(({ group }) => group)).toEqual(["Worktrees", "Remotes"]);
  expect(navRows({ worktrees: null, branches: null, prs: null, conflicts: new Map() })).toEqual([]);
});

// ---- the window ----

const BASE = ID(9);
const LIST = ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + record("/r/shop-a", `HEAD ${ID(2)}`, "branch refs/heads/feat")
  + record("/r/shop-b", `HEAD ${ID(3)}`, "detached");
let heads;
const STATUS = ({ path }) => (path === "/r/shop-a" ? `# branch.oid ${heads.a}\0# branch.head feat\0` : path === "/r/shop-b" ? `# branch.oid ${ID(3)}\0# branch.head (detached)\0` : status());
const REFS = `refs/heads/main\0commit\0${ID(1)}\0\0\nrefs/heads/feat\0commit\0${ID(2)}\0\0\nrefs/remotes/origin/main\0commit\0${BASE}\0\0\nrefs/tags/v1\0commit\0${ID(1)}\0\0\n`;
const COUNTS = `${ID(1)} refs/heads/main 0 2\n${ID(2)} refs/heads/feat 1 3\n${BASE} refs/remotes/origin/main 0 0\n`;
// merge-tree: a conflict in two files for /r/shop-a's HEAD, clean for the rest. now and most: checks running at once.
let checks;
const merge = ({ args }) => {
  const head = args.at(-1);
  checks.heads.push(head);
  if (args.includes("--quiet")) return checks.verdict(head);
  return { code: 1, stdout: `${ID(99)}\0a.js\0b.js\0`, stderr: "" };
};
const GIT = { list: LIST, status: STATUS, branches: REFS, "symbolic-ref": "refs/remotes/origin/main\n", resolve: `${BASE}\n`,
  remotes: ({ args }) => (args.some((arg) => arg.includes("ahead-behind")) ? COUNTS : ""), log: () => commits(5), "merge-tree": merge };
const quiet = (heads) => logRuns().filter(({ args }) => args.includes("merge-tree") && args.includes("--quiet") && heads.includes(args.at(-1))).length;

async function win(width = 1300, more = {}) {
  heads = { a: ID(2) };
  checks = { heads: [], verdict: (head) => (head === heads.a ? { code: 1, stdout: "", stderr: "" } : { code: 0, stdout: `${ID(99)}\n`, stderr: "" }), now: 0, most: 0 };
  await goLog({ window: true, saved: { "pr-review.wsize": [width, 800] }, ...more });
  w.logGit = { ...GIT };
  before = w.runs.length; // Pull requests lists its own first
  await pick("log");
}
let before;
const openAsked = () => forge(before).filter((line) => line.startsWith("pr list --state open")).length;
const nav = () => byId(draw(), "log-nav");
const navKeys = () => byId(draw(), "log-nav-rows").calls[0][3];
const navClick = async (ref) => { val(byId(draw(), "log-nav-rows"), "on_item_click")(navKeys().find((key) => key.endsWith(`\0${ref}`)), cx); await show(); };
const tips = (el) => all(el).flatMap((e) => calls(e, "tooltip").map(([, tip]) => tip));
const frame = () => inside(inside(byId(draw(), "pr-review"))[1])[0];
const parts = (el = frame()) => inside(el).map((e) => val(e, "id"));

test("the window's list: its groups and rows, N behind only when it's more than 0, and an open pull request from the forge", async () => {
  await win(1300, { gh: { "pr list --state open": [{ number: 9, title: "Feat", headRefOid: ID(2), headRefName: "feat", state: "OPEN" }] } });
  const said = words(nav());
  expect(said.filter((text) => ["Worktrees", "Branches", "Open pull requests", "Remotes", "Tags"].includes(text))).toEqual(["Worktrees", "Branches", "Open pull requests", "Remotes", "Tags"]);
  expect(said).toEqual(expect.arrayContaining(["shop", "shop-a", "shop-b", "main", "feat", "#9 Feat", "origin/main", "v1", "3 behind", "2 behind"]));
  expect(said.filter((text) => /behind/.test(text))).toEqual(["2 behind", "3 behind", "2 behind", "3 behind", "3 behind"]); // never "0 behind"
  expect(openAsked()).toBe(1);
});

test("the list writes names out: a control character, a bidi control and a long name, in a branch and a pull request's title", async () => {
  const long = "x".repeat(400);
  await win(1300, { gh: { "pr list --state open": [{ number: 9, title: "Bad\u001b[31mred\u202etitle", headRefOid: ID(2), headRefName: "feat", state: "OPEN" }] } });
  w.logGit.branches = `${REFS}refs/heads/ma\u001bin\0commit\0${ID(1)}\0\0\nrefs/heads/${long}\0commit\0${ID(1)}\0\0\n`;
  await press("pr-refresh");
  const said = words(nav());
  expect(["ma\\u001bin", "#9 Bad\\u001b[31mred\\u202etitle", `${"x".repeat(300)}…`].map((name) => said.includes(name))).toEqual([true, true, true]);
  expect(said.filter((text) => /[\u001b\u202e]/.test(text) || text.includes(long))).toEqual([]);
});

test.each([[new Error("HTTP 502"), "HTTP 502"], [{ not: "a list" }, "list.map is not a function"]])(
  "if the forge can't list open pull requests (%p), the list says why and still has the rest", async (answer, why) => {
    await win(1300, { gh: { "pr list --state open": answer } });
    const said = words(nav());
    expect(["Couldn't list open pull requests", "Open pull requests", "feat"].map((text) => said.includes(text))).toEqual([true, false, true]);
    expect(tips(nav()).some((text) => text.startsWith(why))).toBe(true);
  });

test("the open list has a 30 s limit; one that never answers leaves the merged pull requests and Open on the web, and says the forge didn't answer", async () => {
  const merged = { "pr list --state merged": [{ number: 5, title: "M", mergeCommit: { oid: ID(2) } }] };
  await win(1300, { gh: { "pr list --state open": new Promise(() => {}), ...merged } });
  expect(w.runs.slice(before).filter(({ args }) => args[0] === "pr" && args.includes("open")).map(({ timeout }) => timeout)).toEqual([30000]); // not Pull requests' own
  await later(40000);
  await click(ID(2));
  expect([view.logDetails.forges.get(view.logRepo()).error, view.logMerged(), Boolean(byId(draw(), "log-open")),
    words(nav()).includes("Couldn't list open pull requests"), tips(nav()).filter((text) => text.includes("answer"))])
    .toEqual([undefined, [{ number: 5, oid: ID(2), title: "M" }], true, true, ["GitHub or GitLab didn't answer. Refresh to ask again."]]);
});

// ---- open pull requests, in the window and the panel ----

const OPEN = { "pr list --state open": [{ number: 9, title: "Feat", headRefOid: ID(2), headRefName: "feat", state: "OPEN" },
  { number: 10, title: "Elsewhere", headRefOid: "head", headRefName: "far", state: "OPEN" }] };
async function inPanel(gh = OPEN) {
  await goLog({ saved: {}, gh });
  w.logGit = { ...GIT };
  before = w.runs.length;
  await pick("log");
}
const rowWords = () => words(byId(draw(), "log-rows"));
const logOpenAsked = () => w.runs.slice(before).filter(({ args, timeout }) => args[0] === "pr" && args.includes("open") && timeout === 30000).length; // not Pull requests' own

test("an open pull request labels its head commit's row, in the window and in the panel", async () => {
  await win(1300, { gh: OPEN });
  const inWindow = rowWords().includes("#9");
  await inPanel();
  expect([inWindow, rowWords().includes("#9"), rowWords().includes("#10")]).toEqual([true, true, false]);
});

test("the Branch menu's Pull requests group: one with a branch here at its head commit picks it; one without isn't clickable, and says why", async () => {
  await inPanel();
  await press("log-filter-branch");
  const menu = () => byId(draw(), "log-menu"), item = (text) => all(menu()).find((e) => /^log-menu-\d+$/.test(val(e, "id") ?? "") && words(e).includes(text));
  const said = words(menu());
  expect(said.slice(said.indexOf("Pull requests"), said.indexOf("Pull requests") + 6)).toEqual(["Pull requests", "", "#9 Feat", "feat", "", "#10 Elsewhere"]);
  expect([calls(item("#10 Elsewhere"), "on_click").length, words(item("#10 Elsewhere")).includes("No branch here is at its head commit")]).toEqual([0, true]);
  val(item("#9 Feat"), "on_click")({}, cx);
  await show();
  expect(view.log.filter.refs).toEqual(["refs/heads/feat"]);
});

test("drawing the Branch or Author menu, and Enter, read no ref: each commit's branch is found once per read, not per pull request or draw", async () => {
  await inPanel();
  let reads = 0;
  for (const b of view.log.data.branches) {
    const { oid } = b;
    Object.defineProperty(b, "oid", { get: () => { reads++; return oid; } });
  }
  await press("log-filter-branch");
  draw();
  draw();
  const branchMenu = reads, said = words(byId(draw(), "log-menu"));
  await press("log-filter-author");
  draw();
  const authorMenu = reads - branchMenu;
  await press("log-filter-branch");
  view.logMenuEnter(cx);
  expect({ branchMenu, authorMenu, all: reads, feat: said.includes("#9 Feat") }).toEqual({ branchMenu: 0, authorMenu: 0, all: 0, feat: true });
});

test("the Author menu's items don't read the open pull requests: only the Branch menu has them", async () => {
  await inPanel();
  const entry = view.logDetails.forges.get(view.logRepo()), { open } = entry;
  let reads = 0;
  Object.defineProperty(entry, "open", { get: () => { reads++; return open; } });
  const author = view.logItems("author", view.log), afterAuthor = reads;
  const branch = view.logItems("branch", view.log);
  expect([afterAuthor, reads > 0, author.some(({ text }) => text.startsWith("#9")), branch.some(({ text }) => text === "#9 Feat")]).toEqual([0, true, false, true]);
});

test("the panel asks for the open list once per read or Refresh: one gh call over 60 s of showing the log, and one more for a Refresh", async () => {
  await inPanel();
  await later(60000);
  const shown = logOpenAsked();
  await press("pr-refresh");
  await later(10000);
  expect([shown, logOpenAsked()]).toEqual([1, 2]);
});

test("if the forge can't list open pull requests, the panel's Branch menu says so", async () => {
  await inPanel({ "pr list --state open": new Error("HTTP 502") });
  await press("log-filter-branch");
  expect(words(byId(draw(), "log-menu"))).toContain("Couldn't list open pull requests");
});

test("at most 200 pairs are checked, so none is pushed out and asked again", async () => {
  const many = Array.from({ length: 202 }, (_, i) => `/r/w${i}`);
  await win(1300);
  w.logGit.list = ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") + many.map((path, i) => record(path, `HEAD ${ID(100 + i)}`, "detached")).join("");
  w.logGit.status = ({ path }) => (many.includes(path) ? `# branch.oid ${ID(100 + many.indexOf(path))}\0# branch.head (detached)\0` : status());
  w.logGit.log = () => commits(310);
  await later(5000);
  await later(10000);
  const runs = logRuns().filter(({ args }) => args.includes("--quiet")).length;
  await later(10000);
  expect([runs >= 3 + 199, logRuns().filter(({ args }) => args.includes("--quiet")).length]).toEqual([true, runs]); // and then no more
});

test("each draw works out every worktree's agents once, for the list and the log alike", async () => {
  await win(1300);
  let looks = 0;
  const list = [{ address: "a1", pane: "p1", status: "working" }];
  list.filter = function (...args) { looks++; return Array.prototype.filter.apply(this, args); }; // once for each agentsIn
  Object.assign(w, { agents: list, panes: [{ pane: "p1", cwd: "/r/shop-a" }] });
  draw();
  const first = looks;
  draw();
  expect([first, looks - first]).toEqual([3, 3]); // three worktrees
});

test("a click on a row sets the Branch filter to its ref, as the Branch menu would; a second click clears it", async () => {
  await win();
  await navClick("refs/remotes/origin/main");
  expect(view.log.filter.refs).toEqual(["refs/remotes/origin/main"]);
  expect(words(byId(draw(), "log-filter-branch"))).toContain("Branch: origin/main");
  await navClick("refs/remotes/origin/main");
  expect(view.log.filter.refs).toEqual([]);
});

test("a worktree that would conflict with main has a mark whose title says how many files, and that uncommitted changes aren't included", async () => {
  await win();
  expect(tips(nav())).toEqual(["Would conflict with main: 2 files. Uncommitted changes aren't included."]);
  expect(new Set(checks.heads)).toEqual(new Set([ID(1), ID(2), ID(3)])); // the worktrees' HEADs, never a branch or tag that isn't checked out
});

test("the conflict mark is the sidebar's problem icon (triangle-alert) in the muted colour, never an agent's Needs you dot", async () => {
  await win();
  Object.assign(w, { agents: [{ address: "a1", pane: "p1", status: "blocked" }], panes: [{ pane: "p1", cwd: "/r/shop-a" }] });
  const els = all(nav()), at = els.find((e) => /^log-nav-conflict-/.test(val(e, "id") ?? ""));
  // What an element was made with, but its id, tooltip and what JSON.stringify asked of it (the stand-in keeps any call)
  const own = (el) => JSON.stringify((el?.calls ?? []).filter(([name]) => !["id", "tooltip", "toJSON"].includes(name)));
  const [glyph, ...more] = inside(at);
  expect([more.length, glyph.calls[0], val(glyph, "text_color"), val(at, "bg"), val(glyph, "bg"), calls(at, "tooltip").map(([, text]) => text)])
    .toEqual([0, ["svg", "mods/pr-review/triangle-alert.svg"], colors.muted, undefined, undefined, ["Would conflict with main: 2 files. Uncommitted changes aren't included."]]);
  const dot = own(mark(colors, "blocked"));
  expect([own(at) === dot, els.filter((e) => own(e) === dot).length]).toEqual([false, 1]); // the one there is the agent's, beside it
});

test("a conflict that lists no files has no count; an older Git without merge-tree --write-tree shows no mark and nothing else changes", async () => {
  await win();
  const said = words(nav());
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  w.logGit["merge-tree"] = ({ args }) => (args.includes("--quiet") ? merge({ args }) : { code: 1, stdout: `${ID(99)}\0`, stderr: "" });
  await later(5000);
  expect(tips(nav())).toEqual(["Would conflict with main. Uncommitted changes aren't included."]);
  checks.verdict = () => ({ code: 129, stdout: "", stderr: "usage" });
  heads.a = ID(5);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(5)}`);
  await later(5000);
  expect([tips(nav()), words(nav())]).toEqual([[], said]);
});

test("checks run at most two at a time, once per pair of commits: none in a minute with nothing changed, and one after a new commit", async () => {
  const held = hold();
  await goLog({ window: true, saved: { "pr-review.wsize": [1300, 800] } });
  heads = { a: ID(2) };
  checks = { heads: [], verdict: () => ({ code: 0, stdout: `${ID(99)}\n`, stderr: "" }), now: 0, most: 0 };
  w.logGit = { ...GIT, "merge-tree": async (given) => { checks.now++; checks.most = Math.max(checks.most, checks.now); await held; checks.now--; return merge(given); } };
  await pick("log");
  const first = checks.heads.length;
  held.answer();
  await show();
  expect([first, checks.most, quiet([ID(1), ID(2), ID(3)])]).toEqual([0, 2, 3]);
  await later(60000);
  expect(quiet([ID(1), ID(2), ID(3)])).toBe(3);
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  await later(5000);
  expect([quiet([ID(1), ID(2), ID(3)]), quiet([ID(4)])]).toEqual([3, 1]);
  await later(60000);
  expect(quiet([ID(4)])).toBe(1);
});

test("each check's commands: READ, --no-replace-objects, then the empty tree's ID, or --no-lazy-fetch and merge-tree from it, in the worktree's repo with a 30 s limit", async () => {
  await win();
  const runs = logRuns().filter(({ args }) => args.includes("merge-tree") || args.includes("hash-object"));
  const at = READ.length, own = ({ args, cwd, timeout }) => READ.every((option, i) => args[i] === option) && args[at] === "--no-replace-objects" && cwd === "/r/shop" && timeout === 30000;
  const merges = runs.filter(({ args }) => args.includes("merge-tree")), trees = runs.filter(({ args }) => args.includes("hash-object"));
  expect([merges.length, trees.length]).toEqual([4, 3]); // three pairs, and the files of the one that conflicts
  expect(merges.filter((run) => !own(run) || run.args[at + 1] !== "--no-lazy-fetch" || !isMergeCheck(run.args.slice(at + 2)) || run.args.at(-2) !== BASE)).toEqual([]);
  expect(trees.filter((run) => !own(run) || JSON.stringify(run.args.slice(at + 1)) !== JSON.stringify(["hash-object", "-t", "tree", "--no-filters", "/dev/null"]))).toEqual([]);
});

test("no check runs in the panel, on another tab, or while a narrow window shows a commit; a new commit there waits for Back", async () => {
  await goLog({ saved: {} });
  heads = { a: ID(2) };
  checks = { heads: [], verdict: () => ({ code: 0, stdout: "", stderr: "" }) };
  w.logGit = { ...GIT };
  before = w.runs.length;
  await pick("log");
  await later(5000);
  expect([byId(draw(), "log-nav"), checks.heads, openAsked()]).toEqual([undefined, [], 1]); // the open list labels the panel's rows too
  await win(700);
  await pick("changes");
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  await later(5000);
  expect(checks.heads).not.toContain(ID(4));
  await pick("log");
  expect(checks.heads).toContain(ID(4));
  val(byId(draw(), "log-rows"), "on_item_click")(ID(3), cx);
  await show();
  const at = checks.heads.length;
  heads.a = ID(5);
  w.logGit.list = (here) => LIST(here).replace(`HEAD ${ID(2)}`, `HEAD ${ID(5)}`);
  await later(5000);
  expect([parts().includes("log-nav"), checks.heads.slice(at).includes(ID(5))]).toEqual([false, false]);
  await press("log-back");
  expect(checks.heads.slice(at)).toContain(ID(5));
});

test("an answer is dropped after a Refresh, and the pair isn't checked again: its kept answer shows", async () => {
  const held = hold();
  await win(1300);
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  w.logGit["merge-tree"] = async (given) => { if (given.args.at(-1) === ID(4)) await held; return merge(given); };
  await later(5000);
  const read = hold();
  w.logHold = (name) => (name === "log" ? read : undefined);
  await press("pr-refresh"); // its read waits
  held.answer();
  await show();
  expect([quiet([ID(4)]), tips(nav())]).toEqual([1, []]);
  read.answer();
  await later(2000);
  expect([quiet([ID(4)]), tips(nav())]).toEqual([1, ["Would conflict with main: 2 files. Uncommitted changes aren't included."]]);
});

test("a check Git couldn't finish (128) runs again only after a Refresh; one that never ends is lost after 35 s and frees its place", async () => {
  await win(1300);
  checks.verdict = (head) => (head === heads.a ? { code: 128, stdout: "", stderr: "fatal: missing" } : { code: 0, stdout: "", stderr: "" });
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  await later(5000);
  await later(30000);
  expect([quiet([ID(4)]), tips(nav())]).toEqual([1, []]);
  w.logGit.status = ({ path }) => (path === "/r/shop-b" ? `# branch.oid ${ID(3)}\0# branch.head (detached)\0? new\0` : STATUS({ path })); // an agent's edit: a new look
  await later(5000);
  expect(quiet([ID(4)])).toBe(1);
  await press("pr-refresh");
  expect(quiet([ID(4)])).toBe(2);
  // The main worktree's and /r/shop-a's checks never end, and hold both places; /r/shop-b's waits.
  const never = new Promise(() => {});
  w.logGit["merge-tree"] = async (given) => { if ([ID(7), ID(5)].includes(given.args.at(-1))) await never; return merge(given); };
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(5)}`).replace(`HEAD ${ID(3)}`, `HEAD ${ID(6)}`).replace(`HEAD ${ID(1)}`, `HEAD ${ID(7)}`);
  heads.a = ID(5);
  w.logGit.status = ({ path }) => (path === "/r/shop-a" ? `# branch.oid ${ID(5)}\0# branch.head feat\0` : path === "/r/shop-b" ? `# branch.oid ${ID(6)}\0# branch.head (detached)\0` : status(0, ID(7)));
  w.logGit.log = () => commits(7);
  await later(5000);
  expect([quiet([ID(7)]), quiet([ID(5)]), quiet([ID(6)])]).toEqual([1, 1, 0]);
  await later(36000);
  expect(quiet([ID(6)])).toBe(1);
});

test("a lost check is forgotten by conflictsWith too: after a Refresh, Git checks that pair again", async () => {
  await win(1300);
  const never = new Promise(() => {});
  w.logGit["merge-tree"] = async (given) => { if (given.args.at(-1) === ID(4)) await never; return merge(given); };
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  await later(5000);
  const first = quiet([ID(4)]);
  await later(36000);
  await press("pr-refresh");
  expect([first, quiet([ID(4)])]).toEqual([1, 2]);
});

test("the default branch's name, from origin/HEAD, is written out in the conflict mark's tooltip", async () => {
  await win(1300);
  w.logGit["symbolic-ref"] = `refs/remotes/origin/ma\u001bin${String.fromCharCode(0x202e)}\n`;
  await press("pr-refresh");
  expect(tips(nav())).toEqual(["Would conflict with ma\\u001bin\\u202e: 2 files. Uncommitted changes aren't included."]);
});

test("a check that waits over 35 s for its turn isn't lost: it runs once there's room, and its mark shows", async () => {
  await win(1300);
  let full = false;
  w.logGit["hash-object"] = () => { // the check's first command: then four others hold every place
    if (!full) { full = true; view.logDetails.forgeGit += 4; }
    return "4b825dc642cb6eb9a060e54bf8d69288fbee4904\n";
  };
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`);
  await later(5000);
  await later(40000);
  expect([full, quiet([ID(4)]), tips(nav())]).toEqual([true, 0, []]);
  view.logDetails.forgeGit -= 4;
  await later(2000);
  expect([quiet([ID(4)]), tips(nav())]).toEqual([1, ["Would conflict with main: 2 files. Uncommitted changes aren't included."]]);
});

test("an answer is dropped when the pane moves to another repo while its check runs", async () => {
  const held = hold();
  await win(1300);
  heads.a = ID(4);
  w.logGit.list = (at) => (at.cwd === "/r/other" ? record(at.cwd, `HEAD ${ID(1)}`, "branch refs/heads/main") : LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`));
  w.logGit["merge-tree"] = async (given) => { if (given.args.at(-1) === ID(4)) await held; return merge(given); };
  await later(5000);
  const asked = quiet([ID(4)]), seq = view.logNav.seq;
  w.cwd = "/r/other";
  await show();
  await show();
  held.answer();
  await show();
  expect([asked, view.changesPane.cur.id.repo, view.logNav.seq, [...view.logNav.marks.keys()].filter((pair) => pair.endsWith(ID(4)))]).toEqual([1, "/r/other", seq, []]);
});

test("the checks' commands count toward the copy's four: with two held, a Refresh's three statuses wait for room", async () => {
  await win(1300);
  const held = hold(), statuses = hold();
  let now = 0, most = 0;
  const counted = (f) => async (given) => { now++; most = Math.max(most, now); try { return await f(given); } finally { now--; } };
  heads.a = ID(4);
  w.logGit.list = (at) => LIST(at).replace(`HEAD ${ID(2)}`, `HEAD ${ID(4)}`).replace(`HEAD ${ID(3)}`, `HEAD ${ID(5)}`);
  const plain = ({ path }) => (path === "/r/shop-b" ? `# branch.oid ${ID(5)}\0# branch.head (detached)\0` : STATUS({ path }));
  w.logGit.status = plain;
  w.logGit["merge-tree"] = counted(async (given) => { await held; return merge(given); });
  await later(5000); // two checks start, and wait
  w.logGit.status = counted(async (given) => { await statuses; return plain(given); });
  await press("pr-refresh");
  const at = most;
  held.answer();
  statuses.answer();
  await show();
  expect([at, most, quiet([ID(4), ID(5)])]).toEqual([4, 4, 2]);
});

// ---- the columns ----

const click = async (oid) => { val(byId(draw(), "log-rows"), "on_item_click")(oid, cx); await show(); };

test("at 1,300 there are three columns: the list (224), the log over a 290 px diff, and the details (320)", async () => {
  await win(1300);
  expect(parts()).toEqual(["log-nav", "log"]); // the log has the room until a commit is picked
  await click(ID(2));
  expect(parts()).toEqual(["log-nav", "log", "log-detail"]);
  expect([val(nav(), "w"), val(byId(draw(), "log-detail"), "w"), val(byId(draw(), "log-detail-diff"), "h")]).toEqual([224, 320, 290]);
  expect(Boolean(byId(byId(draw(), "log"), "log-detail-diff"))).toBe(true);
  expect(words(byId(draw(), "log-detail"))).toEqual(expect.arrayContaining(["Subject line", "On main"]));
  expect(words(byId(draw(), "log-detail-diff"))).toEqual(expect.arrayContaining(["Changes", "a.js"]));
});

test.each([[1183, false], [1184, true]])("at %i there are three columns: %p", async (width, three) => {
  await win(width);
  await click(ID(2));
  expect(parts().includes("log-detail")).toBe(three);
});

test("at 1,000 the details move under the log, beside the list", async () => {
  await win(1000);
  await click(ID(2));
  expect(parts()).toEqual(["log-nav", "log"]);
  expect(words(byId(byId(draw(), "log"), "log-detail"))).toEqual(expect.arrayContaining(["Subject line", "Changes", "a.js"]));
});

test("under 760 it drills down: the list over the log, then a commit with its files, then a file; Back and Esc step out", async () => {
  await win(700);
  expect(parts()).toEqual(["log-nav", "log"]);
  await click(ID(2));
  expect([Boolean(byId(frame(), "log-back")), words(frame())]).toEqual([true, expect.arrayContaining(["Subject line", "a.js"])]);
  expect([Boolean(byId(frame(), "files")), byId(frame(), "diff")]).toEqual([true, undefined]);
  await press("tree-0");
  expect([byId(frame(), "files"), Boolean(byId(frame(), "diff"))]).toEqual([undefined, true]);
  await press("log-back");
  expect(Boolean(byId(frame(), "files"))).toBe(true);
  expect([key("/"), view.logUi.searching]).toEqual([false, false]); // the search box isn't drawn here
  view.key({ key: "escape", modifiers: {} }, cx);
  await show();
  expect(parts()).toEqual(["log-nav", "log"]);
  view.key({ key: "enter", modifiers: {} }, cx); // the picked commit's details again
  await show();
  expect(Boolean(byId(frame(), "log-back"))).toBe(true);
});

test("under 760, at the file level ↓ moves the file, not the commit; another commit picked there shows Loading… until it's read, then its file; never an empty pane", async () => {
  await win(700);
  w.logGit.diff = patch("x") + patch("y").replaceAll("a.js", "b.js");
  await click(ID(2));
  await press("tree-0");
  view.key({ key: "down", modifiers: {} }, cx);
  await show();
  expect([view.log.picked, view.logDiff.cur.diffs.get("log").fi, view.logUi.level]).toEqual([ID(2), 1, "file"]);
  const held = hold();
  w.logHold = (name) => (name === "show" ? held : undefined);
  view.logGoTo(ID(3), cx); // the commit changes by other means than a key
  await show();
  expect([view.log.picked, view.logUi.level, inside(frame()).filter((child) => !child).length, words(frame())])
    .toEqual([ID(3), "file", 0, ["Loading the commit…"]]);
  w.logHold = undefined;
  held.answer();
  await show();
  expect([inside(frame()).filter((child) => !child).length, Boolean(byId(frame(), "diff")), byId(frame(), "files")]).toEqual([0, true, undefined]);
});

test("under 760, Back from a file closes its find, so the next Esc steps out to the list", async () => {
  await win(700);
  await click(ID(2));
  await press("tree-0");
  await press("find-open");
  const opened = view.logDiff.finding;
  await press("log-back");
  expect([opened, view.logDiff.finding, view.logUi.level]).toEqual([true, false, "commit"]);
  view.key({ key: "escape", modifiers: {} }, cx);
  await show();
  expect(parts()).toEqual(["log-nav", "log"]);
});

// Herdr's h_flex centres its children, and a root without h_full has no height of its own: each column must fill it.
const stretches = (el) => el.calls[0][0] !== "h_flex" || calls(el, "items_stretch").length > 0;
test.each([[1300, "three"], [1000, "two"], [700, "list"], [700, "commit"]])("at %i (%s) the frame is full height, and a row of columns stretches them", async (width, layout) => {
  await win(width);
  if (layout !== "list") await click(ID(2));
  expect([view.logLayout(), calls(frame(), "h_full").length, stretches(frame())]).toEqual([layout, 1, true]);
});

test.each([[1300, "log-detail-diff"], [1000, "log-detail"]])("at %i the diff's row of the file tree and the file stretches them", async (width, id) => {
  await win(width);
  await click(ID(2));
  const rows = all(byId(draw(), id)).filter((e) => e?.calls?.[0][0] === "h_flex" && calls(e, "flex_1").length && val(e, "min_h") === 0);
  expect([rows.length, rows.every(stretches)]).toEqual([1, true]);
});

// ---- the panel ----

async function panel(width) {
  heads = { a: ID(2) };
  checks = { heads: [], verdict: () => ({ code: 0, stdout: "", stderr: "" }) };
  await goLog({ saved: {}, width });
  w.logGit = { ...GIT };
  await pick("log");
}
const parentOf = (id) => all(draw()).find((el) => inside(el).some((child) => val(child, "id") === id));

test.each([1099, 760])("the panel at %i: the log over the details, with no list and no checks", async (width) => {
  await panel(width);
  await click(ID(2));
  expect([parentOf("log-detail")?.calls[0][0], byId(draw(), "log-nav"), byId(draw(), "log-back"), checks.heads]).toEqual(["v_flex", undefined, undefined, []]);
  expect(words(byId(draw(), "log-detail"))).toEqual(expect.arrayContaining(["Subject line", "a.js"]));
});

test("the panel under 480 drills down as the window does, without the list: the log, a commit with its files, then a file; Back and Esc step out", async () => {
  await panel(470);
  expect([val(frame(), "id"), byId(draw(), "log-detail")]).toEqual(["log", undefined]);
  await click(ID(2));
  expect([Boolean(byId(frame(), "log-back")), Boolean(byId(frame(), "files")), byId(frame(), "diff"), byId(draw(), "log-nav")]).toEqual([true, true, undefined, undefined]);
  await press("tree-0");
  expect([byId(frame(), "files"), Boolean(byId(frame(), "diff"))]).toEqual([undefined, true]);
  await press("log-back");
  expect(Boolean(byId(frame(), "files"))).toBe(true);
  view.key({ key: "escape", modifiers: {} }, cx);
  await show();
  expect([val(frame(), "id"), byId(draw(), "log-back")]).toEqual(["log", undefined]);
  view.key({ key: "enter", modifiers: {} }, cx);
  await show();
  expect([Boolean(byId(frame(), "log-back")), checks.heads]).toEqual([true, []]);
});

test.each([[479, "commit"], [760, "over"], [1099, "over"], [1100, "beside"], [null, "over"]])("the panel at %p (%s) is full height, and a row of columns stretches them", async (width, layout) => {
  await panel(width ?? 1200);
  if (width === null) Object.assign(view, { width: undefined }); // the first draw: no size yet
  await click(ID(2));
  expect([view.logLayout(), calls(frame(), "h_full").length, stretches(frame())]).toEqual([layout, 1, true]);
});

const fileColumn = () => byId(draw(), "log-file");
test.each([[1100, 658, 440], [1147, 705, 440], [1433, 840, 591]])("the panel at %i: the log with the commit and its files under it, beside the file alone (%i px), rows %i px; no list and no checks", async (width, file, row) => {
  await panel(width);
  expect(val(frame(), "id")).toBe("log"); // the log has the room until a commit is picked
  await click(ID(2));
  const log = byId(draw(), "log"), right = fileColumn();
  expect([parts(), val(right, "w"), calls(right, "border_l").length, view.logRowWidth()]).toEqual([["log", "log-file"], file, 1, row]);
  expect([Boolean(byId(log, "files")), byId(log, "diff"), byId(right, "files"), Boolean(byId(right, "diff"))]).toEqual([true, undefined, undefined, true]);
  expect([byId(draw(), "log-nav"), byId(draw(), "log-back"), checks.heads]).toEqual([undefined, undefined, []]);
  expect(words(byId(log, "log-detail"))).toEqual(expect.arrayContaining(["Subject line", "On main", "Changes", "a.js"]));
});

test.each([["loads", { hold: true }, "Loading the commit…"], ["fails", { diff: { code: 128, stdout: "", stderr: "fatal: bad diff" } }, "fatal: bad diff"], ["has no changes", { diff: "" }, "No changes"]])(
  "the panel at 1,147: a commit that %s keeps the log 440 wide and says so once, under it; the file column stays, blank", async (_what, { hold: held, ...git }, said) => {
    await panel(1147);
    Object.assign(w.logGit, git);
    const wait = hold();
    if (held) w.logHold = (name) => (name === "show" ? wait : undefined);
    await click(ID(2));
    const blank = inside(fileColumn()).every((el) => val(el, "id") === "log-size-log"); // only its divider's strip
    expect([view.logRowWidth(), val(fileColumn(), "w"), blank, words(draw()).filter((x) => x === said).length]).toEqual([440, 705, true, 1]);
    w.logHold = undefined;
    wait.answer();
    await show();
  });

test("the panel at 1,147: a click in the tree on the left changes the file on the right; Esc, then ↓ picks the next commit and the column stays", async () => {
  await panel(1147);
  w.logGit.diff = patch("x") + patch("y").replaceAll("a.js", "b.js");
  await click(ID(2));
  await press("tree-1");
  expect([words(fileColumn()).includes("b.js"), words(fileColumn()).includes("a.js")]).toEqual([true, false]);
  view.key({ key: "escape", modifiers: {} }, cx); // the files had the keys (log-arrows.test.js)
  view.key({ key: "down", modifiers: {} }, cx);
  await show();
  expect([view.log.picked, view.logLayout(), parts(), view.logRowWidth()]).toEqual([ID(3), "beside", ["log", "log-file"], 440]);
});

test.each([[470, "list"], [860, "over"], [1147, "beside"]])("Show in Git log in the panel at %i (%s): the head commit is picked, with its details from 480", async (width, layout) => {
  await panel(width);
  view.openLog({ id: view.changesPane.cur.id }, { ref: null, oid: ID(2) }, cx);
  await show();
  expect([view.tab, view.log.picked, view.logLayout()]).toEqual(["log", ID(2), layout]);
  const details = byId(draw(), "log-detail");
  if (width < 480) expect([val(frame(), "id"), details]).toEqual(["log", undefined]); // the list, its row picked
  else expect(words(details)).toEqual(expect.arrayContaining(["Subject line"]));
  if (width === 1147) expect(parts()).toEqual(["log", "log-file"]);
});

const resize = async (width) => { val(byId(draw(), "pr-review"), "on_size_change")({ width }, cx); await show(); };
test("after the panel's layout changes, the picked row scrolls back into view, never by a draw; a width in the same layout doesn't scroll", async () => {
  await panel(860);
  await click(ID(3));
  const scrolled = [], list = view.logList;
  let drawing = false;
  view.logUi.scroll = { scroll_to_item: (i) => scrolled.push([i, drawing]) };
  view.logList = function (...args) { drawing = true; try { return list.apply(this, args); } finally { drawing = false; } };
  const at = view.log.data.rows.findIndex(({ oid }) => oid === ID(3));
  await resize(900);
  expect([view.logLayout(), scrolled]).toEqual(["over", []]);
  await resize(1147);
  expect([view.logLayout(), scrolled]).toEqual(["beside", [[at, false]]]);
  await resize(470);
  expect([view.logLayout(), scrolled]).toEqual(["commit", [[at, false], [at, false]]]);
});

test("the window keeps the details' loading and error states, and Try again, in its own column", async () => {
  await win(1300);
  w.logGit.show = { code: 128, stdout: "", stderr: "fatal: bad object" };
  await click(ID(2));
  expect([words(byId(draw(), "log-detail")), Boolean(byId(draw(), "log-detail-retry")), byId(draw(), "log-detail-diff")])
    .toEqual([["fatal: bad object", "Try again"], true, undefined]);
});

// ---- real Git ----

const { ROOT, gitIn, newRepo, run } = gitFolder("log-nav-");
// Git as a check runs it (navArgs), only with commands the read-only check allows.
const asChecked = (dir) => async (args) => {
  const full = navArgs(args);
  if (!allowed(full.slice(READ.length))) throw new Error(`not read-only: ${JSON.stringify(full)}`);
  return run(dir, full);
};
const objects = (dir) => readdirSync(join(dir, ".git", "objects"), { recursive: true }).length;

test("a check that writes loose objects doesn't change the fingerprint", async () => {
  const { dir, g } = newRepo("conflict");
  writeFileSync(join(dir, "f"), "base\n");
  g("add", "f");
  g("commit", "-q", "-m", "base");
  g("switch", "-q", "-c", "side");
  writeFileSync(join(dir, "f"), "side\n");
  g("commit", "-q", "-am", "side");
  const side = g("rev-parse", "HEAD");
  g("switch", "-q", "main");
  writeFileSync(join(dir, "f"), "main\n");
  g("commit", "-q", "-am", "main");
  const main = g("rev-parse", "HEAD"), git = gitIn(dir), pause = async () => {}, trees = [{ path: dir, bare: false, prunable: false, unsure: false }];
  const before = [await fingerprint(git, trees, pause), objects(dir)];
  const got = await conflictsWith(asChecked(dir), main, side, new Map());
  expect(got).toEqual({ files: 1 });
  expect(objects(dir)).toBeGreaterThan(before[1]);
  expect(await fingerprint(git, trees, pause)).toBe(before[0]);
});

test("a merge driver of the person's own, named by the repo's .gitattributes: it never runs and the conflict still shows; without --attr-source it runs and hides it", async () => {
  const { dir, g } = newRepo("driver");
  const put = (files) => Object.entries(files).forEach(([name, text]) => writeFileSync(join(dir, name), text));
  put({ f: "a\nb\nc\n", "g.t": "1\n", ".gitattributes": "* merge=m\n" });
  g("add", "f", "g.t", ".gitattributes");
  g("commit", "-q", "-m", "base");
  g("switch", "-q", "-c", "side");
  put({ f: "a\nside\nc\n", "g.t": "side\n" });
  g("commit", "-q", "-am", "side");
  const side = g("rev-parse", "HEAD");
  g("switch", "-q", "main");
  put({ f: "a\nmain\nc\n", "g.t": "main\n" });
  g("commit", "-q", "-am", "main");
  const ran = join(ROOT, "driver-ran");
  g("config", "merge.m.driver", `echo merge >> '${ran}'; exit 0`); // it "resolves" every conflict
  const main = g("rev-parse", "HEAD");
  expect([await conflictsWith(asChecked(dir), main, side, new Map()), existsSync(ran)]).toEqual([{ files: 2 }, false]);
  const without = (args) => asChecked(dir)(args.filter((arg) => !arg.startsWith("--attr-source=")));
  const control = await conflictsWith((args) => (isMergeCheck(args) ? without(args) : asChecked(dir)(args)), main, side, new Map());
  expect([control, existsSync(ran)]).toEqual([null, true]); // so the test can fail
});

// ---- the dividers ----

// A drag on a divider's strip: pressed at (100, 100), moved by dx, dy with the button held, then let go in the window (or
// with `out`, outside it: the next move comes with no button).
const strip = (which) => byId(draw(), `log-size-${which}`);
const handler = (el, name) => calls(el, name).find(([, b]) => b === "left").at(-1);
function drag(which, dx, dy = 0, out = false) {
  handler(strip(which), "on_mouse_down")({ position: { x: 100, y: 100 } }, cx);
  val(strip(which), "on_window_mouse_move")({ position: { x: 100 + dx, y: 100 + dy }, pressed_button: "left" }, cx);
  if (out) val(strip(which), "on_window_mouse_move")({ position: { x: 0, y: 0 } }, cx);
  else handler(strip(which), "on_window_mouse_up")({}, cx);
}
const sizes = () => [val(nav(), "w"), val(byId(draw(), "log-detail"), "w"), val(byId(draw(), "log-detail-diff"), "h"), view.logRowWidth()];

test("the window's three dividers drag: the list wider, the details wider, the diff taller; the log takes what's left, and each is kept once let go", async () => {
  await win(1300);
  await click(ID(2));
  expect(sizes()).toEqual([224, 320, 290, 753]);
  expect(["list", "details", "diff"].map((which) => [which, calls(strip(which), "cursor_ew_resize").length, calls(strip(which), "cursor_ns_resize").length]))
    .toEqual([["list", 1, 0], ["details", 1, 0], ["diff", 0, 1]]);
  // each at its column's left edge, beside the log (the log's scrollbar is on its right edge)
  expect(["list", "details"].map((which) => [val(parentOf(`log-size-${which}`), "id"), val(strip(which), "w"), val(strip(which), "left")]))
    .toEqual([["log", 4, 0], ["log-detail", 4, 0]]);
  drag("list", 50);
  expect([sizes(), w.saved["pr-review.log-sizes"]]).toEqual([[274, 320, 290, 703], { list: 274 }]);
  drag("details", -40); // to the left: the details grow
  drag("diff", 0, -60); // up: the diff grows
  expect([sizes(), w.saved["pr-review.log-sizes"]]).toEqual([[274, 360, 350, 663], { list: 274, details: 360, diff: 350 }]);
  await win(1300, { saved: { "pr-review.wsize": [1300, 800], "pr-review.log-sizes": { list: 274, details: 360, diff: 350 } } }); // the next window
  await click(ID(2));
  expect(sizes()).toEqual([274, 360, 350, 663]);
});

test("a drag stops at each limit: the list 160 to 400, the details from 240 while the log keeps 400, the diff 120 to the window's height less 300", async () => {
  await win(1300);
  await click(ID(2));
  drag("list", 500);
  drag("details", -500);
  drag("diff", 0, -900);
  expect(sizes()).toEqual([400, 497, 500, 400]);
  drag("list", -900);
  drag("details", 900);
  drag("diff", 0, 900);
  expect([sizes(), w.saved["pr-review.log-sizes"]]).toEqual([[160, 240, 120, 897], { list: 160, details: 240, diff: 120 }]);
});

test("a drag let go outside the window ends at the next move and is kept; a move with no drag changes nothing", async () => {
  await win(1300);
  await click(ID(2));
  val(strip("list"), "on_window_mouse_move")({ position: { x: 300, y: 0 }, pressed_button: "left" }, cx);
  expect([sizes()[0], w.saved["pr-review.log-sizes"]]).toEqual([224, undefined]);
  drag("list", 30, 0, true);
  expect([view.logSizes.drag, sizes()[0], w.saved["pr-review.log-sizes"]]).toEqual([null, 254, { list: 254 }]);
  delete w.saved["pr-review.log-sizes"];
  drag("details", 0); // a click: nothing to keep
  expect([view.logSizes.drag, w.saved["pr-review.log-sizes"]]).toEqual([null, undefined]);
});

test("a kept size that isn't a number is no size: the default", async () => {
  await win(1300, { saved: { "pr-review.wsize": [1300, 800], "pr-review.log-sizes": { list: null, details: "wide", diff: Number.NaN } } });
  await click(ID(2));
  expect(sizes()).toEqual([224, 320, 290, 753]);
});

test("the panel's divider between the log and the file drags, from 320 to the panel less 322 for the file; a panel saves only its own", async () => {
  await panel(1147);
  w.saved["pr-review.log-sizes"] = { list: 300 }; // a window's, saved since this panel opened
  await click(ID(2));
  expect([view.logRowWidth(), val(fileColumn(), "w"), val(parentOf("log-size-log"), "id"), val(strip("log"), "left")]).toEqual([440, 705, "log-file", 0]);
  drag("log", 100);
  expect([view.logRowWidth(), val(fileColumn(), "w"), w.saved["pr-review.log-sizes"]]).toEqual([540, 605, { list: 300, log: 540 }]);
  drag("log", 900);
  expect([view.logRowWidth(), val(fileColumn(), "w")]).toEqual([825, 320]);
  drag("log", -900);
  expect([view.logRowWidth(), val(fileColumn(), "w")]).toEqual([320, 825]);
});

test.each([[700, "list"], [1000, "two"]])("in the window at %i (%s) only the list's divider shows; under 760 the list is over the log, so none", async (width, layout) => {
  await win(width);
  await click(ID(2));
  if (layout === "list") view.navBack();
  expect([view.logLayout(), ...["list", "details", "diff", "log"].map((which) => Boolean(strip(which)))]).toEqual([layout, layout === "two", false, false, false]);
});
