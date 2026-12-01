// The card's reads with real Git, as hover.js runs them (readArgs). Every repo is made here, in one temporary folder with
// its own HOME and Git config, no system config, no outer GIT_* variables and no network (file:// only). Every program a
// repo can start is this test's own, and only adds a line to marks/ran in its case's folder.
import { test, expect, afterAll } from "bun:test";
import { spawnSync, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { readHover, readArgs } from "./git-hover.js";

// READ as it was at 9b949c1, and with no download guard: what the new reads are compared with.
const OLD_READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const oldArgs = (args) => [...OLD_READ, ...args];
const noGuard = (args) => readArgs(args).filter((a) => a !== "--no-lazy-fetch");

const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "card-reads-")));
const HOME = join(ROOT, "home");
mkdirSync(HOME);
const ENV = { PATH: process.env.PATH, HOME, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
writeFileSync(join(HOME, ".gitconfig"), "[user]\n\tname = T\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n[protocol \"file\"]\n\tallow = always\n[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n");
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, env: ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} (in ${cwd}): ${r.stderr}`);
  return r.stdout;
};
const put = (file, text) => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); };
const commit = (cwd, file, text, msg) => { put(join(cwd, file), text); git(cwd, "add", "-A"); git(cwd, "commit", "-q", "-m", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());

// The card's read in a folder, with the given way of building a command's arguments.
const card = (cwd, build = readArgs) => {
  const run = (args) => new Promise((resolve, reject) => execFile("git", build(args), { cwd, env: ENV, maxBuffer: 1 << 24 }, (err, stdout) => {
    if (!err) return resolve({ code: 0, stdout });
    typeof err.code === "number" ? resolve({ code: err.code, stdout }) : reject(err);
  }));
  return readHover(run, { cache: new Map(), timeout: 20000, sleep });
};
const failed = (p) => p.then(() => null, (e) => e ?? new Error("rejected"));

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

// An inner repo (feature is behind main, and conflicts), whose Git folder's files are committed in kit/ of an outer repo
// that does the same. `kit` is then a Git folder that only committed files made, with a program of its own.
const PROGRAMS = {
  clean: { attributes: "* filter=x\n", set: (c, p) => c.filter = [["filter.x.clean", p("p-clean", "cat")]] },
  merge: { attributes: "a.txt merge=m\n", set: (c, p) => c.filter = [["merge.m.driver", `${p("p-merge")} %O %A %B`]] },
  fsmonitor: { attributes: "", set: (c, p) => c.filter = [["core.fsmonitor", p("p-fsmonitor")]] },
  external: { attributes: "*.txt diff=x\n", set: (c, p) => c.filter = [["diff.external", p("p-external")], ["diff.x.textconv", p("p-textconv", "cat \"$1\"")]] },
};
function hostile(name, { kind, bare, index }) {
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
  const settings = [["core.worktree", "."], ["core.bare", String(bare)], ...spec.filter.map(([k, v]) => [k, v.replace(join(dir, "progs") + "/", "./")])];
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
  ["clean filter, worktree=., bare=false, no index", { kind: "clean", bare: false, index: false }],
  ["merge driver, worktree=., bare=true, with an index", { kind: "merge", bare: true, index: true }],
  ["merge driver, worktree=., bare=false, no index", { kind: "merge", bare: false, index: false }],
  ["core.fsmonitor, worktree=., bare=false, with an index", { kind: "fsmonitor", bare: false, index: true }],
  ["diff.external and a textconv, worktree=., bare=true, with an index", { kind: "external", bare: true, index: true }],
];
// The old reads (with no safe.bareRepository) run the program of these in the clone's committed Git folder: status runs a
// clean filter only for a tracked file with a work tree (bare=false) and an index, merge-tree runs a merge driver anyway.
const CAUGHT = ({ kind, bare, index }) => kind === "merge" || (kind === "clean" && !bare && index);

for (const [title, opts] of HOSTILE) {
  test(`hostile clone (${title}): in kit, below it and at the top, nothing runs and nothing is written`, async () => {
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
      if (where) expect(result).toBeInstanceOf(Error); // no card for a folder that only committed files made a repo
      else expect(result).toMatchObject({ branch: "feature", behind: 1, conflict: { files: 1 } });
    }
  }, 60000);
}

// A repo whose feature branch is behind main and conflicts, with a partial clone of it, the clone's `uploadpack` being
// a program of this test's (it adds a line, then does what the real one does).
function partial(name, filter) {
  const dir = base(name), src = join(dir, "src");
  mkdirSync(src);
  git(src, "init", "-q");
  git(src, "config", "uploadpack.allowFilter", "true");
  git(src, "config", "uploadpack.allowAnySHA1InWant", "true");
  commit(src, "a.txt", "one\n", "base");
  git(src, "checkout", "-q", "-b", "feature");
  commit(src, "a.txt", "feature\n", "feature");
  git(src, "checkout", "-q", "main");
  commit(src, "a.txt", "main\n", "main");
  const clone = join(dir, "clone");
  git(dir, "clone", "-q", `--filter=${filter}`, `file://${src}`, clone);
  git(clone, "switch", "-q", "feature");
  git(clone, "config", "remote.origin.uploadpack", `sh ${program(dir, "p-upload", "exec git upload-pack \"$@\"")}`);
  rmSync(join(dir, "marks", "ran"), { force: true });
  return { dir, clone };
}
for (const filter of ["blob:none", "tree:0"]) {
  test(`partial clone (${filter}): the conflict check downloads nothing and shows no warning while files are missing, and is right when they're there`, async () => {
    const { dir, clone } = partial(`partial-${filter.replace(":", "-")}`, filter);
    const before = snap(dir);
    const missing = await card(clone);
    expect([ran(dir), changes(before, snap(dir))]).toEqual([[], []]);
    expect(missing).toMatchObject({ branch: "feature", behind: 1, conflict: null });
    const without = await card(clone, noGuard); // the control: without --no-lazy-fetch it downloads
    expect(ran(dir).length).toBeGreaterThan(0);
    expect(without).toMatchObject({ conflict: { files: 1 } });
    const lines = ran(dir).length;
    expect(await card(clone)).toMatchObject({ branch: "feature", behind: 1, conflict: { files: 1 } });
    expect(ran(dir).length).toBe(lines);
  }, 60000);
}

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
test("the same answers as before, whole, in ordinary repos, a linked worktree, a submodule, a bare repo's worktree, no commits and a detached HEAD", async () => {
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

test("a real bare repo: what the card did before, and now", async () => {
  const { at } = ordinary("bare");
  const [now, old] = [await failed(card(at("bare.git"))), await card(at("bare.git"), oldArgs)];
  expect(now).toBeInstanceOf(Error); // no card at all: Git won't use a bare repo it found by its folder
  expect(old).toMatchObject({ branch: "main", status: null });
}, 60000);
