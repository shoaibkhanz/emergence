// What the Git log's tests share (log-read.test.js, log-refs.test.js): real Git, and the rule that it only reads.
// Not a test, nor part of the mod.
import { afterAll } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { READ } from "./git-read.js";

// Nothing is passed on from outside but PATH, to find Git. The ceiling stops Git from looking for a repo above ROOT.
const gitEnv = (ROOT, author = "Test") => ({
  PATH: process.env.PATH, HOME: join(ROOT, "home"), GIT_CONFIG_GLOBAL: join(ROOT, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: ROOT,
  GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: "t@example.com", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "t@example.com", GIT_COMMITTER_DATE: "2026-01-02T00:00:00Z",
});

// Git that only ever runs inside a temporary folder of its own, removed after the file's tests.
export function gitFolder(prefix) {
  const ROOT = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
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

  // `git(args)` as Herdr runs it, with READ in front. Every call is kept, for the read-only test at the end. `change`
  // can change the answer to a call (cut it off, fail it), or do something to the repo while it runs.
  const calls = [];
  const gitIn = (dir, change = (args, answer) => answer()) => async (args) => {
    calls.push(args);
    return change(args, () => run(dir, [...READ, ...args]));
  };
  return { ROOT, calls, gitIn, make, manyCommits, newRepo, run };
}

// The subcommand and what follows it, without the options before it.
export const subcommand = (args) => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-C" || args[i] === "-c") i++;
    else if (!args[i].startsWith("-")) return args.slice(i);
  }
  return [];
};
export const asks = (args, ...words) => words.every((word) => args.includes(word));

// Each subcommand the Git log may use, and what must be true of the arguments after it so that it only reads.
const noFile = (rest) => !rest.slice(0, rest.includes("--") ? rest.indexOf("--") : rest.length).some((arg) => arg.startsWith("--output"));
const ALLOWED = {
  log: noFile, show: noFile, diff: noFile, "rev-parse": () => true, "rev-list": () => true, "for-each-ref": () => true,
  status: () => true, "merge-tree": () => true,
  "symbolic-ref": (rest) => rest.filter((arg) => !arg.startsWith("-")).length === 1, // a second name would be written
  worktree: (rest) => rest[0] === "list",
  remote: (rest) => rest.length === 0,
};
export const allowed = ([name, ...rest]) => Object.hasOwn(ALLOWED, name) && ALLOWED[name](rest);
