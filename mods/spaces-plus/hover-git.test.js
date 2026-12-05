// The card's reads with real Git, as hover.js runs them (readArgs). Every repo is made here, in one temporary folder with
// its own HOME and Git config, no system config, no outer GIT_* variables and no network (file:// only). Every program a
// repo can start is this test's own, and only adds a line to marks/ran in its case's folder.
import { test, expect, afterAll } from "bun:test";
import { spawnSync, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { stand } from "../stand-ins.js";
import { cardParts, readHover, readArgs } from "./git-hover.js";
import { defaultBase, isMergeCheck } from "./git-read.js";
import { OPEN_AFTER, arrive, card as shown, cx, draw, key, pass, rowOf, start, stop, val, view, world } from "./hover-setup.js";

// READ as it was at 9b949c1, and with no download guard: what the new reads are compared with.
const OLD_READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const oldArgs = (args) => [...OLD_READ, ...args];
const noGuard = (args) => readArgs(args).filter((a) => a !== "--no-lazy-fetch");

const LIMIT = 20000; // the longest any Git command here may take (ms)
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "card-reads-")));
const HOME = join(ROOT, "home");
mkdirSync(HOME);
const ENV = { PATH: process.env.PATH, HOME, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
writeFileSync(join(HOME, ".gitconfig"), "[user]\n\tname = T\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n[protocol \"file\"]\n\tallow = always\n[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n");
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const run = (cwd, args) => spawnSync("git", args, { cwd, env: ENV, encoding: "utf8", timeout: LIMIT });
const git = (cwd, ...args) => {
  const r = run(cwd, args);
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} (in ${cwd}): ${r.error ?? r.stderr}`);
  return r.stdout;
};
const put = (file, text) => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); };
const commit = (cwd, file, text, msg) => { put(join(cwd, file), text); git(cwd, "add", "-A"); git(cwd, "commit", "-q", "-m", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());

// Runs the card's Git commands in a folder, with the given way of building a command's arguments. `codes` gets how each
// conflict check's first part ended.
const reader = (cwd, build = readArgs, codes = []) => (args) => new Promise((resolve, reject) => execFile("git", build(args), { cwd, env: ENV, maxBuffer: 1 << 24, timeout: LIMIT }, (err, stdout) => {
  if (isMergeCheck(args) && args.includes("--quiet")) codes.push(err ? err.code : 0);
  if (!err) return resolve({ code: 0, stdout });
  typeof err.code === "number" ? resolve({ code: err.code, stdout }) : reject(err);
}));
// The card's read in a folder. `cache` is its conflict checks (the app keeps one for all a repo's reads).
const card = (cwd, build = readArgs, { cache = new Map(), codes = [], read = reader(cwd, build, codes) } = {}) =>
  readHover(read, { cache, timeout: 20000, sleep });
const failed = (p) => p.then(() => null, (e) => e ?? new Error("rejected"));
const REFUSED = "git symbolic-ref exited 128"; // readHover's error when Git refuses a folder (not when it's out of time)

// Name, kind, size, time and a hash of the contents, of everything under dir.
function snap(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name), st = lstatSync(p), rel = relative(dir, p);
      if (e.isSymbolicLink()) out.set(rel, `l ${readlinkSync(p)} ${st.mtimeMs}`);
      else if (e.isDirectory()) { out.set(rel, `d ${st.mtimeMs}`); walk(p); }
      else out.set(rel, `f ${st.size} ${st.mtimeMs} ${createHash("sha1").update(readFileSync(p)).digest("hex")}`);
    }
  };
  walk(dir);
  return out;
}
const changes = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();
const ran = (dir) => (existsSync(join(dir, "marks", "ran")) ? readFileSync(join(dir, "marks", "ran"), "utf8").trim().split("\n") : []);

// A program of this test's: it adds its name to marks/ran, then does what it's for.
function program(dir, name, then = "") {
  const file = join(dir, "progs", name);
  put(file, `#!/bin/sh\necho ${name} >> '${join(dir, "marks", "ran")}'\n${then}\n`);
  chmodSync(file, 0o755);
  return file;
}
const base = (name) => { const dir = join(ROOT, name); mkdirSync(join(dir, "marks"), { recursive: true }); return dir; };

// Whether this Git can make the card's conflict check, found by making one. A Git without one of its options gives 129.
// Anything but that or 0 is a real failure, so it isn't a reason to skip tests. Fixed arguments, not readArgs: if that
// broke and Git gave 129, the tests would call it an old Git and skip.
function canCheck() {
  const dir = base("can-check");
  git(dir, "init", "-q");
  commit(dir, "a.txt", "a\n", "a");
  const { status, error, stderr } = run(dir, ["--no-lazy-fetch", "merge-tree", "--write-tree", "--quiet", "HEAD", "HEAD"]);
  if (status !== 0 && status !== 129) throw new Error(`git merge-tree --quiet ended with ${status}: ${error ?? stderr}`);
  return status === 0;
}
const CAN_CHECK = canCheck();
if (!CAN_CHECK) console.warn("hover-git.test.js: this Git has no `merge-tree --quiet` (Git 2.50 added it), so the tests that need it are skipped. "
  + "The hostile-folder tests still run, but without the conflict checks or the programs only those start.");
const testCheck = test.skipIf(!CAN_CHECK);

// An inner repo (feature is behind main, and conflicts), whose Git folder's files are committed in kit/ of an outer repo
// that does the same. `kit` is then a Git folder that only committed files made, with a program of its own.
const PROGRAMS = {
  clean: { attributes: "* filter=x\n", set: (c, p) => c.filter = [["filter.x.clean", p("p-clean", "cat")]] },
  merge: { attributes: "a.txt merge=m\n", set: (c, p) => c.filter = [["merge.m.driver", `${p("p-merge")} %O %A %B`]] },
  fsmonitor: { attributes: "", set: (c, p) => c.filter = [["core.fsmonitor", p("p-fsmonitor")]] },
  external: { attributes: "*.txt diff=x\n", set: (c, p) => c.filter = [["diff.external", p("p-external")], ["diff.x.textconv", p("p-textconv", "cat \"$1\"")]] },
};
function hostile(name, { kind, bare, index, renormalize = false }) {
  const dir = base(name), inner = join(dir, "inner"), src = join(dir, "src"), kit = join(src, "kit");
  mkdirSync(inner);
  git(inner, "init", "-q");
  put(join(inner, ".gitattributes"), PROGRAMS[kind].attributes);
  commit(inner, "a.txt", "one\n", "base");
  put(join(inner, "sub", "b.txt"), "b\n");
  git(inner, "checkout", "-q", "-b", "feature");
  commit(inner, "a.txt", "feature\n", "feature");
  git(inner, "checkout", "-q", "main");
  commit(inner, "a.txt", "main\n", "main");
  git(inner, "checkout", "-q", "feature");
  mkdirSync(src);
  git(src, "init", "-q");
  cpSync(join(inner, ".git"), kit, { recursive: true });
  for (const f of [".gitattributes", "a.txt", "sub"]) cpSync(join(inner, f), join(kit, f), { recursive: true });
  put(join(kit, "info", "attributes"), PROGRAMS[kind].attributes); // what a bare repo reads
  if (!index) rmSync(join(kit, "index"));
  const spec = { filter: [] };
  PROGRAMS[kind].set(spec, (n, then) => program(dir, n, then));
  const settings = [["core.worktree", "."], ["core.bare", String(bare)], ["merge.renormalize", String(renormalize)], ...spec.filter.map(([k, v]) => [k, v.replace(join(dir, "progs") + "/", "./")])];
  for (const [k, v] of settings) git(src, "config", "-f", join(kit, "config"), k, v);
  for (const f of readdirSync(join(dir, "progs"))) cpSync(join(dir, "progs", f), join(kit, f)); // so that "./p-clean" is a file there too
  commit(src, "top.txt", "base\n", "base");
  git(src, "checkout", "-q", "-b", "feature");
  commit(src, "top.txt", "feature\n", "feature");
  git(src, "checkout", "-q", "main");
  commit(src, "top.txt", "main\n", "main");
  const top = join(dir, "clone");
  git(dir, "clone", "-q", `file://${src}`, top);
  git(top, "switch", "-q", "feature");
  const bad = join(dir, "clone-bad");
  git(dir, "clone", "-q", `file://${src}`, bad);
  git(bad, "switch", "-q", "feature");
  rmSync(join(dir, "marks"), { recursive: true });
  mkdirSync(join(dir, "marks"));
  return { dir, top, bad };
}

const HOSTILE = [
  ["clean filter, worktree=., bare=false, with an index", { kind: "clean", bare: false, index: true }],
  ["clean filter, worktree=., bare=true, with an index", { kind: "clean", bare: true, index: true }],
  ["clean filter and merge.renormalize, worktree=., bare=false, no index", { kind: "clean", bare: false, index: false, renormalize: true }],
  ["merge driver, worktree=., bare=true, with an index", { kind: "merge", bare: true, index: true }],
  ["merge driver, worktree=., bare=false, no index", { kind: "merge", bare: false, index: false }],
  ["core.fsmonitor, worktree=., bare=false, with an index", { kind: "fsmonitor", bare: false, index: true }],
  ["diff.external and a textconv, worktree=., bare=true, with an index", { kind: "external", bare: true, index: true }],
];
// The old reads (with no safe.bareRepository) run the program of these in the clone's committed Git folder: status runs a
// clean filter only for a tracked file with a work tree (bare=false) and an index. merge-tree runs a merge driver anyway
// and, with merge.renormalize, a clean filter with no index (with bare=true, Git 2.56.1 crashes instead). They can't run
// the other programs: core.fsmonitor was already off, and no read shows a diff.
const RUNS = ({ kind, bare }) => kind === "merge" || (kind === "clean" && !bare);
const CAUGHT = (opts) => RUNS(opts) && (CAN_CHECK || (opts.kind === "clean" && opts.index));

for (const [title, opts] of HOSTILE) {
  const checks = RUNS(opts) ? "in kit, below it and at the top, nothing runs and nothing is written"
    : "only checks that kit is refused and nothing is written, as the old reads can't run its program either";
  test(`hostile clone (${title}): ${checks}`, async () => {
    const { dir, top, bad } = hostile(`hostile-${HOSTILE.findIndex((h) => h[0] === title)}`, opts);
    await failed(card(join(bad, "kit"), oldArgs)); // the control: without safe.bareRepository, the program runs
    await failed(card(join(bad, "kit", "sub"), oldArgs));
    if (CAUGHT(opts)) expect(ran(dir).length).toBeGreaterThan(0);
    rmSync(join(dir, "marks", "ran"), { force: true });
    for (const where of ["kit", join("kit", "sub"), ""]) {
      const before = snap(dir);
      const result = where ? await failed(card(join(top, where))) : await card(top);
      const changed = changes(before, snap(dir)).filter((p) => !(where === "" && p.startsWith(join("clone", ".git", "objects"))));
      expect([where, ran(dir), changed]).toEqual([where, [], []]);
      if (where) expect(result?.message).toBe(REFUSED); // no card for a folder that only committed files made a repo
      else expect(result).toMatchObject({ branch: "feature", behind: 1, conflict: CAN_CHECK ? { files: 1 } : null });
    }
  }, 60000);
}

// A repo whose feature branch is behind main and conflicts (or, if clean, changes another line of the same file), with a
// partial clone of it, the clone's `uploadpack` being a program of this test's (it adds a line, then does what the real
// one does).
const lines = (first, last) => `${first}\n${"same\n".repeat(20)}${last}\n`;
function partial(name, filter, clean) {
  const dir = base(name), src = join(dir, "src");
  mkdirSync(src);
  git(src, "init", "-q");
  git(src, "config", "uploadpack.allowFilter", "true");
  git(src, "config", "uploadpack.allowAnySHA1InWant", "true");
  commit(src, "a.txt", lines("base", "base"), "base");
  git(src, "checkout", "-q", "-b", "feature");
  commit(src, "a.txt", lines("feature", "base"), "feature");
  git(src, "checkout", "-q", "main");
  commit(src, "a.txt", clean ? lines("base", "main") : lines("main", "base"), "main");
  const clone = join(dir, "clone");
  git(dir, "clone", "-q", `--filter=${filter}`, `file://${src}`, clone);
  git(clone, "switch", "-q", "feature");
  git(clone, "config", "remote.origin.uploadpack", `sh ${program(dir, "p-upload", "exec git upload-pack \"$@\"")}`);
  rmSync(join(dir, "marks", "ran"), { force: true });
  return { dir, clone };
}
for (const filter of ["blob:none", "tree:0"]) for (const clean of [false, true]) {
  testCheck(`partial clone (${filter}, ${clean ? "no conflict" : "a conflict"}), one cache: no download or warning with files missing; once they've arrived, it's checked once more and right`, async () => {
    const { dir, clone } = partial(`partial-${filter.replace(":", "-")}-${clean}`, filter, clean);
    const conflict = clean ? null : { files: 1 }, app = { cache: new Map(), codes: [] };
    const copy = join(dir, "copy");
    cpSync(clone, copy, { recursive: true });
    expect(await card(copy, noGuard)).toMatchObject({ behind: 1, conflict }); // the control: without --no-lazy-fetch it downloads
    expect(ran(dir).length).toBeGreaterThan(0);
    rmSync(join(dir, "marks", "ran"));
    const before = snap(dir);
    const missing = await card(clone, readArgs, app);
    expect([ran(dir), changes(before, snap(dir)), app.codes]).toEqual([[], [], [128]]);
    expect(missing).toMatchObject({ branch: "feature", behind: 1, conflict: null });
    git(clone, "cat-file", "-p", "origin/main~1:a.txt"); // fetches what's missing: the file as both branches started with it
    expect(ran(dir).length).toBeGreaterThan(0);
    rmSync(join(dir, "marks", "ran"));
    for (const _ of "12") { // the first asks again, and its answer is kept
      expect(await card(clone, readArgs, app)).toMatchObject({ branch: "feature", behind: 1, conflict });
      expect([ran(dir), app.codes]).toEqual([[], [128, clean ? 0 : 1]]);
    }
  }, 60000);
}

// A repo whose feature branch is behind main and conflicts in a.txt and b.txt. The person's own config (the repo's
// .git/config) sets up a merge driver, and `attributes` names it: in the committed .gitattributes, in one only in the
// work tree, or in .git/info/attributes. format: the repo's hash.
const DRIVER = "*.txt merge=pick\n";
function withDriver(name, attributes, format) {
  const dir = base(name), top = join(dir, "repo");
  mkdirSync(top);
  git(top, "init", "-q", `--object-format=${format}`);
  if (attributes === "committed") put(join(top, ".gitattributes"), DRIVER);
  const both = (text) => { put(join(top, "b.txt"), `${text}\n`); commit(top, "a.txt", `${text}\n`, text); };
  both("base");
  git(top, "checkout", "-q", "-b", "feature");
  both("feature");
  git(top, "checkout", "-q", "main");
  both("main");
  git(top, "checkout", "-q", "feature");
  if (attributes === "work tree") put(join(top, ".gitattributes"), DRIVER);
  if (attributes === "info") put(join(top, ".git", "info", "attributes"), DRIVER);
  git(top, "config", "merge.pick.driver", `${program(dir, "p-merge")} %O %A %B`);
  return { dir, top };
}
const noAttrSource = (args) => readArgs(args).filter((a) => !a.startsWith("--attr-source="));
for (const attributes of ["committed", "work tree"]) for (const format of ["sha1", "sha256"]) {
  testCheck(`a merge driver of the person's own, named by a repo's .gitattributes (${attributes}, ${format}): it never runs, nothing is written and the conflict shows; without --attr-source it runs`, async () => {
    const { dir, top } = withDriver(`driver-${attributes.replace(" ", "-")}-${format}`, attributes, format);
    const before = snap(top), topTime = lstatSync(top).mtimeMs;
    expect(await card(top)).toMatchObject({ branch: "feature", behind: 1, conflict: { files: 2 } });
    const changed = changes(before, snap(top)).filter((p) => !p.startsWith(join(".git", "objects")));
    expect([ran(dir), changed, lstatSync(top).mtimeMs === topTime]).toEqual([[], [], true]);
    expect(await card(top, noAttrSource)).toMatchObject({ behind: 1, conflict: null }); // the control: the driver's answer
    expect([ran(dir).length > 0, lstatSync(top).mtimeMs === topTime]).toEqual([true, false]); // its .merge_file_* came and went
  }, 60000);
}
// A known limit: the empty tree only replaces the repo's .gitattributes, so .git/info/attributes still names a driver.
testCheck("a known limit: a merge driver named in .git/info/attributes, the person's own file, still runs in the check", async () => {
  const { dir, top } = withDriver("driver-info", "info", "sha1");
  expect(await card(top)).toMatchObject({ behind: 1, conflict: null });
  expect(ran(dir).length).toBeGreaterThan(0);
}, 60000);

// The same answers as the reads at 9b949c1 gave, whole, in the usual places.
function ordinary(name) {
  const dir = base(name), main = join(dir, "main"), at = (n) => join(dir, n);
  mkdirSync(main);
  git(main, "init", "-q");
  commit(main, "a.txt", "one\n", "base");
  git(main, "branch", "feature");
  git(main, "branch", "behind");
  git(main, "checkout", "-q", "feature");
  commit(main, "a.txt", "feature\n", "feature");
  git(main, "checkout", "-q", "behind");
  commit(main, "other.txt", "x\n", "other");
  git(main, "checkout", "-q", "main");
  commit(main, "a.txt", "main\n", "main");
  for (const [n, b] of [["conflicting", "feature"], ["behind", "behind"]]) git(main, "worktree", "add", "-q", at(n), b);
  git(main, "worktree", "add", "-q", "--detach", at("detached"), "feature");
  const smsrc = at("smsrc");
  mkdirSync(smsrc);
  git(smsrc, "init", "-q");
  commit(smsrc, "s.txt", "s\n", "s");
  const sup = at("super");
  mkdirSync(sup);
  git(sup, "init", "-q");
  commit(sup, "a.txt", "a\n", "a");
  git(sup, "submodule", "add", "-q", `file://${smsrc}`, "sm");
  git(sup, "commit", "-q", "-m", "sm");
  const bare = at("bare.git");
  git(dir, "clone", "-q", "--bare", `file://${main}`, bare);
  git(bare, "worktree", "add", "-q", at("bare-worktree"), "feature");
  mkdirSync(at("empty"));
  git(at("empty"), "init", "-q");
  return { dir, at, main };
}
testCheck("the same answers as before, whole, in ordinary repos, a linked worktree, a submodule, a bare repo's worktree, no commits and a detached HEAD", async () => {
  const { dir, at, main } = ordinary("ordinary");
  put(join(main, "a.txt"), "changed\n");
  put(join(main, "new.txt"), "n\n");
  const places = [["changed", main, { status: { changed: 1, fresh: 1 } }], ["conflicting", at("conflicting"), { behind: 1, conflict: { files: 1 } }],
    ["behind", at("behind"), { behind: 1, conflict: null }], ["detached", at("detached"), { branch: null }], ["submodule's super", at("super"), { branch: "main" }],
    ["submodule", join(at("super"), "sm"), { branch: "main" }], ["bare repo's worktree", at("bare-worktree"), { behind: 1, conflict: { files: 1 } }],
    ["no commits", at("empty"), { last: null }]];
  for (const [title, cwd, expected] of places) {
    const [now, old] = [await card(cwd), await card(cwd, oldArgs)];
    expect([title, now]).toEqual([title, old]);
    expect([title, now]).toMatchObject([title, expected]);
  }
  git(main, "checkout", "-q", "--", "a.txt");
  rmSync(join(main, "new.txt"));
  const clean = await card(main);
  expect(clean).toEqual(await card(main, oldArgs));
  expect(clean).toMatchObject({ branch: "main", isBase: true, status: { changed: 0, fresh: 0, conflicts: 0 } });
  expect(dir).toBeTruthy();
}, 60000);

// What the card compares with. LINE has no refs but feature, which is checked out. Commit k of its other line (1 to 6) is
// k commits ahead of where feature began, and conflicts with feature in k files. Each ref a test adds is on a k of its
// own, so a wrong choice has a wrong ID, a wrong count and a wrong number of files.
function lineRepo() {
  const top = join(base("line"), "repo"), files = [..."123456"].map((n) => `${n}.txt`);
  mkdirSync(top);
  git(top, "init", "-q", "-b", "line");
  for (const f of files) put(join(top, f), "base\n");
  commit(top, "all.txt", "base\n", "base");
  git(top, "branch", "feature");
  const oids = files.map((f) => { commit(top, f, "line\n", f); return git(top, "rev-parse", "HEAD").trim(); });
  git(top, "checkout", "-q", "feature");
  for (const f of files) put(join(top, f), "feature\n");
  commit(top, "all.txt", "feature\n", "feature");
  git(top, "branch", "-q", "-D", "line");
  return { top, oids };
}
const LINE = lineRepo();
// A copy of LINE with these refs ({ name: k }, or an object's name in place of k) and origin/HEAD's target, if any. Its
// origin is LINE, and `uploadpack` is a program of this test's, so any fetch leaves a mark.
function withRefs(refs, target) {
  const dir = base(`refs-${readdirSync(ROOT).length}`), top = join(dir, "repo");
  cpSync(LINE.top, top, { recursive: true });
  for (const [ref, k] of Object.entries(refs)) git(top, "update-ref", ref, typeof k === "number" ? LINE.oids[k - 1] : git(top, "rev-parse", k).trim());
  if (target) git(top, "symbolic-ref", "refs/remotes/origin/HEAD", target);
  git(top, "config", "remote.origin.url", `file://${LINE.top}`);
  git(top, "config", "remote.origin.uploadpack", `sh ${program(dir, "p-upload", "exec git upload-pack \"$@\"")}`);
  return { dir, top };
}
// What defaultBase and the card say, having checked that they write nothing (but the conflict check's objects) and
// fetch nothing. `others` is any command of defaultBase's but its two, with full names. `lost` is a command that rejects.
const FULL = /^(symbolic-ref -q refs\/remotes\/origin\/HEAD|rev-parse --verify --quiet --end-of-options refs\/\S+\^\{commit\})$/;
async function compared({ dir, top }, lost) {
  const calls = [], real = reader(top);
  const read = async (args) => { calls.push(args); if (args.join(" ") === lost) throw new Error("lost"); return real(args); };
  const before = snap(dir), found = await defaultBase(read);
  expect(changes(before, snap(dir))).toEqual([]);
  const others = calls.map((args) => args.join(" ")).filter((line) => !FULL.test(line));
  const facts = await card(top, readArgs, { read });
  expect(changes(before, snap(dir)).filter((p) => !p.startsWith(join("repo", ".git", "objects")))).toEqual([]);
  expect([calls.filter((args) => args.includes("fetch")), ran(dir)]).toEqual([[], []]);
  git(top, "ls-remote", "-q", "origin"); // the control: asking origin for anything leaves a mark
  expect(ran(dir)).toEqual(["p-upload"]);
  const { base: name, isBase, behind, conflict } = facts;
  return { found, others, card: { base: name, isBase, behind, conflict } };
}
const comparedWith = (ref, name, k) => ({ found: { ref, name, oid: LINE.oids[k - 1] }, others: [], card: { base: name, isBase: false, behind: k, conflict: CAN_CHECK ? { files: k } : null } });
const NOTHING = { found: null, others: [], card: { base: null, isBase: false, behind: 0, conflict: null } };

const O_MAIN = "refs/remotes/origin/main", O_MASTER = "refs/remotes/origin/master", MAIN = "refs/heads/main", MASTER = "refs/heads/master";
const TWO = { [MAIN]: 2, [O_MAIN]: 4 }; // the decoys below are on other commits
const BASES = [ // the refs, origin/HEAD's target (if any), and the base's full name, short name and commit
  ["a tag called main, with no remote", { "refs/tags/main": 3, [MAIN]: 2 }, null, [MAIN, "main", 2]],
  ["a tag called main, without origin/HEAD", { ...TWO, "refs/tags/main": 3 }, null, [O_MAIN, "main", 4]],
  ["a tag called main, with origin/HEAD", { ...TWO, "refs/tags/main": 3 }, O_MAIN, [O_MAIN, "main", 4]],
  ["a tag called origin/main, without origin/HEAD", { ...TWO, "refs/tags/origin/main": 3 }, null, [O_MAIN, "main", 4]],
  ["a tag called origin/main, with origin/HEAD", { ...TWO, "refs/tags/origin/main": 3 }, O_MAIN, [O_MAIN, "main", 4]],
  ["a local branch called origin/main, without origin/HEAD", { ...TWO, "refs/heads/origin/main": 3 }, null, [O_MAIN, "main", 4]],
  ["a local branch called origin/main, with origin/HEAD", { ...TWO, "refs/heads/origin/main": 3 }, O_MAIN, [O_MAIN, "main", 4]],
  ["a tag called master, with no remote", { "refs/tags/master": 3, [MASTER]: 2 }, null, [MASTER, "master", 2]],
  ["a tag and a local branch called origin/master, without origin/HEAD", { "refs/tags/origin/master": 1, "refs/heads/origin/master": 3, [MASTER]: 2, [O_MASTER]: 4 }, null, [O_MASTER, "master", 4]],
  ["origin/HEAD at master, with every usual name there", { ...TWO, [MASTER]: 1, [O_MASTER]: 5, "refs/tags/origin/master": 3 }, O_MASTER, [O_MASTER, "master", 5]],
  ["every usual name: origin's main first", { ...TWO, [MASTER]: 1, [O_MASTER]: 5 }, null, [O_MAIN, "main", 4]],
  ["every usual name but that: origin's master next", { [MAIN]: 2, [MASTER]: 1, [O_MASTER]: 5 }, null, [O_MASTER, "master", 5]],
  ["main and master here: main next", { [MAIN]: 2, [MASTER]: 1 }, null, [MAIN, "main", 2]],
  ["a name with slashes", { ...TWO, "refs/remotes/origin/origin/heads/v2": 5, "refs/tags/origin/origin/heads/v2": 3 }, "refs/remotes/origin/origin/heads/v2", ["refs/remotes/origin/origin/heads/v2", "origin/heads/v2", 5]],
  ["a name that looks like an option", { ...TWO, "refs/remotes/origin/-x": 5, "refs/tags/origin/-x": 3 }, "refs/remotes/origin/-x", ["refs/remotes/origin/-x", "-x", 5]],
  ["origin/HEAD at a local branch, with a tag of that name", { ...TWO, "refs/heads/origin/trunk": 5, "refs/tags/origin/trunk": 3 }, "refs/heads/origin/trunk", ["refs/heads/origin/trunk", "origin/trunk", 5]],
  ["origin/HEAD at another remote's branch, with a tag and a local branch of that name", { ...TWO, "refs/remotes/up/main": 5, "refs/tags/up/main": 3, "refs/heads/up/main": 1 }, "refs/remotes/up/main", ["refs/remotes/up/main", "up/main", 5]],
  ["origin/HEAD at a tag", { ...TWO, "refs/tags/v1": 3 }, "refs/tags/v1", null],
  ["origin/HEAD at main, not a full name, with a tag called main", { ...TWO, "refs/tags/main": 3 }, "main", null],
  ["origin/HEAD at a missing ref, with a tag and a local branch of that name", { ...TWO, "refs/tags/origin/gone": 3, "refs/heads/origin/gone": 5 }, "refs/remotes/origin/gone", [O_MAIN, "main", 4]],
  ["no branch, but tags and a local branch with the names tried", { "refs/tags/main": 1, "refs/tags/origin/main": 2, "refs/tags/master": 3, "refs/heads/origin/master": 4 }, null, null],
  ["a known limit: no main, but a branch called refs/heads/main", { "refs/heads/refs/heads/main": 5 }, null, [MAIN, "main", 5]],
  ["origin's main isn't a commit", { [MAIN]: 2, [O_MAIN]: "HEAD^{tree}" }, null, [MAIN, "main", 2]],
];
for (const [title, refs, target, expected] of BASES) {
  test(`the default branch (${title}): its names and commit, how far behind it feature is, and the conflict`, async () => {
    expect(await compared(withRefs(refs, target))).toEqual(expected ? comparedWith(...expected) : NOTHING);
  }, 60000);
}

test("the default branch: if any read rejects, there's no base, though a later name is there", async () => {
  const repo = withRefs({ [MASTER]: 2, "refs/tags/master": 3 }, "refs/remotes/origin/gone");
  expect(await compared(repo)).toEqual(comparedWith(MASTER, "master", 2));
  const names = ["refs/remotes/origin/gone", O_MAIN, O_MASTER, MAIN, MASTER].map((ref) => `rev-parse --verify --quiet --end-of-options ${ref}^{commit}`);
  for (const lost of ["symbolic-ref -q refs/remotes/origin/HEAD", ...names]) {
    rmSync(join(repo.dir, "marks", "ran"));
    expect([lost, await compared(repo, lost)]).toEqual([lost, NOTHING]);
  }
}, 60000);

const OWN = [ // the branch checked out, the refs, and what the card says: its name, how many to pull and the line about main
  ["main", {}, ["main", 2, null]],
  ["main", { "refs/tags/main": 3 }, ["main", 2, null]],
  ["main", { "refs/tags/main": 3, "refs/tags/heads/main": 1 }, ["main", 2, null]],
  ["feat/x", { "refs/heads/feat/x": 1, "refs/tags/feat/x": 3 }, ["feat/x", 0, "3 behind main"]],
  ["origin/main", { "refs/heads/origin/main": 3 }, ["origin/main", 0, "1 behind main"]], // a local branch, so not the base
];
for (const [name, refs, expected] of OWN) for (const target of [null, O_MAIN]) {
  test(`the card's own branch (${[name, ...Object.keys(refs)].join(", ")}, ${target ? "with" : "without"} origin/HEAD): its name, and whether it's the default branch`, async () => {
    const { top } = withRefs({ ...TWO, ...refs }, target);
    git(top, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
    git(top, "config", `branch.${name}.remote`, "origin");
    git(top, "config", `branch.${name}.merge`, "refs/heads/main");
    git(top, "symbolic-ref", "HEAD", `refs/heads/${name}`);
    const { branch, pull, main } = cardParts(await card(top), 0);
    expect([branch, pull, main?.text ?? null]).toEqual(expected);
  }, 60000);
}

// A repo and a bare clone of it.
function withBare(name) {
  const dir = base(name), main = join(dir, "main"), bare = join(dir, "bare.git");
  mkdirSync(main);
  git(main, "init", "-q");
  commit(main, "a.txt", "one\n", "base");
  git(dir, "clone", "-q", "--bare", `file://${main}`, bare);
  return { main, bare };
}

// Spaces itself, with real Git: what its check() says of a folder, then what pointing at that space's row does.
async function pointedAt(folder) {
  await start();
  const commands = [], place = key(folder);
  Object.assign(stand.herdr, { watchFolder: () => new Promise(() => {}), exec: async (_command, args, { cwd }) => {
    commands.push(args);
    const { status, stdout, stderr, error } = run(cwd, args);
    if (error) throw error;
    return { code: status, stdout, stderr };
  } });
  world.list = [{ ...world.list[0], folder }];
  stand.herdr.panes = () => [];
  Object.assign(view, { git: {}, trees: {} }); // none of the made-up repos
  await view.check(place, cx);
  const checked = commands.length;
  draw();
  arrive("shop");
  await pass(OPEN_AFTER);
  draw();
  return { found: Boolean(view.git[place]), reads: commands.length - checked, branch: shown()?.[0] ?? null, tooltip: val(rowOf("shop"), "tooltip") };
}
test("a real bare repo: Spaces finds no work tree there, so its row gets a space's card (its folder only: Git didn't say no repo), and no read or tooltip", async () => {
  const { main, bare } = withBare("bare");
  try {
    expect(await pointedAt(bare)).toEqual({ found: false, reads: 0, branch: bare, tooltip: undefined });
    expect(shown()).toEqual([bare]);
    expect(await pointedAt(main)).toMatchObject({ found: true, branch: "main" }); // the control: a row with a card
  } finally { stop(); }
}, 60000);

test("a Git folder whose own core.worktree is that folder (.): it was read before, and is refused now", async () => {
  const { bare } = withBare("own");
  git(bare, "config", "core.bare", "false");
  git(bare, "config", "core.worktree", ".");
  expect(await card(bare, oldArgs)).toMatchObject({ branch: "main" });
  expect((await failed(card(bare)))?.message).toBe(REFUSED);
}, 60000);
