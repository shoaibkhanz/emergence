// What the Git log tab's tests share (log-tab.test.js, log-live.test.js), on top of tabs-setup.js: a stand-in for the
// log's Git, something half-written in Pull requests, and every key. Not a test.
import { expect, setSystemTime } from "bun:test";
import { w, view, cx } from "./changes-setup.js";
import { READ } from "./git-read.js";
import { allowed, asks, subcommand } from "./log-setup.js";
import { byId, tick } from "../sidebar-setup.js";
import { ONE_COMMIT, answer, go, draw, show as drawn, press as pressed } from "./tabs-setup.js";

// ---- the log's Git ----

export const ID = (n) => n.toString(16).padStart(40, "0");
const AT = "2026-12-01T10:00:00Z";
// `count` commits in a line, newest first, from ID(from): what `git log -z` prints with LOG_FORMAT.
export const commits = (count, from = 1) => Array.from({ length: count }, (_, i) =>
  `${[ID(from + i), i + 1 < count ? ID(from + i + 1) : "", "ann", AT, AT, i ? "" : "HEAD -> refs/heads/main", "", `c${from + i}`].join("\0")}\0`).join("");
export const record = (path, ...fields) => `worktree ${path}\0${fields.map((field) => `${field}\0`).join("")}\0`;
export const status = (files = 0, oid = ID(1)) => `# branch.oid ${oid}\0# branch.head main\0${"? x\0".repeat(files)}`;
const ok = (stdout) => ({ code: 0, stdout, stderr: "" });
const no = { code: 1, stdout: "", stderr: "" };
const isLog = (args) => READ.every((option, i) => args[i] === option) && args[READ.length] === "--no-replace-objects";

// Each read's name: "list", "refs", "shallow", "repo", "place" and "status" are look's (the last three with " <path>"
// when they're asked in a worktree's own folder); "head", "remote", "remotes", "ids", "log", "rev-list", "symbolic-ref"
// and "resolve" are readLog's, then "branches" is readBranches' for the Branch menu. A commit's details are "show",
// "holding", "diff", "hash-object" for a merge's, and "status" for the working tree's. A window's conflict checks are
// "hash-object", then "merge-tree".
export function nameOf(args) {
  const [first] = subcommand(args), at = args.indexOf("-C"), format = args.find((arg) => arg.startsWith("--format=")) ?? "";
  const name = args.some((arg) => arg.startsWith("--contains=")) ? "holding"
    : asks(args, "--show-prefix") ? "place" : asks(args, "--git-common-dir") ? "repo" : asks(args, "--is-shallow-repository") ? "shallow"
    : first === "worktree" ? "list" : first === "status" ? "status"
    : first === "for-each-ref" ? (format.includes("%(symref)") ? "refs" : format.includes("%(objecttype)") ? "branches" : format.startsWith("--format=%(refname)") ? "ids" : "remotes")
    : first === "rev-parse" ? (args.at(-1) === "HEAD" ? "head" : "resolve") : first;
  return at < 0 ? name : `${name} ${args[at + 1]}`;
}

// What each read answers, by its name's first word: text (exit 0), an answer, or a function of { args, cwd, path }.
// Each folder is a repo of its own, with one worktree and three commits, no remote and no default branch.
const ANSWERS = {
  list: ({ cwd }) => record(cwd, `HEAD ${ID(1)}`, "branch refs/heads/main"),
  refs: `${ID(1)} refs/heads/main \n`, shallow: "false\n", repo: ({ cwd }) => `${cwd}/.git\n`, place: "true\n.git\n\n", status: status(),
  head: `${ID(1)}\n`, remote: "", remotes: "", "symbolic-ref": no, resolve: no, "rev-list": "",
  ids: ({ args }) => args.slice(args.indexOf("--end-of-options") + 1).map((name) => `${name} ${ID(1)}\n`).join(""),
  log: ({ args }) => commits(Math.min(3, Number(args.find((arg) => arg.startsWith("--max-count=")).slice(12)))),
  branches: `refs/heads/main\0commit\0${ID(1)}\0\0\n`,
  // A message for `show -s`, no conflicts for --remerge-diff, else a diff that says what it was asked for.
  show: ({ args }) => (args.includes("-s") ? "Subject line\n\nThe body.\n" : args.includes("--remerge-diff") ? "" : patch(`shown ${args.at(-1).slice(-2)}`)),
  diff: ({ args }) => patch(`diff ${args.slice(args.indexOf("diff") + 1, -1).filter((arg) => !arg.startsWith("-")).map((rev) => rev.slice(-2)).join(" ")}`),
  holding: "refs/heads/main\0\n",
  "hash-object": "4b825dc642cb6eb9a060e54bf8d69288fbee4904\n", // the empty tree, before a merge's Conflicts and a conflict check
  "merge-tree": `${ID(99)}\n`, // a window's conflict check (log-nav.js): no conflict
};
export const patch = (line) => `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-old\n+${line}\n`;

// The exec of tabs-setup.js's go(), with the log's own reads answered here: w.logGit changes what they answer, and
// w.logHold(name) can give a promise to wait for first. Each must be READ, then --no-replace-objects, then a read
// that log-setup.js's check allows. w.inFlight and w.most count the log's reads running at once.
export async function logExec(args, options, program) {
  if (program !== "git" || !isLog(args)) return answer(args, options, program);
  const own = args.slice(READ.length), name = nameOf(own), space = name.indexOf(" ");
  const [kind, path] = space < 0 ? [name, undefined] : [name.slice(0, space), name.slice(space + 1)];
  if (!allowed(own)) throw new Error(`not read-only: ${JSON.stringify(own)}`);
  w.inFlight = (w.inFlight ?? 0) + 1;
  w.most = Math.max(w.most ?? 0, w.inFlight);
  try {
    await w.logHold?.(name);
    const given = { ...ANSWERS, ...w.logGit }[kind];
    if (given === undefined) throw new Error(`an unknown read: ${name}`);
    const got = typeof given === "function" ? await given({ args: own, cwd: options.cwd, path }) : given;
    return typeof got === "string" ? ok(got) : got;
  } finally { w.inFlight--; }
}
// The names of the log's reads since the nth command, or each with what else it was run with.
export const logRan = (n = 0) => w.runs.slice(n).filter(({ args }) => isLog(args)).map(({ args }) => nameOf(args.slice(READ.length)));
export const logRuns = (n = 0) => w.runs.slice(n).filter(({ args }) => isLog(args));
// The picked commit's message starts open (its default is one line: log-detail-view.test.js says so), so the tests
// that read its body, author and branches see them.
export const goLog = async (more = {}) => { await go({ exec: logExec, ...more }); w.saved["pr-review.log-message"] = true; await calm(); };

// Until no command has started for 15 ticks: a whole read takes more than settle() gives it. A read takes no time, as
// the clock only moves when a test moves it.
export async function calm() {
  for (let still = 0, n = -1; still < 15; still = w.runs.length === n ? still + 1 : 0, n = w.runs.length) await tick();
}
// tabs-setup.js's, each followed by calm(). `later` moves the clock 1 s at a time, as the 1 s and 5 s timers would.
export const show = async (v) => { await drawn(v); await calm(); };
export const press = async (id, v) => { await pressed(id, v); await calm(); };
export const pick = (tab, v) => press(`git-tab-${tab}`, v);
export async function later(ms, v) {
  for (let t = 1000; t <= ms; t += 1000) {
    setSystemTime(Date.now() + 1000);
    cx.every(1000);
    if (t % 5000 === 0) cx.every(5000);
    await calm();
  }
  await show(v);
}

export const KEYS = [["enter"], ["enter", { platform: true }], ["up"], ["down"], ["left"], ["right"], ["a"], ["f"], ["/"], ["["], ["]"],
  ["f", { platform: true }], ["\\", { platform: true }], ["escape"], ["escape"], ["escape"], ["escape"]];

// PR 7, with a line comment, a Conversation comment, a selected line, and a reply or an edit (as tabs-third.test.js has).
const note = { id: "c1", databaseId: 1, body: "Why?", author: { login: "ann" }, createdAt: "2026-12-01T10:00:00Z", viewerCanUpdate: true };
const THREAD = { "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: note.createdAt, author: note.author,
  comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [{ id: "t1", path: "a.js", diffSide: "RIGHT", line: 2, comments: { nodes: [note] } }] } } } } } };
// `button` opens the reply ("reply-t1") or the edit ("edit-1"). Returns what's kept, and how it is now.
export async function writing(button, more) {
  await go({ gh: { ...ONE_COMMIT, ...THREAD }, exec: logExec, ...more });
  await press("rail-1");
  view.diffH = 2000;
  await press(button);
  view.draft.state.set_value("half a draft");
  view.composer.set_value("half a comment");
  view.talkBox.set_value("half a note");
  Object.assign(view, { tag: "nit", talkTag: "major" });
  view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
  await show();
  const { draft, cur } = view;
  const kept = () => { const d = cur.diffs.get(7); return structuredClone([view.cur === cur, view.draft === draft, draft.state.value(), cur.entry, cur.level, cur.sel, cur.state, cur.cursor, cur.parked,
    d.fi, d.view, d.pane, d.commit, view.tag, view.talkTag, view.finding, view.railOpen, view.confirm, [view.composer, view.talkBox, view.findQ, view.search].map((box) => [box.value(), box.log.length])]); };
  return [kept, kept()];
}
// Everything's still drawn on Pull requests, once it's back.
export async function isBack(kept, was, button) {
  await pick("prs");
  expect(kept()).toEqual(was);
  expect(["composer", "compose-post", "r-0-1", button.startsWith("reply") ? "reply-send-t1" : "edit-save-1"].filter((id) => !byId(draw(), id))).toEqual([]);
}
