// ⌘E's c: (commits.js), on the Git log's own command and parser (log-format.js, a copy of shared/'s).
import { test, expect } from "bun:test";
import { LOG_FORMAT, logArgs, parseLog } from "./log-format.js";

const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const ID = (n) => n.toString(16).padStart(40, "0");
// One commit as `git log -z --format=<LOG_FORMAT>` prints it.
export const record = (n, subject, { author = "ann", at = "2026-12-01T10:00:00Z", refs = "" } = {}) =>
  `${[ID(n), "", author, at, at, refs, "", subject].join("\0")}\0`;

test("log-format: jump's copy builds the Git log's command and reads its output", () => {
  const { args } = logArgs(BLANK, 1000);
  expect(["--max-count=1001", "--topo-order", "--branches", `--format=${LOG_FORMAT}`].every((a) => args.includes(a))).toBe(true);
  expect(parseLog(record(1, "Fix the tax")).map((c) => [c.oid, c.subject])).toEqual([[ID(1), "Fix the tax"]]);
});

// ---- readCommits: the Git log's exact read, in the focused pane's work tree ----

import { readCommits, matchCommits } from "./commits.js";

// A stand-in for Git: answers by subcommand, and keeps every call as [args, cwd].
function fakeGit(answers) {
  const calls = [];
  const git = async (args, cwd) => {
    calls.push([args, cwd]);
    const sub = args.find((a) => !a.startsWith("-") && a !== "trailer.separators=:" && a !== "core.commentChar=#");
    const key = sub === "rev-parse" ? (args.includes("--show-toplevel") ? "top" : "head") : sub === "worktree" ? "worktrees" : sub;
    const a = answers[key];
    return typeof a === "string" ? { code: 0, stdout: a, stderr: "" } : a ?? { code: 1, stdout: "", stderr: "" };
  };
  return { git, calls };
}
const PORCELAIN = `worktree /r/app\nHEAD ${ID(1)}\nbranch refs/heads/main\n\nworktree /r/app-wt\nHEAD ${ID(9)}\ndetached\n\n`;

test("readCommits: the top, then worktrees and HEAD, then the Git log's own git log with HEAD and every worktree's head", async () => {
  const { git, calls } = fakeGit({ top: "/r/app\n", worktrees: PORCELAIN, head: `${ID(1)}\n`, log: record(1, "Fix the tax") + record(2, "Start") });
  const got = await readCommits(git, "/r/app/src");
  expect([got.top, got.commits.map((c) => c.subject)]).toEqual(["/r/app", ["Fix the tax", "Start"]]);
  expect([got.head, got.heads]).toEqual([true, [ID(1), ID(9)]]); // what older.js buildIndex reads the same revisions from
  expect(calls[0]).toEqual([["rev-parse", "--show-toplevel"], "/r/app/src"]);
  expect(calls.slice(1, 3).map(([a, cwd]) => [a[0] === "worktree" ? "worktrees" : "head", cwd]).sort()).toEqual([["head", "/r/app"], ["worktrees", "/r/app"]]);
  const [args, cwd] = calls[3];
  expect([cwd, args[0]]).toEqual(["/r/app", "--no-replace-objects"]);
  expect(args.slice(1)).toEqual(logArgs(BLANK, 1000, true, [ID(1), ID(9)]).args);
});

test("readCommits: more is true only when Git had a commit past the 1,000 it lists", async () => {
  const log = (n) => Array.from({ length: n }, (_, i) => record(i + 1, `c ${i}`)).join("");
  for (const [n, listed, more] of [[1000, 1000, false], [1001, 1000, true]]) {
    const got = await readCommits(fakeGit({ top: "/r/app\n", worktrees: PORCELAIN, head: `${ID(1)}\n`, log: log(n) }).git, "/r/app");
    expect([got.commits.length, got.more]).toEqual([listed, more]);
  }
});

test("readCommits: no repo, a repo with no commits, and a log Git can't read each say so plainly", async () => {
  expect(await readCommits(fakeGit({}).git, "/tmp")).toEqual({ error: "No repo here" });
  const empty = await readCommits(fakeGit({ top: "/r/new\n", worktrees: "worktree /r/new\nbranch refs/heads/main\n\n", log: "" }).git, "/r/new");
  expect(empty).toEqual({ top: "/r/new", head: false, heads: [], commits: [], more: false });
  const broken = await readCommits(fakeGit({ top: "/r/app\n", worktrees: PORCELAIN, head: `${ID(1)}\n`, log: { code: 128, stdout: "", stderr: "warning: x\nfatal: bad object\n" } }).git, "/r/app");
  expect(broken).toEqual({ error: "fatal: bad object" });
});

// ---- matchCommits: one fuzzy rule, best first: a whole word, its start, inside it, its letters in order; letters lit ----

const C = (oid, subject, author = "ann") => ({ oid, subject, author });
const LOG = [C(`a1b2c3d4${"0".repeat(32)}`, "Fix the tax"), C(`b${"1".repeat(39)}`, "Add tax rounding"), C(`c${"2".repeat(39)}`, "fix: typo in taxes", "zed"),
  C(`d${"3".repeat(39)}`, "Add checkpoint"), C(`e${"4".repeat(39)}`, "syntax check")];
const shown = (text) => matchCommits(LOG, text).map(({ commit, lit }) => [commit.subject, lit]);

test("matchCommits: nothing typed keeps the log's order, nothing lit", () => {
  expect(shown("")).toEqual(LOG.map((c) => [c.subject, []]));
});

test("matchCommits: a whole word, then a word's start, then inside a word; each in the log's order", () => {
  expect(shown("tax")).toEqual([["Fix the tax", [8, 9, 10]], ["Add tax rounding", [4, 5, 6]], ["fix: typo in taxes", [13, 14, 15]], ["syntax check", [3, 4, 5]]]);
});

test("matchCommits: letters in order inside one word, from its first letter (chk finds check and checkpoint), never across words", () => {
  expect(shown("chk")).toEqual([["Add checkpoint", [4, 5, 8]], ["syntax check", [7, 8, 11]]]);
  expect(shown("fxt")).toEqual([]); // f, x and t are in "Fix the tax", but not in one word
  expect(shown("tx")).toEqual([["Fix the tax", [8, 10]], ["Add tax rounding", [4, 6]], ["fix: typo in taxes", [13, 15]]]); // not "syntax": t isn't its first letter
});

test("matchCommits: every typed word must match, the worst one ranking it; an ID prefix; an author last", () => {
  expect(shown("tax chk")).toEqual([["syntax check", [3, 4, 5, 7, 8, 11]]]);
  expect(shown("a1b2")).toEqual([["Fix the tax", []]]);
  expect(shown("zd")).toEqual([["fix: typo in taxes", []]]);
  expect(shown("qqq")).toEqual([]);
});

// ---- With real Git, in a repo whose committed files are also a Git folder (shared/hostile-repo.js) ----

import { programsRun } from "../../shared/hostile-repo.js";
import { READ } from "./git-read.js";

test("c: in a repo's committed Git folder runs none of its programs: Git refuses to read there, and c: says no repo", async () => {
  let got;
  const read = async (kit, exec) => { got = await readCommits((args, cwd) => exec("git", [...READ, ...args], { cwd }), kit); };
  for (const ssh of [false, true]) {
    expect(await programsRun(read, false, ssh)).toEqual({ ran: [], refused: ["rev-parse"] });
    expect(got).toEqual({ error: "No repo here" });
  }
}, 30000);

// With real Git, an unborn HEAD shows in `git worktree list --porcelain` as all zeros: never a head to read from.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnv } from "../../shared/hostile-repo.js";

test("c: with real Git: a repo with no commits says none; an unborn worktree doesn't stop the rest being read", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "jump-commits-")));
  try {
    const env = { ...gitEnv(root), GIT_AUTHOR_NAME: "ann", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "ann", GIT_COMMITTER_EMAIL: "a@x" };
    const sh = (cwd, ...args) => Bun.spawnSync(["git", ...args], { cwd, env });
    const git = async (args, cwd) => { const r = sh(cwd, ...READ, ...args); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; };
    const empty = join(root, "empty"), app = join(root, "app");
    sh(root, "init", "-q", empty);
    expect(await readCommits(git, empty)).toEqual({ top: empty, head: false, heads: [], commits: [], more: false });
    sh(root, "init", "-q", app);
    sh(app, "commit", "-q", "--allow-empty", "-m", "Fix the tax");
    sh(app, "worktree", "add", "-q", "--orphan", "-b", "fresh", join(root, "fresh"));
    expect((await readCommits(git, app)).commits?.map((c) => c.subject)).toEqual(["Fix the tax"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("windowed: a match late in a long subject is drawn from just before it, after an ellipsis, still lit", async () => {
  const { windowed } = await import("./commits.js");
  const subject = "feat: Jump reads the Git log's newest 1,000 commits and matches them";
  const [{ lit }] = matchCommits([C(`d${"3".repeat(39)}`, subject)], "matches");
  const w = windowed(subject, lit);
  expect(w.text.startsWith("…")).toBe(true);
  expect(w.lit.map((i) => w.text[i]).join("")).toBe("matches");
  expect(windowed("Fix the tax", [8, 9, 10])).toEqual({ text: "Fix the tax", lit: [8, 9, 10] });
});
