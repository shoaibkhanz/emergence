// What PR review draws, in each state: its words (a tooltip as "[…]") and its elements' ids, in order, through the real
// init() and render(), with stand-ins for Herdr's modules (mods/stand-ins.js), gh and git. And its methods, by name: a
// file called …-view.js adds its own to PrReview.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { readdirSync } from "node:fs";
import { stand, colors, initCx, textBox, booking } from "../stand-ins.js";
import { all, byId, calls, inside, tick } from "../sidebar-setup.js";
const { InputState, TextareaState, TextView } = await import("gpui-base");
const { default: PrReview } = await import("./main.js");
const { SAFE } = await import("./ui.js");

const METHODS = ["init", "close", "yields", "shown", "poll", "sync", "textarea", "dismiss", "popOut", "back", "focusInfo", "syncTarget", "loadRepo", "loadPRs",
  "open", "baseOf", "headOf", "compareTitle", "diffText", "openBase", "pickBase", "closeBase", "bases", "baseRow", "basePicker", "sideChip", "comparePR",
  "swapSides", "applyDiff", "pickCommit", "fetchThreads", "loadThreads", "catchUp", "refresh", "leave", "enter", "dropWork", "unfocus", "post", "act", "startDraft",
  "dropDraft", "saveDraft", "key", "listShows", "openFiles", "side", "pickFile", "stepFile", "findable", "openFind", "closeFind", "hits", "jump", "findBar",
  "coded", "partsOf", "mouseUp", "barMove", "grip", "resizeMove", "render", "iconBtn", "header", "quiet", "empty", "button", "link", "chip", "stateChip", "counts", "rail",
  "entryInfo", "threadsBanner", "main", "paneToggle", "paneView", "talkView", "postTalk", "commitList", "commitBar", "detail", "treeColumn", "layout", "canExpand",
  "gapAt", "tailLeft", "expand", "expandAll", "gapRow", "diff", "measured", "item", "fileHead", "tagRow", "splitRoom", "splitOn", "row", "pair", "line", "composerCard",
  "thread", "comment", "commentActs", "editBox"];

describe("PrReview's methods", () => {
  test("none is missing", () => {
    const own = Object.getOwnPropertyNames(PrReview.prototype);
    expect(METHODS.filter((name) => !own.includes(name))).toEqual([]);
  });
  // Object.keys() has those Object.assign adds. One it replaces, a method of the class, still isn't there.
  test("each one in a view file is added as it is, is in no other view file, and replaces none in the class", async () => {
    const files = await Promise.all(readdirSync(import.meta.dir).filter((f) => f.endsWith("-view.js")).map((f) => import(`./${f}`)));
    const added = files.flatMap((file) => Object.values(file)).flatMap(Object.entries);
    expect(added.map(([name]) => name).sort()).toEqual(Object.keys(PrReview.prototype).sort());
    expect(added.filter(([name, method]) => PrReview.prototype[name] !== method)).toEqual([]);
  });
});

const NOW = Date.parse("2026-12-01T12:00:00Z"), ago = (hours) => new Date(NOW - hours * 3600000).toISOString();

const TAX = `diff --git a/api/v1/tax.js b/api/v1/tax.js
--- a/api/v1/tax.js
+++ b/api/v1/tax.js
@@ -3,4 +3,5 @@ import round
 const RATE = 0.2;
-const tax = (n) => n * RATE;
+const tax = (n) =>
+\tround(n * RATE);
 export { tax };
 // rates
@@ -20,2 +21,3 @@ rates
 const a = 1;
+const b = 2;
 const c = 3;
`;
const NEW = `diff --git a/web/new.js b/web/new.js
new file mode 100644
--- /dev/null
+++ b/web/new.js
@@ -0,0 +1,1 @@
+hello
`;
const DIFF = `${TAX}${NEW}diff --git a/docs/old.md b/docs/old.md
deleted file mode 100644
--- a/docs/old.md
+++ /dev/null
@@ -1,1 +0,0 @@
-bye
diff --git a/docs/intro.md b/docs/guide.md
rename from docs/intro.md
rename to docs/guide.md
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
diff --git a/rows.json b/rows.json
`; // rows.json is too large: it's listed with no lines

const pr = (number, title, more) => ({ number, title, state: "OPEN", isDraft: false, author: { login: "ann" }, additions: 5, deletions: 2,
  updatedAt: ago(number), headRefName: `feat/${number}`, baseRefName: "main", headRefOid: "head7", ...more });
const PRS = [pr(7, "Fix the tax"), pr(8, "Add a search", { isDraft: true }), pr(9, "Set up", { state: "MERGED", author: { login: "bob" } })];
const note = (databaseId, login, body, more) => ({ id: `c${databaseId}`, databaseId, body, author: { login }, createdAt: ago(databaseId), ...more });
const MINE = { viewerCanUpdate: true, viewerCanDelete: true }, badge = (tag, colour) => `![${tag}](https://img.shields.io/badge/${tag}-${colour})\n`;
const thread = (id, more, ...nodes) => ({ id, path: "api/v1/tax.js", diffSide: "RIGHT", isResolved: false, isOutdated: false, line: null, comments: { nodes }, ...more });
const THREADS = [
  thread("open", { line: 5, startLine: 4 }, note(1, "bob", `${badge("nit", "purple")}Why round?`, MINE), note(2, "ann", "@bob cents")),
  thread("done", { line: 22, isResolved: true }, note(3, "cy", "Is b used?\nAnywhere?")),
  thread("loose", { isOutdated: true, originalLine: 41, originalStartLine: 40 },
    note(4, "cy", "Drop this", { diffHunk: "@@ -40,2 +40,2 @@\n let x;\n-let y;\n+let z;", originalCommit: { oid: "gone" } })),
];
const review = (nodes = []) => ({ data: { repository: { pullRequest: { headRefOid: "head7", body: "Rounds it.", createdAt: ago(50), author: { login: "ann" },
  comments: { nodes: [note(5, "bob", `${badge("question", "blue")}Which rate?`, MINE)] }, reviewThreads: { nodes },
  reviews: { nodes: [{ id: "r1", body: "", state: "APPROVED", author: { login: "cy" }, submittedAt: ago(1) }] } } } } });

// What each command answers: text, data (as JSON), an Error (it fails), or a promise of one. The longest start counts.
const ANSWERS = {
  "git rev-parse --show-toplevel": "/r/shop\n", "git branch --show-current": "feat/7\n", "git remote get-url origin": "git@github.com:acme/shop.git\n",
  "git rev-parse --verify": "", "git merge-base": "base1\n", "git diff": NEW, "git show --format=": NEW, "git show": "one\ntwo\n", sh: "one\ntwo\n",
  "git log": `1111111aaa\tann\t${ago(30)}\tRound it\n2222222bbb\tbob\t${ago(3)}\tAdd b\n`,
  "git for-each-ref": [["heads/feat/7", 1], ["heads/main", 2], ["remotes/origin/HEAD", 2], ["remotes/origin/main", 26], ["heads/spike", 99]]
    .map(([ref, hours]) => `refs/${ref}\t${ago(hours)}\n`).join(""),
  "gh repo view": { nameWithOwner: "acme/shop", url: "https://github.com/acme/shop", defaultBranchRef: { name: "main" } },
  "gh pr list": PRS, "gh pr list --state all --limit 100 --search tax": [PRS[0]], "gh pr view 7": PRS[0], "gh pr diff 7": DIFF,
  "gh pr view 7 --json commits": { commits: [{ oid: "1111111aaa", messageHeadline: "Round it", authors: [{ login: "ann" }], committedDate: ago(30) },
    { oid: "2222222bbb", messageHeadline: "Add b", authors: [{ login: "bob" }], committedDate: ago(3) }] },
  "gh api graphql": review(), "gh api repos/acme/shop/compare": { status: "diverged", files: [] }, "gh api -X": {},
  "gh api -H Accept: application/vnd.github.diff": NEW,
  "gh api -H Accept: application/vnd.github.raw": Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join("\n"),
};
const never = new Promise(() => {});
// gh's own arguments: every command after the lookup names the repository it loaded (gh pr's -R, gh api's --hostname),
// and that's left out here. One that names another, or none, matches no answer.
const LOADED = { pr: [2, "-R", "github.com/acme/shop"], api: [1, "--hostname", "github.com"] };
function named(args) {
  const [at, flag, value] = LOADED[args[0]] ?? [];
  if (!flag) return args;
  return args[at] === flag && args[at + 1] === value ? args.toSpliced(at, 2) : ["unnamed", ...args];
}

let view, cx, saved, afters, real;
// A view, drawn once it has loaded. width: the panel's. over: what Herdr answers instead.
async function start({ panel = true, width = 1400, shares = {}, answers = {}, over = {} } = {}) {
  const says = { ...ANSWERS, ...answers };
  saved = { ...shares };
  afters = [];
  cx = Object.assign(initCx(), { sleep: async () => {}, stop_propagation() {} });
  cx.timer.after = booking(() => afters);
  stand.herdr = {
    props: () => (panel ? { panel: true } : { placed: true, overlay: "o1" }), shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    layout: () => ({ id: "root", children: [{ id: "panel", size: { px: 860 }, children: [{ id: "panel-body", active: "prs" }] }] }),
    focused: () => ({ cwd: "/r/shop", space: "s1" }), panes: () => [], spaces: () => [{ id: "s1" }], theme: () => colors, settings: () => ({ zoom: 1 }),
    nextCommand: () => never, run() {}, openOverlay: () => "o2", closeOverlay() {},
    exec: async (program, all) => {
      if (program === "git") expect(all.slice(0, SAFE.length)).toEqual(SAFE);
      const args = program === "git" ? all.slice(SAFE.length) : program === "gh" ? named(all) : all;
      const line = [program, ...args].join(" "), key = Object.keys(says).filter((k) => line.startsWith(k)).sort((a, b) => b.length - a.length)[0];
      const answer = await says[key];
      if (answer === undefined || answer instanceof Error) return { code: 1, stdout: "", stderr: answer?.message ?? `no answer for ${line}` };
      return { code: 0, stdout: typeof answer === "string" ? answer : JSON.stringify(answer), stderr: "" };
    },
    ...over,
  };
  view = Object.create(PrReview.prototype);
  view.init({}, cx);
  Object.assign(view, { diffH: 2000 }, panel && { width }); // tall enough for every line
  view.render(cx);
  await tick();
}
// Calls a handler of the element with that id, as a press there does.
async function fire(id, handler, e) {
  calls(byId(view.render(cx), id), handler).at(-1).at(-1)({ modifiers: {}, position: { x: 0, y: 0 }, ...e }, cx);
  await tick();
}
const press = async (...ids) => { for (const id of ids) await fire(id, "on_click"); };
const select = async (from, to) => { await fire(from, "on_mouse_down"); await fire(to, "on_mouse_move"); await fire("pr-review", "on_mouse_up"); };

// A view's parts: its header, the PR list (beside a PR), and the rest.
const parts = (root) => inside(byId(root, "pr-review"));
const header = (root) => parts(root)[0], rail = (root) => inside(parts(root)[1])[0], rest = (root) => inside(parts(root)[1]).at(-1);
const under = (root) => { const last = inside(rest(root)).at(-1); return calls(last, "id")[0]?.[1] !== "files-and" || byId(last, "files-list") ? last : inside(last).at(-1); }; // what's under a PR's header: the file alone, when its list is hidden

beforeEach(() => {
  real = { window: globalThis.window, input: InputState.new, textarea: TextareaState.new, markdown: TextView.markdown };
  globalThis.window = { viewport_size: () => ({ width: 2000, height: 1000 }) }; // GPUI's
  setSystemTime(NOW);
  // As in Herdr, each text box is its own, and Markdown has an id and draws its text.
  InputState.new = TextareaState.new = ({ value = "" }) => {
    const box = Object.assign(textBox(cx), { release() {}, set_selected_range() {} });
    box.set_value(value);
    return box;
  };
  TextView.markdown = (id, text) => real.markdown().id(id).child(text);
});
afterEach(() => {
  setSystemTime();
  globalThis.window = real.window;
  InputState.new = real.input;
  TextareaState.new = real.textarea;
  TextView.markdown = real.markdown;
});

const OPEN = ["rail-1"], LOCAL = ["rail-0"], WITH_THREADS = { "gh api graphql": review(THREADS) };
const NARROW = { width: 340 }, SPLIT = { "pr-review.split": true };

// What many states say: the PR list, a PR's header and tree, its files' headers and lines, and so on.
const LIST = ["[Changes on feat/7 against main]", "Compare branches", "feat/7 → main", "Pull requests", "Open", "Closed", "All"];
const FACTS = ["#7", "[Fix the tax]", "Fix the tax", "Open", "ann, 7h ago", "[feat/7 into main]", "feat/7 into main"], PR = ["[Hide pull requests  ⌘\\]", ...FACTS];
const ELSEWHERE = ["[Open feat/7 against main in Compare branches, to swap them or pick another base]", "Compare branches", "[Show feat/7 in the Git log, at the PR's head commit]", "Show in Git log"];
const PANES = ["[The conversation: the description, comments on the PR and reviews]", "Conversation 2", "[Commit history: review one commit at a time]", "2 commits"];
const TREE = ["api/v1", "[api/v1/tax.js]", "tax.js", "+3", "−1", "docs", "[docs/guide.md]", "guide.md", "[docs/old.md]", "old.md", "+0", "−1", "web",
  "[web/new.js]", "new.js", "+1", "−0", "[logo.png]", "logo.png", "[rows.json]", "rows.json"];
// A PR's own file that can be ticked has a Viewed box; 3 of the PR's 6 files can (not the binary, too large or renamed one).
const BOX = ["[Mark as viewed, on this computer, until the file changes]", "Viewed"], SEEN = "0 of 3 files viewed", FILES = ["6 files, 0 of 3 viewed", "[Hide the files]"];
const TAX_HEAD = ["[api/v1/tax.js]", "tax.js", "api/v1", "+3", "−1", ...BOX, "[Show the whole file]", "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]"];
const NEW_HEAD = ["[web/new.js]", "new.js", "web", "Added", "+1", "−0", ...BOX, "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]"];
const NEW_LINES = ["@@ -0,0 +1,1 @@", "1", "+", "hello"];
const TAX_TOP = ["[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const RATE = 0.2;", "4", "−", "const tax = (n) => n * RATE;",
  "4", "+", "const tax = (n) =>", "5", "+"];
const TAX_END = ["5", "6", "export { tax };", "6", "7", "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const a = 1;",
  "22", "+", "const b = 2;"];
const TAX_LAST = ["21", "23", "const c = 3;", "[Show the rest of the file]", "Rest of the file"];
const LOOSE = ["Outdated · was lines 40–41", "Resolve", "let x;", "−", "let y;", "+", "let z;", "cy", "4h", "Drop this", "Reply…"];
const LABELS = ["Statement", "Question", "Nit", "Minor", "Major"];
const FIND = ["[Previous match  ⇧↵]", "[Next match  ↵]", "[Close  Esc]"];

// go: what's pressed or typed first. of: the part it's about, if not rest. ids: with spaces between.
const STATES = {
  "the PR list": { of: rail,
    says: [...LIST, "Fix the tax", "Open", "[feat/7 → main, by ann]", "#7", "feat/7", "→ main", "7h", "Add a search", "Draft", "[feat/8 → main, by ann]",
      "#8", "feat/8", "→ main", "8h", "Set up", "Merged", "[feat/9 → main, by bob]", "#9", "feat/9", "→ main", "9h"],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list rail-1 pr-pair-7 rail-2 pr-pair-8 rail-3 pr-pair-9" },
  "the PR list, filtered": { of: rail, go: async () => { await press("st-all"); view.search.type("tax"); afters.forEach((t) => t.fn(cx)); await tick(); },
    says: [...LIST, "Fix the tax", "Open", "[feat/7 → main, by ann]", "#7", "feat/7", "→ main", "7h"],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list rail-1 pr-pair-7" },
  "the PR list, loading": { of: rail, answers: { "gh pr list": never },
    says: [...LIST, "Loading pull requests…"],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list" },
  "the PR list, empty": { of: rail, answers: { "gh pr list": [] },
    says: [...LIST, "No open pull requests."],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list" },
  "the PR list, empty with a search": { of: rail, answers: { "gh pr list": [] }, go: async () => { view.cur.search = "tax"; },
    says: [...LIST, "No pull requests match “tax”."],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list" },
  "the PR list, empty, with no default branch from the forge: Git's is used": { of: rail,
    answers: { "gh repo view": { nameWithOwner: "acme/shop", url: "https://github.com/acme/shop" }, "git symbolic-ref": "origin/trunk\n", "gh pr list": [] },
    says: [...LIST.map((x) => x.replace("main", "trunk")), "No open pull requests."],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list" },
  "the PR list, with an error": { of: rail, answers: { "gh pr list": new Error("gh: not signed in") },
    says: [...LIST, "gh: not signed in"],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list" },
  "no PR open": {
    says: ["Pick a pull request, or Compare branches, to see its changes."],
    ids: "" },
  "a PR's files and the first one's diff": { go: () => press(...OPEN),
    says: [...PR, "+4", "−2", ...PANES, ...ELSEWHERE, ...FILES, ...TREE, ...TAX_HEAD, "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines",
      "3", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round",
      "(n * RATE);", "5", "6", "export", " { tax };", "6", "7", "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21",
      "const", " a = ", "1", ";", "22", "+", "const", " b = ", "2", ";", "21", "23", "const", " c = ", "3", ";", "[Show the rest of the file]",
      "Rest of the file"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log files-and files-list files-hide files tree-0 tree-1 " +
      "tree-2 tree-3 tree-4 tree-5 tree-6 tree-7 tree-8 file-head file-name file-viewed expand-all find-open wrap split file--1 file-1 diff r-0-0 " +
      "r-0-1 r-0-2 r-0-3 r-0-4 r-0-5 r-0-6 r-0-7 r-0-8 r-0-9 r-0-10 tail-0" },
  "side by side": { of: under, shares: SPLIT, go: () => press(...OPEN, "files-hide"),
    says: ["[Show the files]", "6 files", "[api/v1/tax.js]", "tax.js", "api/v1", "+3", "−1", ...BOX, "[Show the whole file]", "[Find  ⌘F]",
      "[One line each]", "[Unified diff]", "[Previous file  ↑]", "[Next file  ↓]", "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines",
      "3", "const", " RATE = ", "0.2", ";", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const",
      " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "5", "export", " { tax };", "6", "export", " { tax };", "6", "// rates", "7", "// rates",
      "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "const", " a = ", "1", ";", "21", "const", " a = ", "1", ";", "22", "+",
      "const", " b = ", "2", ";", "21", "const", " c = ", "3", ";", "23", "const", " c = ", "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff r-0-0 p-0-1-1 p-0-1-1-l p-0-1-1-r p-0-2-3 " +
      "p-0-2-3-l p-0-2-3-r p-0-null-4 p-0-null-4-r p-0-5-5 p-0-5-5-l p-0-5-5-r p-0-6-6 p-0-6-6-l p-0-6-6-r r-0-7 p-0-8-8 p-0-8-8-l p-0-8-8-r " +
      "p-0-null-9 p-0-null-9-r p-0-10-10 p-0-10-10-l p-0-10-10-r tail-0" },
  "loading a PR": { answers: { "gh pr diff 7": never }, go: () => press(...OPEN),
    says: [...PR, ...PANES, ...ELSEWHERE, "Loading diff…"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log" },
  "a PR too large to show": { answers: { "gh pr diff 7": new Error("the diff exceeded 20000 lines") }, go: () => press(...OPEN),
    says: [...PR, ...PANES, ...ELSEWHERE, "the diff exceeded 20000 lines"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log" },
  "hidden lines, shown": { of: under, go: () => press(...OPEN, "files-hide", "r-0-7", "expand-all"),
    says: ["[Show the files]", "6 files", "[api/v1/tax.js]", "tax.js", "api/v1", "+3", "−1", ...BOX, "[Find  ⌘F]", "[One line each]", "[Side by side]",
      "[Previous file  ↑]", "[Next file  ↓]", "1", "1", "line 1", "2", "2", "line 2", "@@ -3,4 +3,5 @@ import round", "3", "3", "const", " RATE = ", "0.2",
      ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "5", "6", "export",
      " { tax };", "6", "7", "// rates", "7", "8", "line 8", "8", "9", "line 9", "9", "10", "line 10", "10", "11", "line 11", "11", "12", "line 12", "12",
      "13", "line 13", "13", "14", "line 14", "14", "15", "line 15", "15", "16", "line 16", "16", "17", "line 17", "17", "18", "line 18", "18", "19",
      "line 19", "19", "20", "line 20", "@@ -20,2 +21,3 @@ rates", "20", "21", "const", " a = ", "1", ";", "22", "+", "const", " b = ", "2", ";", "21", "23",
      "const", " c = ", "3", ";", "22", "24", "line 24", "23", "25", "line 25"],
    ids: "file-head files-show file-name file-viewed find-open wrap split file--1 file-1 diff r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 r-0-5 r-0-6 r-0-7 r-0-8 " +
      "r-0-9 r-0-10 r-0-11 r-0-12 r-0-13 r-0-14 r-0-15 r-0-16 r-0-17 r-0-18 r-0-19 r-0-20 r-0-21 r-0-22 r-0-23 r-0-24 r-0-25 r-0-26 r-0-27" },
  "hidden lines that can't be shown": { of: under, answers: { "gh api -H Accept: application/vnd.github.raw": new Error("not found") }, go: () => press(...OPEN, "files-hide", "r-0-7"),
    says: ["[Show the files]", "6 files", "[api/v1/tax.js]", "tax.js", "api/v1", "Couldn't show more: not found", "+3", "−1", ...BOX,
      "[Show the whole file]", "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]", "[Show 2 unchanged lines]",
      "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const",
      " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "5", "6", "export", " { tax };", "6", "7", "// rates", "[Show 13 unchanged lines]",
      "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1", ";", "22", "+", "const", " b = ", "2", ";", "21", "23", "const", " c = ",
      "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 r-0-5 r-0-6 " +
      "r-0-7 r-0-8 r-0-9 r-0-10 tail-0" },
  "threads: open, resolved and loose": { of: under, answers: WITH_THREADS, go: () => press(...OPEN, "files-hide"),
    says: ["[Show the files]", "6 files", ...TAX_HEAD, "Outdated · was lines 40–41", "Resolve", "let", " x;", "−", "let", " y;", "+", "let", " z;", "cy",
      "4h", "Drop this", "Reply…", "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ", "0.2", ";", "4",
      "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "Lines 4–5", "Resolve", "bob",
      "Nit", "1h", "Edit", "Delete", "Why round?", "ann", "2h", "[@bob](https://github.com/bob) cents", "Reply…", "5", "6", "export", " { tax };", "6", "7",
      "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1", ";", "22", "+", "const", " b = ",
      "2", ";", "Resolved", "cy", "Is b used?", "1 comment", "21", "23", "const", " c = ", "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff th-loose res-loose hunk-loose-0 hunk-loose-1 " +
      "hunk-loose-2 md-c4 reply-loose r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 th-open res-open edit-1 del-1 md-c1 md-c2 reply-open r-0-5 r-0-6 r-0-7 r-0-8 " +
      "r-0-9 th-done thr-done r-0-10 tail-0" },
  "a resolved thread, opened, with a comment to delete and a reply, side by side": { of: under, shares: SPLIT, answers: WITH_THREADS,
    go: () => press(...OPEN, "files-hide", "thr-done", "del-1", "reply-open"),
    says: ["[Show the files]", "6 files", "[api/v1/tax.js]", "tax.js", "api/v1", "+3", "−1", ...BOX, "[Show the whole file]", "[Find  ⌘F]",
      "[One line each]", "[Unified diff]", "[Previous file  ↑]", "[Next file  ↓]", "Outdated · was lines 40–41", "Resolve", "let", " x;", "−", "let", " y;",
      "+", "let", " z;", "cy", "4h", "Drop this", "Reply…", "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "const", " RATE = ",
      "0.2", ";", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ",
      "round", "(n * RATE);", "Lines 4–5", "Resolve", "bob", "Nit", "1h", "Delete this comment?", "Delete", "Keep", "Why round?", "ann", "2h",
      "[@bob](https://github.com/bob) cents", ...LABELS, "Cancel", "Reply", "5", "export", " { tax };", "6", "export", " { tax };", "6", "// rates", "7",
      "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "const", " a = ", "1", ";", "21", "const", " a = ", "1", ";",
      "22", "+", "const", " b = ", "2", ";", "Line 22", "Resolved", "Unresolve", "cy", "3h", "Is b used?\nAnywhere?", "Reply…", "21", "const", " c = ", "3",
      ";", "23", "const", " c = ", "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff th-loose res-loose hunk-loose-0 hunk-loose-1 " +
      "hunk-loose-2 md-c4 reply-loose r-0-0 p-0-1-1 p-0-1-1-l p-0-1-1-r p-0-2-3 p-0-2-3-l p-0-2-3-r p-0-null-4 p-0-null-4-r th-open res-open " +
      "del-yes-1 del-no-1 md-c1 md-c2 reply-open-tag-statement reply-open-tag-question reply-open-tag-nit reply-open-tag-minor reply-open-tag-major " +
      "reply-open reply-cancel-open reply-send-open p-0-5-5 p-0-5-5-l p-0-5-5-r p-0-6-6 p-0-6-6-l p-0-6-6-r r-0-7 p-0-8-8 p-0-8-8-l p-0-8-8-r " +
      "p-0-null-9 p-0-null-9-r th-done thr-done res-done md-c3 reply-done p-0-10-10 p-0-10-10-l p-0-10-10-r tail-0" },
  "editing a comment, with its thread's error": { of: under, answers: { ...WITH_THREADS, "gh api graphql -f query=mutation": new Error("can't resolve") },
    go: () => press(...OPEN, "files-hide", "edit-1", "res-open"),
    says: ["[Show the files]", "6 files", ...TAX_HEAD, "Outdated · was lines 40–41", "Resolve", "let", " x;", "−", "let", " y;", "+", "let", " z;", "cy",
      "4h", "Drop this", "Reply…", "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ", "0.2", ";", "4",
      "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "Lines 4–5", "Resolve", "bob",
      "1h", ...LABELS, "Cancel", "Save", "ann", "2h", "[@bob](https://github.com/bob) cents", "can't resolve", "Reply…", "5", "6", "export", " { tax };",
      "6", "7", "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1", ";", "22", "+", "const",
      " b = ", "2", ";", "Resolved", "cy", "Is b used?", "1 comment", "21", "23", "const", " c = ", "3", ";", "[Show the rest of the file]",
      "Rest of the file"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff th-loose res-loose hunk-loose-0 hunk-loose-1 " +
      "hunk-loose-2 md-c4 reply-loose r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 th-open res-open edit-1-tag-statement edit-1-tag-question edit-1-tag-nit " +
      "edit-1-tag-minor edit-1-tag-major edit-box-1 edit-cancel-1 edit-save-1 md-c2 reply-open r-0-5 r-0-6 r-0-7 r-0-8 r-0-9 th-done thr-done " +
      "r-0-10 tail-0" },
  "comments that can't be loaded": { answers: { "gh api graphql": new Error("no scope") }, go: () => press(...OPEN, "tree-6", "files-hide"),
    says: [...PR, "+4", "−2", SEEN, "[Commit history: review one commit at a time]", "2 commits", ...ELSEWHERE, "Comments unavailable: no scope",
      "[Show the files]", "6 files", ...NEW_HEAD, ...NEW_LINES],
    ids: "pr-head rail-toggle pr-title pr-branches files-viewed commits-toggle pr-compare pr-log files-and file-head files-show file-name file-viewed " +
      "find-open wrap split file--1 file-1 diff r-1-0 r-1-1" },
  "the comment box and its tags": { of: under, go: async () => { await press(...OPEN, "tree-6", "files-hide"); await select("r-1-1", "r-1-1"); await press("compose-tag-major"); },
    says: ["[Show the files]", "6 files", ...NEW_HEAD, ...NEW_LINES, "Comment on line 1", "⌘↵ post · Esc cancel", ...LABELS, "Cancel", "Comment"],
    ids: "file-head files-show file-name file-viewed find-open wrap split file--1 file-1 diff r-1-0 r-1-1 compose-tag-statement compose-tag-question " +
      "compose-tag-nit compose-tag-minor compose-tag-major composer compose-cancel compose-post" },
  "the comment box, posting": { of: under, answers: { "gh api -X": never }, go: async () => {
    await press(...OPEN, "files-hide"); await select("r-0-3", "r-0-4"); view.composer.set_value("Hm"); await press("compose-post"); },
    says: ["[Show the files]", "6 files", ...TAX_HEAD, "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ",
      "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "5", "6",
      "export", " { tax };", "6", "7", "// rates", "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1",
      ";", "22", "+", "const", " b = ", "2", ";", "21", "23", "const", " c = ", "3", ";", "[Show the rest of the file]", "Rest of the file",
      "Comment on lines 4–5", "⌘↵ post · Esc cancel", ...LABELS, "Cancel", "Posting…"],
    ids: "file-head files-show file-name file-viewed expand-all find-open wrap split file--1 file-1 diff r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 r-0-5 r-0-6 " +
      "r-0-7 r-0-8 r-0-9 r-0-10 tail-0 compose-tag-statement compose-tag-question compose-tag-nit compose-tag-minor compose-tag-major composer " +
      "compose-cancel compose-post" },
  "the comment box, with an error": { of: under, answers: { "gh api -X": new Error("refused") }, go: async () => {
    await press(...OPEN, "tree-4", "files-hide"); await select("r-2-1", "r-2-1"); view.composer.set_value("Hm"); await press("compose-post"); },
    says: ["[Show the files]", "6 files", "[docs/old.md]", "old.md", "docs", "Deleted", "+0", "−1", ...BOX, "[Find  ⌘F]", "[One line each]",
      "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]", "@@ -1,1 +0,0 @@", "1", "−", "bye", "Comment on old line 1", "⌘↵ post · Esc cancel",
      ...LABELS, "refused", "Cancel", "Comment"],
    ids: "file-head files-show file-name file-viewed find-open wrap split file--1 file-1 diff r-2-0 r-2-1 compose-tag-statement compose-tag-question " +
      "compose-tag-nit compose-tag-minor compose-tag-major composer compose-cancel compose-post" },
  "lines selected in Compare branches": { of: under, go: async () => { await press(...LOCAL, "files-hide"); await select("r-0-1", "r-0-1"); },
    says: ["[Show the files]", "1 file", "[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Find  ⌘F]", "[One line each]", "[Side by side]",
      ...NEW_LINES, "Selected line 1. This branch is read-only here: comments need a pull request."],
    ids: "file-head files-show file-name find-open wrap split diff r-0-0 r-0-1" },
  "the Conversation": { go: () => press(...OPEN, "talk-toggle"),
    says: [...PR, "+4", "−2", "[Back to the changes]", "Conversation 2", "[Commit history: review one commit at a time]", "2 commits", ...ELSEWHERE, "ann",
      "opened this", "2d", "Rounds it.", "bob", "Question", "5h", "Edit", "Delete", "Which rate?", "cy", "Approved", "1h", "No note.", ...LABELS,
      "Comment  ⌘↵"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log talk talk-body edit-5 del-5 talk-c5 talk-tag-statement " +
      "talk-tag-question talk-tag-nit talk-tag-minor talk-tag-major talk-box talk-post" },
  "the Conversation, editing a comment, with an error": { of: under, answers: { "gh api -X": new Error("refused") }, go: async () => {
    await press(...OPEN, "talk-toggle", "edit-5"); view.talkBox.set_value("Hm"); await press("talk-post"); },
    says: ["ann", "opened this", "2d", "Rounds it.", "bob", "5h", ...LABELS, "Cancel", "Save", "cy", "Approved", "1h", "No note.", ...LABELS, "refused",
      "Comment  ⌘↵"],
    ids: "talk talk-body edit-5-tag-statement edit-5-tag-question edit-5-tag-nit edit-5-tag-minor edit-5-tag-major edit-box-5 edit-cancel-5 edit-save-5 " +
      "talk-tag-statement talk-tag-question talk-tag-nit talk-tag-minor talk-tag-major talk-box talk-post" },
  "the Commits list": { go: () => press(...OPEN, "commits-toggle"),
    says: [...PR, "+4", "−2", "[The conversation: the description, comments on the PR and reviews]", "Conversation 2", "[Back to the changes]", "2 commits",
      ...ELSEWHERE, "All changes", "2 commits, with comments", "1", "Round it", "ann, 1d ago", "1111111", "2", "Add b", "bob, 3h ago", "2222222"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log commits commit-all commit-1111111aaa commit-2222222bbb" },
  "one commit": { go: () => press(...OPEN, "commits-toggle", "commit-1111111aaa"),
    says: [...PR, "+1", "−0", ...PANES, ...ELSEWHERE, "Commit 1 of 2", "1111111", "Round it", "[Next commit  ]]", "[The whole PR, with its comments]",
      "All changes", "1 file", "[Hide the files]", "web", "[web/new.js]", "new.js", "+1", "−0", "[web/new.js]", "new.js", "web", "Added", "+1", "−0",
      "[Find  ⌘F]", "[One line each]", "[Side by side]", ...NEW_LINES],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log commit-next commit-all files-and files-list files-hide " +
      "files tree-0 tree-1 file-head file-name find-open wrap split diff r-0-0 r-0-1" },
  "a commit that can't be loaded": { answers: { "gh api -H Accept: application/vnd.github.diff": new Error("gone") },
    go: () => press(...OPEN, "files-hide", "commits-toggle", "commit-2222222bbb"),
    says: [...PR, "+4", "−2", ...PANES, ...ELSEWHERE, "Commit 2 of 2", "2222222", "Couldn't load it: gone", "[Previous commit  []",
      "[The whole PR, with its comments]", "All changes", "[Show the files]", "6 files", "[api/v1/tax.js]", "tax.js", "api/v1", "+3", "−1",
      "[Show the whole file]", "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]", "[Show 2 unchanged lines]",
      "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const", " tax = (n) => n * RATE;", "4", "+", "const",
      " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "5", "6", "export", " { tax };", "6", "7", "// rates", "[Show 13 unchanged lines]",
      "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1", ";", "22", "+", "const", " b = ", "2", ";", "21", "23", "const", " c = ",
      "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "pr-head rail-toggle pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log commit-prev commit-all files-and file-head files-show " +
      "file-name expand-all find-open wrap split file--1 file-1 diff r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 r-0-5 r-0-6 r-0-7 r-0-8 r-0-9 r-0-10 tail-0" },
  "a binary file": { of: under, go: () => press(...OPEN, "tree-7", "files-hide"),
    says: ["[Show the files]", "6 files", "[logo.png]", "logo.png", "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]",
      "[Next file  ↓]", "Binary file not shown."],
    ids: "file-head files-show file-name find-open wrap split file--1 file-1 diff" },
  "a file that's too large": { of: under, go: () => press(...OPEN, "tree-8", "files-hide"),
    says: ["[Show the files]", "6 files", "[rows.json]", "rows.json", "[Find  ⌘F]", "[One line each]", "[Side by side]", "[Previous file  ↑]",
      "[Next file  ↓]", "No text changes."],
    ids: "file-head files-show file-name find-open wrap split file--1 file-1 diff" },
  "a renamed file": { of: under, go: () => press(...OPEN, "tree-3", "files-hide"),
    says: ["[Show the files]", "6 files", "[docs/guide.md]", "guide.md", "docs", "from docs/intro.md", "Renamed", "[Find  ⌘F]", "[One line each]",
      "[Side by side]", "[Previous file  ↑]", "[Next file  ↓]", "Renamed without changes."],
    ids: "file-head files-show file-name find-open wrap split file--1 file-1 diff" },
  "find, on its second match": { of: under, answers: WITH_THREADS, go: async () => { await press(...OPEN, "find-open"); view.findQ.type("round"); await press("find-next"); },
    says: [...FILES, "api/v1", "[api/v1/tax.js]", "tax.js", "3", "+3", "−1", "2", "docs", "[docs/guide.md]", "guide.md", "[docs/old.md]", "old.md", "+0",
      "−1", "web", "[web/new.js]", "new.js", "+1", "−0", "[logo.png]", "logo.png", "[rows.json]", "rows.json", ...TAX_HEAD, "2 of 2", "All files",
      "This file", ...FIND, "Outdated · was lines 40–41", "Resolve", "let", " x;", "−", "let", " y;", "+", "let", " z;", "cy", "4h", "Drop this", "Reply…",
      "[Show 2 unchanged lines]", "@@ -3,4 +3,5 @@ import round", "2 lines", "3", "3", "const", " RATE = ", "0.2", ";", "4", "−", "const",
      " tax = (n) => n * RATE;", "4", "+", "const", " tax = (n) =>", "5", "+", "    ", "round", "(n * RATE);", "Lines 4–5", "Resolve", "bob", "Nit", "1h",
      "Edit", "Delete", "Why round?", "ann", "2h", "[@bob](https://github.com/bob) cents", "Reply…", "5", "6", "export", " { tax };", "6", "7", "// rates",
      "[Show 13 unchanged lines]", "@@ -20,2 +21,3 @@ rates", "13 lines", "20", "21", "const", " a = ", "1", ";", "22", "+", "const", " b = ", "2", ";",
      "Resolved", "cy", "Is b used?", "1 comment", "21", "23", "const", " c = ", "3", ";", "[Show the rest of the file]", "Rest of the file"],
    ids: "files-and files-list files-hide files tree-0 tree-1 tree-2 tree-3 tree-4 tree-5 tree-6 tree-7 tree-8 file-head file-name file-viewed " +
      "expand-all find-open wrap split file--1 file-1 find-input find-all find-file find-prev find-next find-close diff th-loose res-loose " +
      "hunk-loose-0 hunk-loose-1 hunk-loose-2 md-c4 reply-loose r-0-0 r-0-1 r-0-2 r-0-3 r-0-4 th-open res-open edit-1 del-1 md-c1 md-c2 reply-open " +
      "r-0-5 r-0-6 r-0-7 r-0-8 r-0-9 th-done thr-done r-0-10 tail-0" },
  "find in this file, with no match": { of: under, go: async () => { await press(...OPEN, "tree-6", "files-hide", "find-open", "find-file"); view.findQ.type("tax"); },
    says: ["[Show the files]", "6 files", ...NEW_HEAD, "No results", "All files", "This file", ...FIND, ...NEW_LINES],
    ids: "file-head files-show file-name file-viewed find-open wrap split file--1 file-1 find-input find-all find-file find-prev find-next find-close " +
      "diff r-1-0 r-1-1" },
  "find in the Conversation": { of: under, go: async () => { await press(...OPEN, "talk-toggle"); view.openFind(view.cur); view.findQ.type("rate"); },
    says: ["1 of 1", ...FIND, "ann", "opened this", "2d", "Rounds it.", "bob", "Question", "5h", "Edit", "Delete", "Which rate?", "cy", "Approved", "1h",
      "No note.", ...LABELS, "Comment  ⌘↵"],
    ids: "find-input find-prev find-next find-close talk talk-body edit-5 del-5 talk-c5 talk-tag-statement talk-tag-question talk-tag-nit talk-tag-minor " +
      "talk-tag-major talk-box talk-post" },
  "comparing branches": { go: () => press(...LOCAL),
    says: ["[Hide pull requests  ⌘\\]", "Changes on", "[feat/7: its changes are shown. Click to pick another]", "feat/7",
      "[Swap: show what the other branch adds]", "⇄", "against", "[main: compared against; its own changes aren't shown. Click to pick another]", "main",
      "What it adds to main, since they split, with what isn't committed", "+1", "−0", "[Commit history: review one commit at a time]", "2 commits",
      "1 file", "[Hide the files]", "web", "[web/new.js]", "new.js", "+1", "−0", "[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Find  ⌘F]",
      "[One line each]", "[Side by side]", ...NEW_LINES],
    ids: "pr-head rail-toggle head-chip swap-sides base-chip commits-toggle files-and files-list files-hide files tree-0 tree-1 file-head file-name " +
      "find-open wrap split diff r-0-0 r-0-1" },
  "the branch picker, for the base": { go: async () => { await press(...LOCAL, "files-hide", "base-chip"); view.baseQ.type("ma"); },
    says: ["[Hide pull requests  ⌘\\]", "Changes on", "[feat/7: its changes are shown. Click to pick another]", "feat/7",
      "[Swap: show what the other branch adds]", "⇄", "against", "[main: compared against; its own changes aren't shown. Click to pick another]", "main",
      "What it adds to main, since they split, with what isn't committed", "+1", "−0", "[Commit history: review one commit at a time]", "2 commits",
      "[Close  Esc]", "[main]", "✓", "ma", "in", "local", "2h", "[origin/main]", "ma", "in", "origin", "1d", "2 of 4", "↑↓ move · ↵ pick · esc close",
      "[Show the files]", "1 file", "[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Find  ⌘F]", "[One line each]", "[Side by side]", ...NEW_LINES],
    ids: "pr-head rail-toggle head-chip swap-sides base-chip commits-toggle base-input base-close base-list base-0 base-1 files-and file-head " +
      "files-show file-name find-open wrap split diff r-0-0 r-0-1" },
  "the branch picker, for the head, of another branch than the checked-out one": { shares: { "pr-review.heads": { "/r/shop": "spike" } },
    go: () => press(...LOCAL, "files-hide", "head-chip"),
    says: ["[Hide pull requests  ⌘\\]", "Changes on", "[spike: its changes are shown. Click to pick another]", "spike",
      "[Swap: show what the other branch adds]", "⇄", "against", "[main: compared against; its own changes aren't shown. Click to pick another]", "main",
      "What it adds to main, since they split", "+1", "−0", "[Commit history: review one commit at a time]", "2 commits", "[Close  Esc]",
      "[feat/7 (with uncommitted)]", "feat/7 (with uncommitted)", "now", "[origin/main]", "main", "origin", "1d", "[spike]", "✓", "spike", "local", "4d",
      "2 of 4", "↑↓ move · ↵ pick · esc close", "[Show the files]", "1 file", "[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Find  ⌘F]",
      "[One line each]", "[Side by side]", ...NEW_LINES],
    ids: "pr-head rail-toggle head-chip swap-sides base-chip commits-toggle base-input base-close base-list base-0 base-1 base-2 files-and file-head " +
      "files-show file-name find-open wrap split diff r-0-0 r-0-1" },
  "a PR's branches, compared": { go: () => press(...OPEN, "pr-compare", "files-hide"),
    says: ["[Hide pull requests  ⌘\\]", "Changes on", "[origin/feat/7: its changes are shown. Click to pick another]", "origin/feat/7",
      "[Swap: show what the other branch adds]", "⇄", "against", "[origin/main: compared against; its own changes aren't shown. Click to pick another]",
      "origin/main", "What it adds to origin/main, since they split", "+1", "−0", "[Commit history: review one commit at a time]", "2 commits",
      "[Show the files]", "1 file", "[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Find  ⌘F]", "[One line each]", "[Side by side]", ...NEW_LINES],
    ids: "pr-head rail-toggle head-chip swap-sides base-chip commits-toggle files-and file-head files-show file-name find-open wrap split diff r-0-0 " +
      "r-0-1" },
  "the branches swapped, with nothing to show": { answers: { "git diff": "" }, go: () => press(...LOCAL, "swap-sides"),
    says: ["[Hide pull requests  ⌘\\]", "Changes on", "[main: its changes are shown. Click to pick another]", "main",
      "[Swap: show what the other branch adds]", "⇄", "against", "[feat/7: compared against; its own changes aren't shown. Click to pick another]", "feat/7",
      "What it adds to feat/7, since they split", "[Commit history: review one commit at a time]", "2 commits", "No changes"],
    ids: "pr-head rail-toggle head-chip swap-sides base-chip commits-toggle" },
  "narrow: the list": { ...NARROW, of: rail,
    says: [...LIST, "Fix the tax", "Open", "[feat/7 → main, by ann]", "#7", "feat/7", "→ main", "7h", "Add a search", "Draft", "[feat/8 → main, by ann]",
      "#8", "feat/8", "→ main", "8h", "Set up", "Merged", "[feat/9 → main, by bob]", "#9", "feat/9", "→ main", "9h"],
    ids: "rail-0 compare-pair pr-search st-open st-closed st-all pr-list rail-1 pr-pair-7 rail-2 pr-pair-8 rail-3 pr-pair-9" },
  "narrow: a PR": { ...NARROW, go: () => press(...OPEN),
    says: [...FACTS, "+4", "−2", ...PANES, ...ELSEWHERE, "6 files, 0 of 3 viewed", ...TREE],
    ids: "pr-head pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log files-list files tree-0 tree-1 tree-2 tree-3 tree-4 tree-5 tree-6 " +
      "tree-7 tree-8" },
  "narrow: the Commits list": { ...NARROW, go: () => press(...OPEN, "commits-toggle"),
    says: [...FACTS, "+4", "−2", "[The conversation: the description, comments on the PR and reviews]", "Conversation 2", "[Back to the changes]", "2 commits",
      ...ELSEWHERE, "All changes", "2 commits, with comments", "1", "Round it", "ann, 1d ago", "1111111", "2", "Add b", "bob, 3h ago", "2222222"],
    ids: "pr-head pr-title pr-branches talk-toggle commits-toggle pr-compare pr-log commits commit-all commit-1111111aaa commit-2222222bbb" },
  "narrow: a file": { ...NARROW, go: () => press(...OPEN, "tree-6"),
    says: ["[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Mark as viewed, on this computer, until the file changes]", "[Find  ⌘F]",
      "[One line each]", "[Previous file  ↑]", "[Next file  ↓]", ...NEW_LINES],
    ids: "files-and file-head file-name file-viewed find-open wrap file--1 file-1 diff r-1-0 r-1-1" },
  "narrow, find": { ...NARROW, go: () => press(...OPEN, "tree-6", "find-open"),
    says: ["[web/new.js]", "new.js", "web", "Added", "+1", "−0", "[Mark as viewed, on this computer, until the file changes]", "[Find  ⌘F]",
      "[One line each]", "[Previous file  ↑]", "[Next file  ↓]", "All", "File", ...FIND, ...NEW_LINES],
    ids: "files-and file-head file-name file-viewed find-open wrap file--1 file-1 find-input find-all find-file find-prev find-next find-close diff " +
      "r-1-0 r-1-1" },
  "the header": { of: header,
    says: ["shop", "feat/7", "Changes", "Git log", "Pull requests", "[Refresh]", "[Full size, beside the agent]", "[Open in window]"],
    ids: "git-tabs git-tab-changes git-tab-log git-tab-prs pr-refresh pr-widen pr-expand" },
  "the header, narrow, with a PR": { ...NARROW, of: header, go: () => press(...OPEN),
    says: ["[Back]", "Fix the tax", "[Refresh]", "[Full size, beside the agent]", "[Open in window]"],
    ids: "pr-back pr-refresh pr-widen pr-expand" },
  "the header, narrow, with a file": { ...NARROW, of: header, go: () => press(...OPEN, "tree-6"),
    says: ["[Back]", "new.js", "[Refresh]", "[Full size, beside the agent]", "[Open in window]"],
    ids: "pr-back pr-refresh pr-widen pr-expand" },
  "the header, at full size": { of: header, shares: { "tabs-plus.wide": true },
    says: ["shop", "feat/7", "Changes", "Git log", "Pull requests", "[Refresh]", "[Back to the panel]", "[Open in window]"],
    ids: "git-tabs git-tab-changes git-tab-log git-tab-prs pr-refresh pr-widen pr-expand" },
  "the header, on another machine": { of: header, over: { spaces: () => [{ id: "s1", machine: "box" }] },
    says: ["shop", "feat/7", "on box", "Changes", "Git log", "Pull requests", "[Refresh]", "[Full size, beside the agent]", "[Open in window]"],
    ids: "git-tabs git-tab-changes git-tab-log git-tab-prs pr-refresh pr-widen pr-expand" },
  "no remote": { answers: { "gh repo view": new Error("no git remotes found"), "glab repo view": new Error("not a git repository") },
    says: ["No GitHub or GitLab remote for this repository.", "Try again"],
    ids: "pr-retry" },
  "a repository that's loading": { answers: { "gh repo view": never },
    says: ["Loading repository…"],
    ids: "" },
  "a folder that isn't in a repository": { answers: { "git rev-parse --show-toplevel": new Error("not a git repository") },
    says: ["This folder isn't a git repository."],
    ids: "" },
  "no folder": { over: { focused: () => null },
    says: ["Focus a terminal in a git repository to see its pull requests."],
    ids: "" },
  "a window": { panel: false, of: (root) => root, go: () => press(...OPEN, "tree-7", "files-hide", "rail-toggle"),
    says: ["shop", "feat/7", "Changes", "Git log", "Pull requests", "[Refresh]", "[Close · Esc]", "#7", "[Fix the tax]", "Fix the tax",
      "[The list, its search and Compare branches  ⌘\\]", "Browse pull requests", "Open", "ann, 7h ago", "[feat/7 into main]", "feat/7 into main", "+4",
      "−2", SEEN, ...PANES, ...ELSEWHERE, "[Show the files]", "6 files", "[logo.png]", "logo.png", "[Find  ⌘F]", "[One line each]", "[Side by side]",
      "[Previous file  ↑]", "[Next file  ↓]", "Binary file not shown."],
    ids: "pr-review git-tabs git-tab-changes git-tab-log git-tab-prs pr-refresh pr-close pr-head pr-title rail-toggle pr-branches files-viewed " +
      "talk-toggle commits-toggle pr-compare pr-log files-and file-head files-show file-name find-open wrap split file--1 file-1 diff grip-r grip-b " +
      "grip-rb" },
};

const drawn = (el) => ({
  says: all(el).flatMap((e) => (typeof e === "string" ? [e] : calls(e, "tooltip").map(([, tip]) => `[${tip}]`))).filter(Boolean),
  ids: all(el).flatMap((e) => calls(e, "id").map(([, id]) => id)).join(" "),
});
test.each(Object.keys(STATES))("%s", async (name) => {
  const { go, of = rest, says, ids, ...setup } = STATES[name];
  await start(setup);
  await go?.();
  expect(drawn(of(view.render(cx)))).toEqual({ says, ids });
});

// A PR's header has room for its words at every width: the title on its own line, wrapped before it's cut, and what's
// under it goes on to more lines.
test.each([["a panel of 1400", { width: 1400 }], ["a panel of 700", { width: 700 }], ["a panel of 400", { width: 400 }], ["the smallest window", { panel: false }]])("a PR's header in %s keeps its words", async (_name, size) => {
  await start(size);
  if (!size.width) view.W = 640;
  await press(...OPEN);
  const head = byId(view.render(cx), "pr-head"), { says } = drawn(head), [title, facts, actions] = inside(head);
  expect(["Fix the tax", "Open", "ann, 7h ago", "feat/7 into main", "Conversation 2", "2 commits", "Compare branches", "Show in Git log"].filter((w) => !says.includes(w))).toEqual([]);
  expect([calls(byId(title, "pr-title"), "truncate").length, calls(facts, "flex_wrap").length, calls(actions, "flex_wrap").length]).toEqual([0, 1, 1]);
});

// Git gives no branch for a worktree on none. The word for it is only drawn: kept as the branch, ⇄ saved it as the base
// to compare with, and git has no such branch.
test("Compare branches in a worktree on no branch says \"detached\", and ⇄ saves nothing", async () => {
  await start({ answers: { "git branch --show-current": "\n" } });
  await press(...LOCAL);
  const { says } = drawn(view.render(cx));
  expect([says.includes("detached"), says.some((s) => /HEAD|null|this branch/.test(s))]).toEqual([true, false]);
  await press("swap-sides");
  expect(saved["pr-review.bases"]).toBe(undefined);
});
