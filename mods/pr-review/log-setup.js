// What the Git log's tests share (log-read.test.js, log-refs.test.js, log-repos.test.js, log-whose.test.js,
// log-look.test.js, log-look-git.test.js, and quietGit in log-lib.test.js): real Git, and the rule that it only reads.
// Not a test, nor part of the mod.
import { afterAll } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { READ } from "./git-read.js";

// READ without its last option, safe.bareRepository.
export const OLD_READ = READ.slice(0, -2);

// Nothing is passed on from outside but PATH, to find Git. The ceiling stops Git from looking for a repo above ROOT.
const gitEnv = (ROOT, author = "Test") => ({
  PATH: process.env.PATH, HOME: join(ROOT, "home"), GIT_CONFIG_GLOBAL: join(ROOT, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: ROOT,
  GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: "t@example.com", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "t@example.com", GIT_COMMITTER_DATE: "2026-01-02T00:00:00Z",
});

// The file GIT_CONFIG_GLOBAL names in ROOT. It turns off the background maintenance and gc that Git can start after a
// commit: that process can outlive its test. Three crash reports on this project's Mac show it crashing while checking
// whether to prune a worktree. In two, a path it needed couldn't be resolved, which fits a test that had already removed
// its folder. They don't say which test it was. Every Git the tests start reads this file, including the ones Git
// starts itself.
export function quietGit(ROOT) {
  writeFileSync(join(ROOT, "gitconfig"), "[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n");
}

// Git that only ever runs inside a temporary folder of its own, removed after the file's tests.
export function gitFolder(prefix) {
  const ROOT = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  quietGit(ROOT);
  afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

  function run(dir, args, { input, author } = {}) {
    const real = realpathSync(dir);
    if (!real.startsWith(ROOT + sep)) throw new Error(`refused: ${real} isn't inside ${ROOT}`);
    const options = { env: gitEnv(ROOT, author), encoding: "utf8", input, maxBuffer: 1 << 28, timeout: 30000 };
    const r = spawnSync("git", ["-C", real, "-c", "commit.gpgsign=false", ...args], options);
    if (r.error) throw r.error;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  // For making repos: it must work, and it gives its output without the last newline.
  function make(dir, args, options) {
    const r = run(dir, args, options);
    if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trimEnd();
  }
  function newRepo(name) {
    const dir = join(ROOT, name);
    mkdirSync(dir);
    const g = (...args) => make(dir, args);
    g("init", "-q", "-b", "main");
    const commit = (message, author) => {
      make(dir, ["commit", "-q", "--allow-empty", "-m", message], { author });
      return g("rev-parse", "HEAD");
    };
    return { dir, g, commit };
  }
  // `count` commits in a line on main, oldest first, made quickly.
  function manyCommits(dir, count, message = (i) => `n${i}`) {
    const each = (i) => `commit refs/heads/main\ncommitter T <t@example.com> ${1767225600 + i} +0000\ndata ${Buffer.byteLength(message(i))}\n${message(i)}\n`;
    make(dir, ["fast-import", "--quiet"], { input: Array.from({ length: count }, (_, i) => each(i)).join("") });
  }

  // `git(args)` with `options` in front. Every call is kept, for the read-only test at the end. `change` can change the
  // answer to a call (cut it off, fail it), or do something to the repo while it runs.
  const calls = [];
  const reader = (options) => (dir, change = (args, answer) => answer()) => async (args) => {
    calls.push(args);
    return change(args, () => run(dir, [...options, ...args]));
  };
  // gitIn is as Herdr runs it. oldGitIn is without safe.bareRepository, which Git before 2.38 doesn't know.
  return { ROOT, calls, gitIn: reader(READ), oldGitIn: reader(OLD_READ), make, manyCommits, newRepo, run };
}

// Git as Herdr runs it, in a folder outside the tests' own (this project's repo), with gitFolder's env and quiet config
// in a temporary folder of its own. It runs only what `allowed` lets through. → { git(args) (a promise), sync(args) }.
export function readerOf(dir) {
  const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "log-reader-")));
  quietGit(ROOT);
  afterAll(() => rmSync(ROOT, { recursive: true, force: true }));
  const sync = (args) => {
    if (!allowed(args)) throw new Error(`not read-only: ${JSON.stringify(args)}`);
    const r = spawnSync("git", [...READ, ...args], { cwd: dir, env: gitEnv(ROOT), encoding: "utf8", maxBuffer: 1 << 28, timeout: 30000 });
    if (r.error) throw r.error;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  return { sync, git: async (args) => sync(args) };
}

// Runs `work`, and calls `seen(name, text, arg, result)` for each text.split(arg) and text.indexOf(arg) in it. It
// shows how much work was done, which doesn't depend on how fast this computer is.
export async function watchText(seen, work) {
  const { split, indexOf } = String.prototype;
  const watched = (name, original) => function (...args) {
    const result = original.apply(this, args);
    seen(name, this, args[0], result);
    return result;
  };
  try {
    String.prototype.split = watched("split", split);
    String.prototype.indexOf = watched("indexOf", indexOf);
    return await work();
  } finally {
    Object.assign(String.prototype, { split, indexOf });
  }
}

// What comes before a command's name ("-c" with its value, "-C" without its folder), and then the name and what follows.
function parts(args) {
  const before = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("-")) return { before, command: args.slice(i) };
    before.push(args[i] === "-c" ? `-c ${args[i + 1]}` : args[i]);
    if (args[i] === "-c" || args[i] === "-C") i++;
  }
  return { before, command: [] };
}
export const subcommand = (args) => parts(args).command;
export const asks = (args, ...words) => words.every((word) => args.includes(word));

// Each command the Git log may use, and every option it may have, so a new one has to be added here on purpose. "--x="
// takes any value, `before` goes before the name (as --no-replace-objects can in all of them), and `names` is how many arguments that aren't options it may have.
// Nothing is an option after "--end-of-options" or "--". (Only git-read.js uses merge-tree.)
const DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "--submodule=short", "--src-prefix=", "--dst-prefix="]; // a commit's details' diffs
const LINES = ["-c diff.suppressBlankEmpty=false"];
const ALLOWED = {
  "for-each-ref": { options: ["--format=", "--contains="] },
  diff: { before: LINES, options: DIFF, names: 2 },
  show: { before: [...LINES, "--attr-source="], options: [...DIFF, "-s", "--no-show-signature", "--encoding=UTF-8", "--format=", "--root", "--remerge-diff"], names: 1 },
  log: {
    before: ["--literal-pathspecs", "-c trailer.separators=:", "-c core.commentChar=#"],
    options: [
      "-z", "--topo-order", "--decorate=full", "--decorate-refs=", "--no-show-signature", "--encoding=UTF-8", "--no-use-mailmap", "--no-follow", "--format=",
      "--max-count=", "--regexp-ignore-case", "--fixed-strings", "--grep=", "--author=", "--since-as-filter=", "--full-history",
      "--branches", "--remotes", "--tags",
    ],
  },
  "merge-tree": { before: ["--no-lazy-fetch", "--attr-source="], options: ["--write-tree", "--quiet", "--name-only", "--no-messages", "-z"] },
  remote: { options: [], names: 0 }, // a name could be `remote add`
  "rev-list": { options: ["--branches", "--not", "--remotes", "--max-count=", "--left-right", "--count"] },
  "rev-parse": { options: ["--verify", "--quiet", "--is-shallow-repository"] }, // and PLACE and COMMON
  status: { before: ["-C"], options: ["--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--untracked-files=normal"] },
  "symbolic-ref": { options: ["--short", "-q"], names: 1 }, // a second name would be written
};
// The checks of a worktree's place, and of whose it is: each one's options are allowed only together, in this command.
// No other rev-parse can have -C.
const PLACE = ["rev-parse", "--is-inside-work-tree", "--git-dir", "--show-prefix"];
const COMMON = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
const LIST = ["worktree", "list", "--porcelain", "-z"]; // only this, and only in the log's own folder: no other worktree command reads
const EMPTY_TREE = ["hash-object", "-t", "tree", "--no-filters", "/dev/null"]; // only this: it writes nothing
export function allowed(args) {
  const { before, command } = parts(args);
  const is = (whole) => JSON.stringify(command) === JSON.stringify(whole);
  if (is(LIST) || is(EMPTY_TREE)) return before.every((option) => option === "--no-replace-objects");
  if ([PLACE, COMMON].some(is)) return before.every((option) => option === "--no-replace-objects" || option === "-C");
  const [name, ...rest] = command;
  if (!Object.hasOwn(ALLOWED, name)) return false;
  const { before: first = [], options, names = Infinity } = ALLOWED[name];
  const end = rest.findIndex((arg) => arg === "--end-of-options" || arg === "--");
  const used = (end < 0 ? rest : rest.slice(0, end)).filter((arg) => arg.startsWith("-"));
  const known = (arg) => options.some((option) => (option.endsWith("=") ? arg.startsWith(option) : arg === option));
  return before.every((option) => option === "--no-replace-objects" || first.some((one) => (one.endsWith("=") ? option.startsWith(one) : option === one))) && used.every(known) && rest.filter((arg) => !arg.startsWith("-")).length <= names;
}
