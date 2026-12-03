import { setDefaultTimeout, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defaultBase, parseWorktrees, READ } from "./git-read.js";
import { findCommit, fingerprint as fingerprintWith, logArgs, readBranches, readLog } from "./log-read.js";
import { OLD_READ, allowed, asks, gitFolder, subcommand, watchText } from "./log-setup.js";

setDefaultTimeout(30000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, make, manyCommits, newRepo, run } = gitFolder("log-refs-");
const LIMIT = 8388608; // what Herdr keeps of a program's output, in bytes
const still = async () => {}; // a pause that does not wait
const fingerprint = (git, worktrees, pause = still) => fingerprintWith(git, worktrees, pause);
const TOP = "true\n.git\n\n"; // what Git says at the top of an ordinary repo
const REPO = "/r/.git\n"; // a stand-in's common Git folder, for the log and for each worktree
const checks = (args) => (asks(args, "--show-prefix") ? TOP : asks(args, "--git-common-dir") ? REPO : null); // a stand-in's answers to the two checks

// The environment of the one test that runs Git without gitFolder's `run`.
const ownEnv = { PATH: process.env.PATH, HOME: join(ROOT, "home"), GIT_CONFIG_GLOBAL: join(ROOT, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: ROOT };

test("git helpers: their settings turn off background maintenance and gc", () => {
  const { dir } = newRepo("quiet");
  const own = (key) => spawnSync("git", ["-C", dir, "config", "--get", key], { env: ownEnv, encoding: "utf8", timeout: 30000 }).stdout.trim();
  for (const [key, value] of [["maintenance.auto", "false"], ["gc.auto", "0"]]) expect([make(dir, ["config", "--get", key]), own(key)]).toEqual([value, value]);
});

test("git helpers: OLD_READ leaves out only safe.bareRepository", () => {
  expect(READ).toEqual([...OLD_READ, "-c", "safe.bareRepository=explicit"]);
});

test("findCommit: a commit by its ID, short or whole, and null for a word, a name, an option or two matches", async () => {
  const { dir, g, commit } = newRepo("find");
  const one = commit("one");
  const git = gitIn(dir);
  for (const text of [one, one.slice(0, 7), one.slice(0, 7).toUpperCase()]) expect(await findCommit(git, text)).toBe(one);
  const before = calls.length;
  for (const text of ["HEAD", "main", "--all", "abc", "", `${one}\n`, "a".repeat(65), `${one}^`, "--exec", "^abcd"]) expect(await findCommit(git, text)).toBeNull();
  expect(calls.length).toBe(before); // Git isn't asked
  expect(await findCommit(git, "deadbeef")).toBeNull();
  expect(calls.at(-1)).toEqual(["--no-replace-objects", "rev-parse","--verify", "--quiet", "--end-of-options", "deadbeef^{commit}"]);
  g("branch", "cafe"); g("tag", "deadbeef");
  expect([await findCommit(git, "cafe"), await findCommit(git, "deadbeef")]).toEqual([null, null]); // names, not IDs
  expect(await findCommit(git, g("rev-parse", "HEAD^{tree}"))).toBeNull();
  const { dir: many } = newRepo("find-many");
  manyCommits(many, 1500);
  const short = make(many, ["rev-list", "main"]).split("\n").map((oid) => oid.slice(0, 4));
  const twice = short.find((text, i) => short.indexOf(text) !== i);
  expect(twice).toMatch(/^[0-9a-f]{4}$/);
  expect(await findCommit(gitIn(many), twice)).toBeNull();
  await expect(findCommit(async () => { throw new Error("away"); }, "abcd")).rejects.toThrow("away");
});

test("readBranches: the same numbers with and without ahead-behind, and other remotes' HEADs and non-commits left out", async () => {
  const { dir, g, commit } = newRepo("branches");
  const root = commit("root");
  g("switch", "-q", "-c", "feat/-x"); const x = commit("x"); commit("x2");
  g("switch", "-q", "main"); const main = commit("main 2");
  g("update-ref", "refs/remotes/me/fork/x", x); g("symbolic-ref", "refs/remotes/me/fork/HEAD", "refs/remotes/me/fork/x");
  g("tag", "light", root); g("tag", "-a", "-m", "t", "v1", root); g("tag", "-a", "-m", "t", "v1-again", "v1");
  g("tag", "blob", make(dir, ["hash-object", "-w", "--stdin"], { input: "x" }));
  const base = await defaultBase(gitIn(dir));
  const fast = await readBranches(gitIn(dir), base);
  expect(fast.map(({ ref, name, kind, ahead, behind }) => [ref, name, kind, ahead, behind])).toEqual([
    ["refs/heads/feat/-x", "feat/-x", "branch", 2, 1], ["refs/heads/main", "main", "branch", 0, 0],
    ["refs/remotes/me/fork/x", "me/fork/x", "remote", 1, 1],
    ["refs/tags/light", "light", "tag", null, null], ["refs/tags/v1", "v1", "tag", null, null], ["refs/tags/v1-again", "v1-again", "tag", null, null],
  ]);
  expect(fast.map(({ oid }) => oid)).toEqual([g("rev-parse", "feat/-x"), main, x, root, root, root]);
  const old = (args, answer) => (args.some((arg) => arg.includes("ahead-behind")) ? { code: 128, stdout: "", stderr: "fatal: unknown field name" } : answer());
  expect(await readBranches(gitIn(dir, old), base)).toEqual(fast);

  const unknown = (rows) => rows.every(({ ahead, behind }) => ahead === null && behind === null);
  for (const wrong of [null, { oid: "main" }, { oid: `${main})%(refname` }]) expect(unknown(await readBranches(gitIn(dir), wrong))).toBe(true);
  const late = (args, answer) => { if (args.some((arg) => arg.includes("ahead-behind"))) throw null; return answer(); };
  expect(unknown(await readBranches(gitIn(dir, late), base))).toBe(true);
  const moved = (args, answer) => { if (args.some((arg) => arg.includes("ahead-behind"))) g("update-ref", "refs/heads/feat/-x", root); return answer(); };
  expect((await readBranches(gitIn(dir, moved), base))[0]).toMatchObject({ ahead: null, behind: null }); // another commit's numbers
  const listing = (change) => (args, answer) => (asks(args, "refs/tags") ? change(answer()) : answer());
  for (const change of [(r) => ({ ...r, code: 1 }), (r) => ({ ...r, stdout: r.stdout.slice(0, -1) }), (r) => ({ ...r, stdout: "x\n".repeat(LIMIT / 4) })]) {
    await expect(readBranches(gitIn(dir, listing(change)), base)).rejects.toThrow();
  }
});

test("odd spaces in names: they can't hide a range, and the branches still have numbers and can be filtered by", async () => {
  const { dir, g, commit } = newRepo("spaces");
  const one = commit("one"); const two = commit("two");
  for (const name of ["a\u2028", "b\u00a0c", "d\u3000e\ufeff"]) g("update-ref", `refs/heads/${name}`, one);
  const branches = await readBranches(gitIn(dir), { oid: two });
  expect(branches.map(({ name, ahead, behind }) => [name, ahead, behind]).sort()).toEqual([["a\u2028", 0, 1], ["b\u00a0c", 0, 1], ["d\u3000e\ufeff", 0, 1], ["main", 0, 0]]);
  const filter = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
  for (const { ref, oid } of branches) {
    expect((await readLog(gitIn(dir), { ...filter, refs: [ref] }, 10, still)).rows[0].oid).toBe(oid);
  }
  const range = "refs/heads/a\u2028..refs/heads/main";
  expect(g("log", "--format=%s", "--end-of-options", range, "--")).toBe("two"); // Git reads it as a range
  for (const ref of [range, "refs/heads/a\u2029@{1}", "refs/heads/a\u2028//b", "refs/heads/a\u2028...refs/heads/main"]) {
    expect(() => logArgs({ ...filter, refs: [ref] }, 10)).toThrow("isn't a branch or tag");
  }
});

test("readBranches: without ahead-behind, it asks about 50 branches at most, four at a time, and the rest are unknown", async () => {
  const { dir, g, commit } = newRepo("fifty");
  const root = commit("root");
  make(dir, ["update-ref", "--stdin"], { input: Array.from({ length: 60 }, (_, i) => `create refs/heads/b${String(i).padStart(2, "0")} ${root}\n`).join("") });
  let asked = 0, now = 0, most = 0;
  const git = gitIn(dir, async (args, answer) => {
    if (args.some((arg) => arg.includes("ahead-behind"))) return { code: 128, stdout: "", stderr: "" };
    if (!asks(args, "rev-list")) return answer();
    most = Math.max(most, ++now);
    await Bun.sleep(1);
    now--;
    if (++asked === 2) throw null; // only that branch is unknown
    return answer();
  });
  const rows = await readBranches(git, { oid: g("rev-parse", "main") });
  expect([rows.length, rows.filter(({ ahead }) => ahead === 0).length, asked, most]).toEqual([61, 49, 50, 4]);
  expect(rows.slice(50).every(({ ahead, behind }) => ahead === null && behind === null)).toBe(true);
});

// Every file in a folder, with what would show that it was written again.
const filesIn = (dir) => readdirSync(dir, { recursive: true }).sort().map((name) => {
  const { ino, size, mtimeNs } = statSync(join(dir, name), { bigint: true });
  return [name, ino, size, mtimeNs].join(" ");
});

test("fingerprint: changes with a commit, a branch, a tag, a switch, or a new file in another worktree, and writes nothing", async () => {
  const { dir, g, commit } = newRepo("finger");
  writeFileSync(join(dir, "file"), "same\n"); g("add", "file"); commit("one");
  const other = join(ROOT, "finger-other");
  g("worktree", "add", "-q", "-b", "other", other);
  const worktrees = [{ path: dir }, { path: other }, { path: join(ROOT, "bare"), bare: true }, { path: join(ROOT, "gone"), prunable: true }];
  const git = gitIn(dir);
  let last = await fingerprint(git, worktrees);
  const changes = [
    () => commit("two"), () => g("branch", "new"), () => g("tag", "v1"), () => make(other, ["switch", "-q", "-c", "elsewhere"]),
    () => writeFileSync(join(other, "fresh"), "x"), () => writeFileSync(join(dir, "file"), "changed\n"), () => make(other, ["switch", "-q", "--detach"]),
    () => { g("update-ref", "refs/remotes/origin/a", "HEAD"); g("update-ref", "refs/remotes/origin/b", "HEAD"); },
    () => g("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/a"),
    () => g("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/b"), // the default branch, at the same commit
  ];
  for (const change of changes) {
    change();
    const next = await fingerprint(git, worktrees);
    expect(next).not.toBe(last);
    last = next;
  }
  writeFileSync(join(dir, "file"), "same\n");
  last = await fingerprint(git, worktrees);
  utimesSync(join(dir, "file"), 1700000000, 1700000000); // an ordinary `git status` would write the index again
  const before = filesIn(join(dir, ".git"));
  expect(await fingerprint(git, worktrees)).toBe(last);
  expect(await fingerprint(git, worktrees)).toBe(last);
  expect(filesIn(join(dir, ".git"))).toEqual(before);
  run(dir, ["status"]);
  expect(filesIn(join(dir, ".git"))).not.toEqual(before); // so this would have noticed
});

test("fingerprint: changes when a shallow clone gets the rest of its history, and is an error if that can't be read", async () => {
  const origin = newRepo("whole");
  for (const name of ["one", "two", "three"]) origin.commit(name);
  const dir = join(ROOT, "part");
  origin.g("clone", "-q", "--depth=1", `file://${origin.dir}`, dir);
  const [part, refs] = [await fingerprint(gitIn(dir), [{ path: dir }]), make(dir, ["for-each-ref"])];
  make(dir, ["fetch", "-q", "--unshallow", "origin"]);
  expect([make(dir, ["rev-list", "--count", "HEAD"]), make(dir, ["for-each-ref"])]).toEqual(["3", refs]); // only the history changed
  expect(await fingerprint(gitIn(dir), [{ path: dir }])).not.toBe(part);
  for (const change of [(r) => ({ ...r, code: 128 }), (r) => ({ ...r, stdout: "true" }), () => { throw new Error("late"); }]) {
    const git = gitIn(dir, (args, answer) => (asks(args, "--is-shallow-repository") ? change(answer()) : answer()));
    await expect(fingerprint(git, [{ path: dir }])).rejects.toThrow();
  }
});

test("fingerprint: a worktree Git can't fully read has an unknown count, never 0, and every kind of working one is counted", async () => {
  const { dir, g, commit } = newRepo("kinds");
  const source = newRepo("kinds-source"); source.commit("inside");
  writeFileSync(join(dir, ".gitignore"), "trees/\n"); g("add", "."); commit("one");
  g("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${source.dir}`, "inside");
  const head = commit("two");
  const add = (name, ...options) => {
    const path = join(dir, "trees", name);
    g("worktree", "add", "-q", ...options, "-b", name, path);
    writeFileSync(join(path, "new"), "x");
    return path;
  };
  const state = async (path, log = dir) => JSON.parse(await fingerprint(gitIn(log), [{ path }]))[1].slice(1);
  expect(readFileSync(join(add("absolute"), ".git"), "utf8").startsWith("gitdir: /")).toBe(true);
  writeFileSync(join(add("relative"), ".git"), "gitdir: ../../.git/worktrees/relative\n"); // as newer Git can write it
  add("locked", "--lock");
  for (const name of ["absolute", "relative", "locked"]) expect(await state(join(dir, "trees", name))).toEqual([head, name, 1]);
  writeFileSync(join(dir, "new"), "x"); writeFileSync(join(dir, "inside/new"), "x");
  expect(await state(dir)).toEqual([head, "main", 2]); // its own new file, and the submodule's
  expect(await state(join(dir, "inside"), join(dir, "inside"))).toEqual([source.g("rev-parse", "HEAD"), "main", 1]);
  expect(await state(join(dir, "inside"))).toEqual([null, null, null]); // from the repo that holds it, a submodule is another repo

  const closed = add("closed"); // Git only gives a warning, and leaves out the new file inside
  rmSync(join(closed, "new")); mkdirSync(join(closed, "no-access")); writeFileSync(join(closed, "no-access/new"), "x");
  chmodSync(join(closed, "no-access"), 0);
  const unread = await state(closed).finally(() => chmodSync(join(closed, "no-access"), 0o700));
  expect(unread).toEqual([head, "closed", null]);
  expect(await state(closed)).toEqual([head, "closed", 1]);
  const harm = {
    blank: (path) => writeFileSync(join(path, ".git"), ""),
    nowhere: (path) => writeFileSync(join(path, ".git"), "gitdir: /nowhere/at/all\n"),
    index: () => writeFileSync(join(dir, ".git/worktrees/index/index"), "garbage"),
    deleted: (path) => rmSync(path, { recursive: true }),
  };
  for (const [name, change] of Object.entries(harm)) {
    const path = add(name);
    change(path);
    expect([name, ...await state(path)]).toEqual([name, null, null, null]);
  }
});

// What fingerprint did at 9ef172b: `status` alone, with the worktree's place and repo never checked first.
const statusOnly = (dir) => gitIn(dir, (args, answer) => (checks(args) ? { code: 0, stdout: checks(args), stderr: "" } : answer()));
const stateOf = async (git, path) => JSON.parse(await fingerprint(git, [{ path }]))[1];

test("fingerprint: every kind of working worktree is read as before; a broken one inside another repo is unknown, never that repo's", async () => {
  const { dir, g, commit } = newRepo("top");
  const source = newRepo("top-source"); source.commit("inside");
  writeFileSync(join(dir, ".gitignore"), "trees/\n"); g("add", "."); commit("one");
  g("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${source.dir}`, "inside");
  commit("two");
  let n = 0;
  const add = (folder, ...options) => { // a worktree of `top`, with a commit and a new file of its own
    const path = join(dir, "trees", folder);
    g("worktree", "add", "-q", ...options, ...(options.includes("--detach") ? [] : ["-b", `w${n++}`]), path);
    make(path, ["commit", "-q", "--allow-empty", "-m", "w"]);
    writeFileSync(join(path, "new"), "x");
    return path;
  };
  const read = async (path, log = dir) => [await stateOf(gitIn(log), path), await stateOf(statusOnly(log), path)]; // now, before

  const bare = join(ROOT, "top-bare.git"), sep = join(ROOT, "top-sep"), empty = newRepo("top-empty").dir, linked = join(dir, "trees", "link");
  make(dir, ["clone", "-q", "--bare", dir, bare]);
  make(bare, ["worktree", "add", "-q", "-b", "bw", join(ROOT, "top-bare-wt")]);
  writeFileSync(join(ROOT, "top-bare-wt", "new"), "x");
  mkdirSync(sep); make(sep, ["init", "-q", "-b", "main", `--separate-git-dir=${join(ROOT, "top-sep.git")}`]);
  make(sep, ["commit", "-q", "--allow-empty", "-m", "s"]);
  symlinkSync(add("target"), linked);
  writeFileSync(join(add("relative"), ".git"), "gitdir: ../../.git/worktrees/relative\n"); // as newer Git can write it
  writeFileSync(join(dir, "new"), "x"); writeFileSync(join(empty, "new"), "x");
  const working = {
    main: dir, absolute: add("absolute"), relative: join(dir, "trees", "relative"), locked: add("locked", "--lock"),
    detached: add("detached", "--detach"), "a b": add("a b"), newline: add("a\nb"), "-dash": add("-dash"), link: linked,
  };
  const others = { submodule: join(dir, "inside"), bare: join(ROOT, "top-bare-wt"), separate: sep, none: empty }; // each in a repo of its own
  expect(readFileSync(join(working.absolute, ".git"), "utf8").startsWith("gitdir: /")).toBe(true);
  for (const [name, path, log] of [...Object.entries(working), ...Object.entries(others).map(([name, path]) => [name, path, path])]) {
    const [now, before] = await read(path, log);
    expect([name, now]).toEqual([name, before]); // exactly as at 9ef172b
    expect([name, typeof now[3]]).toEqual([name, "number"]);
  }
  for (const [name, path] of Object.entries(others)) expect([name, (await read(path))[0]]).toEqual([name, [path, null, null, null]]); // not `top`'s

  const broken = {
    removed: (path) => rmSync(join(path, ".git")),
    "locked and removed": (path) => rmSync(join(path, ".git")),
    "empty folder": (path) => { rmSync(join(path, ".git")); mkdirSync(join(path, ".git")); },
    "empty file": (path) => writeFileSync(join(path, ".git"), ""),
    "gone Git folder": (path) => writeFileSync(join(path, ".git"), "gitdir: /nowhere/at/all\n"),
    "folder removed": (path) => rmSync(path, { recursive: true }),
    "a file": (path) => { rmSync(path, { recursive: true }); writeFileSync(path, "x"); },
    "mode 000": (path) => chmodSync(path, 0),
  };
  const wrong = [];
  for (const [name, change] of Object.entries(broken)) {
    const path = add(name.replace(/ /g, "-"), ...(name.startsWith("locked") ? ["--lock"] : []));
    change(path);
    const [now, before] = await read(path).finally(() => { try { chmodSync(path, 0o700); } catch { /* removed */ } });
    expect([name, now]).toEqual([name, [path, null, null, null]]);
    if (before[1] !== null) wrong.push(name); // what 9ef172b gave: the outer repo's HEAD, branch and count
  }
  expect(wrong).toEqual(["removed", "locked and removed", "empty folder"]);

  // A real repo of its own where the worktree was is not this worktree, nor this repo's.
  const nested = add("nested");
  rmSync(nested, { recursive: true }); mkdirSync(nested);
  make(nested, ["init", "-q", "-b", "inner"]);
  make(nested, ["commit", "-q", "--allow-empty", "-m", "i"]);
  expect(await read(nested)).toEqual([[nested, null, null, null], [nested, make(nested, ["rev-parse", "HEAD"]), "inner", 0]]);
});

test("fingerprint: someone else's repo is unknown and runs nothing", async () => {
  const { dir, g, commit } = newRepo("other");
  writeFileSync(join(dir, "f.t"), "a\n"); writeFileSync(join(dir, ".gitattributes"), "*.t filter=x\n"); g("add", "."); commit("one");
  const marker = join(ROOT, "other-ran");
  g("config", "filter.x.clean", `touch ${marker}; cat`);
  writeFileSync(join(dir, "f.t"), "b\n");
  // The refs read is the owner's (someone else's repo makes it an error); only the worktree's own reads are someone else's.
  const as = (extra) => async (args) => {
    const r = spawnSync("git", [...READ, ...args], { env: { ...ownEnv, ...(args.includes("-C") ? extra : {}) }, encoding: "utf8", timeout: 30000, cwd: dir });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  expect((await stateOf(as({}), dir)).slice(1)).toEqual([g("rev-parse", "HEAD"), "main", 1]); // for its owner the filter does run
  expect(existsSync(marker)).toBe(true);
  rmSync(marker);
  expect(await stateOf(as({ GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" }), dir)).toEqual([dir, null, null, null]);
  expect(existsSync(marker)).toBe(false);
});

test("fingerprint: a broken worktree is unknown where Git finds a repo whose work tree is elsewhere, and that repo's own path is still read", async () => {
  const { dir, g, commit } = newRepo("away");
  const source = newRepo("away-source"); source.commit("inside");
  commit("one");
  g("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${source.dir}`, "inside");
  const inside = join(dir, "inside"), files = join(ROOT, "away-files");
  writeFileSync(join(inside, "new"), "x");
  const moved = newRepo("away-moved"); const movedHead = moved.commit("moved");
  mkdirSync(files); writeFileSync(join(files, "new"), "x"); moved.g("config", "core.worktree", files);
  const listed = (from) => parseWorktrees(make(from, ["worktree", "list", "--porcelain"]))[0].path;
  expect([listed(moved.dir), listed(inside)]).toEqual([moved.dir, join(dir, ".git/modules/inside")]); // not where their files are
  expect(await stateOf(gitIn(moved.dir), moved.dir)).toEqual([moved.dir, movedHead, "main", 1]);
  expect(await stateOf(gitIn(inside), listed(inside))).toEqual([listed(inside), source.g("rev-parse", "HEAD"), "main", 1]);

  const broken = [];
  for (const [owner, path] of [[dir, join(moved.dir, "wt-broken")], [inside, join(listed(inside), "wt-broken")]]) {
    make(owner, ["worktree", "add", "-q", "-b", "broken", path]);
    make(path, ["commit", "-q", "--allow-empty", "-m", "its own"]);
    rmSync(join(path, ".git"));
    const start = calls.length;
    const state = await stateOf(gitIn(owner), path);
    broken.push([state, calls.slice(start).some((args) => subcommand(args)[0] === "status")]);
  }
  expect(broken).toEqual([join(moved.dir, "wt-broken"), join(listed(inside), "wt-broken")].map((path) => [[path, null, null, null], false]));
});

test("fingerprint: no folder name makes a broken worktree look like the top of the repo around it", async () => {
  const own = newRepo("names"), outer = newRepo("names-outer");
  const heads = { [own.commit("the log's own")]: "own", [outer.commit("outer")]: "outer" };
  const inOuter = ["\ntrue\nx", "\ntrue\n", "\ntrue\ndeep/more/wt", "\nfalse\n.", "x\n\n", "\n", "true\n"].map((name) => join(outer.dir, name));
  const paths = [...inOuter, join(own.dir, "\ntrue\ninside-a")];
  const states = [];
  for (const path of paths) {
    own.g("worktree", "add", "-q", "--detach", path);
    make(path, ["commit", "-q", "--allow-empty", "-m", "its own"]);
    expect((await stateOf(gitIn(own.dir), path))[1]).toBe(make(path, ["rev-parse", "HEAD"])); // it works until it's broken
    rmSync(join(path, ".git"));
    const start = calls.length;
    const [, head, ...rest] = await stateOf(gitIn(own.dir), path);
    states.push([path, heads[head] ?? head, ...rest, calls.slice(start).some((args) => subcommand(args)[0] === "status")]);
  }
  expect(states).toEqual(paths.map((path) => [path, null, null, null, false]));
});

test("fingerprint: each worktree's place is checked first; any other answer, or anything on stderr, makes it unknown, without status", async () => {
  const status = { code: 0, stdout: `# branch.oid ${"a".repeat(40)}\0# branch.head main\0? new\0`, stderr: "" };
  const ok = { code: 0, stdout: TOP, stderr: "" };
  const asked = [];
  const read = (prefix) => stateOf(async (args) => {
    asked.push(subcommand(args)[0] + (asks(args, "--show-prefix") ? " place" : ""));
    if (asks(args, "--show-prefix")) return typeof prefix === "function" ? prefix() : prefix;
    return subcommand(args)[0] === "status" ? status : { code: 0, stdout: checks(args) ?? "false\n", stderr: "" };
  }, "/w");
  const good = [TOP, "true\n/a/.git/worktrees/w\n\n", "true\n/a\n\nb/.git\n\n", "false\n.\n\n", "false\n.git\n\n"];
  for (const stdout of good) {
    asked.length = 0;
    expect([stdout, await read({ ...ok, stdout })]).toEqual([stdout, ["/w", "a".repeat(40), "main", 1]]);
    expect(asked.filter((name) => name.endsWith("place") || name === "status")).toEqual(["rev-parse place", "status"]); // in this order
  }
  asked.length = 0;
  const wrong = [
    ...good.map((stdout) => stdout.slice(0, -1)), // no final newline
    "", "\n", "\n\n", "true", "true\n", "false", "false\n", "false\n\n", undefined, null,
    ...["trees/w/", "\n/", "x\n\n/", "\ntrue\nx/", "\nfalse\n./"].flatMap((prefix) => ["true\n.git", "true\n/a/.git", "false\n.", "false\n.git"].map((start) => `${start}\n${prefix}\n`)),
    "True\n.git\n\n", "\ntrue\n.git\n\n", "truex\n.git\n\n", "x\ntrue\n.git\n\n", "--is-inside-work-tree\n.git\n\n", "\nfalse\n.\n\n", "x\nfalse\n.git\n\n", // the first line
    "false\n.\n\n\n", "false\n.git\n\n\n", "false\n.git/\n\n", "false\n.git/x\n\n", "false\n..\n\n", "false\n/full/path\n\n", "false\n/a/.git/modules/s\n\n",
    "\ntrue\n.git\n", "\ntrue\n/a/.git/worktrees/w\n", "\nfalse\n.\n", "\nfalse\n.git\n", // the prefix first, as it used to be
  ];
  const unsure = good.flatMap((stdout) => [{ stderr: "warning: x\n" }, { code: 128 }, { code: 1 }, { code: -1 }, { stderr: undefined }].map((change) => ({ stdout, ...change })));
  for (const change of [...wrong.map((stdout) => ({ stdout })), ...unsure]) {
    expect([change, await read({ ...ok, ...change })]).toEqual([change, ["/w", null, null, null]]); // not HEAD, not the branch
  }
  expect(await read(() => { throw new Error("closed"); })).toEqual(["/w", null, null, null]);
  expect(asked).not.toContain("status"); // it never ran
  // Accepted: between the two commands .git can go, and status then answers for the repo around it. Here that's `status` above.
  expect(await read(ok)).toEqual(["/w", "a".repeat(40), "main", 1]);
});

test("fingerprint: four worktrees at a time, one that can't be read is unknown, a cut status keeps its HEAD, and no refs is an error", async () => {
  const worktrees = Array.from({ length: 9 }, (_, i) => ({ path: `/w${i}` }));
  let now = 0, most = 0;
  const git = (status, refs = { code: 0, stdout: "a refs/heads/a \n", stderr: "" }) => async (args) => {
    if (subcommand(args)[0] === "for-each-ref") return refs;
    if (subcommand(args)[0] === "rev-parse") return { code: 0, stdout: checks(args) ?? "false\n", stderr: "" };
    most = Math.max(most, ++now);
    await Bun.sleep(1);
    now--;
    return status(args[args.indexOf("-C") + 1]);
  };
  const ok = (head, extra = "") => ({ code: 0, stdout: `# branch.oid ${head}\0# branch.head main\0${extra}`, stderr: "" });
  const first = await fingerprint(git((path) => { if (path === "/w3") throw null; return path === "/w4" ? { code: 128, stdout: "", stderr: "" } : ok("a"); }), worktrees);
  expect(most).toBe(4);
  expect(JSON.parse(first).slice(1).map((state) => state.slice(1))).toEqual(worktrees.map((_, i) => (i === 3 || i === 4 ? [null, null, null] : ["a", "main", 0])));
  for (const change of [{ stderr: "warning: x\n" }, { stderr: undefined }, { code: 1 }, { code: -1 }]) {
    const unsure = await fingerprint(git(() => ({ ...ok("a", "? new\0"), ...change })), [{ path: "/w" }]);
    expect(JSON.parse(unsure)[1]).toEqual(["/w", "a", "main", null]); // what it said about HEAD stays
  }
  const long = (head, files) => git(() => ok(head, `? ${"x".repeat(100)}\0`.repeat(files)));
  const cut = await fingerprint(long("a", 30000), [{ path: "/w" }]);
  expect(JSON.parse(cut)[1]).toEqual(["/w", "a", "main", null]); // not a count of the files that fitted
  expect(await fingerprint(long("b", 30000), [{ path: "/w" }])).not.toBe(cut);
  for (const refs of [{ code: 128, stdout: "", stderr: "" }, { code: 0, stdout: "x\n".repeat(LIMIT / 4), stderr: "" }, { code: 0, stdout: "x", stderr: "" }]) {
    await expect(fingerprint(git(() => ok("a"), refs), worktrees)).rejects.toThrow();
  }
});

test("fingerprint: a status with no text makes only its own worktree unknown, and one that can't be parsed is still an error", async () => {
  const worktrees = ["/a", "/odd", "/b"].map((path) => ({ path }));
  const ok = (stdout) => ({ code: 0, stdout, stderr: "" });
  const read = async (odd) => JSON.parse(await fingerprint(async (args) => {
    if (subcommand(args)[0] === "for-each-ref") return ok("a refs/heads/a \n");
    if (subcommand(args)[0] === "rev-parse") return ok(checks(args) ?? "false\n");
    const path = args[args.indexOf("-C") + 1];
    return path === "/odd" ? odd : ok(`# branch.oid ${path}\0# branch.head main\0? new\0`);
  }, worktrees));
  const expected = [[["a refs/heads/a "], ["false"]], ["/a", "/a", "main", 1], ["/odd", null, null, null], ["/b", "/b", "main", 1]];
  const texts = [undefined, null, 0, 5, true, {}, [], ["# branch.oid x\0"], new Uint8Array([35])];
  for (const odd of [...texts.map(ok), ...texts.map((stdout) => ({ ...ok(stdout), code: 128 })), { code: 1, stderr: "x" }, {}, undefined, null, 5, ""]) {
    expect([odd, await read(odd)]).toEqual([odd, expected]);
  }
  for (const text of ["", "\0", "? new\0", "# branch.head main\0"]) expect((await read(ok(text)))[2]).toEqual(["/odd", null, null, null]); // no branch.oid row: not a status
  await expect(read(ok("# branch.oid x\0# branch.ab nonsense\0"))).rejects.toThrow(TypeError); // a bug in the parsing is never hidden as unknown
});

test("fingerprint: each status is parsed in its own turn, and only the first 10,000 characters of one that was cut off", async () => {
  const start = `# branch.oid ${"a".repeat(40)}\0# branch.head main\0`;
  const texts = { cut: start + "? aaaa\0".repeat(1190000), whole: `${start}? b\0`, failed: start + "? c\0".repeat(1000000), tiny: start };
  expect(texts.cut.length).toBeGreaterThan(LIMIT - 100000);
  const git = async (args) => {
    if (subcommand(args)[0] !== "status") return { code: 0, stdout: checks(args) ?? "x\n", stderr: "" };
    const name = args[args.indexOf("-C") + 1];
    return { code: name === "failed" ? 1 : 0, stdout: texts[name], stderr: "" };
  };
  // Every pause waiting at the same time ends in the same turn, as they might in Herdr.
  const parsed = [];
  let turn = 0, pauses = 0, waiting = [];
  const pause = () => { pauses++; return new Promise((done) => waiting.push(done)); };
  const worktrees = Object.keys(texts).map((path) => ({ path }));
  let result = null;
  const seen = (name, text, arg) => { if (arg === "\0" && text.startsWith(start)) parsed.push([turn, text.length]); }; // not what another test left running
  const reading = watchText(seen, () => fingerprintWith(git, worktrees, pause));
  reading.then((text) => { result = text; });
  for (let i = 0; i < 200 && result === null; i++) {
    await Bun.sleep(1);
    turn++;
    const ending = waiting;
    waiting = [];
    ending.forEach((done) => done());
  }
  expect(JSON.parse(await reading).slice(1).map((state) => state.slice(2))).toEqual([["main", null], ["main", 1], ["main", null], ["main", 0]]);
  expect([pauses, parsed.length, new Set(parsed.map(([when]) => when)).size, parsed.every(([when]) => when > 0)]).toEqual([4, 4, 4, true]);
  expect(Math.max(...parsed.map(([, length]) => length))).toBeLessThanOrEqual(10000);
  // Only whole rows are parsed, so half a name is never taken for the branch.
  const long = `# branch.oid ${"a".repeat(40)}\0# branch.head ${"b".repeat(12000)}\0${"? x\0".repeat(1000000)}`;
  const half = await fingerprint(async (args) => ({ code: 0, stdout: subcommand(args)[0] === "status" ? long : checks(args) ?? "x\n", stderr: "" }), [{ path: "/w" }]);
  expect(JSON.parse(half)[1]).toEqual(["/w", "a".repeat(40), null, null]);
  await expect(fingerprint(git, worktrees, async () => { throw new Error("closed"); })).rejects.toThrow("closed");
});

test("read-only: the check of a worktree's place is allowed only whole, and its options nowhere else", () => {
  const place = ["--is-inside-work-tree", "--git-dir", "--show-prefix"];
  const [inside, gitDir, prefix] = place;
  const all = ["--no-replace-objects", "-C", "/w", "rev-parse", ...place];
  expect(allowed(all)).toBe(true);
  for (const order of [[inside, prefix, gitDir], [gitDir, inside, prefix], [gitDir, prefix, inside], [prefix, inside, gitDir], [prefix, gitDir, inside]]) {
    expect(allowed([...all.slice(0, -3), ...order])).toBe(false); // the prefix must be last, and Git's own word first
  }
  for (const option of place) {
    expect(allowed(all.filter((arg) => arg !== option))).toBe(false);
    expect(allowed(["-C", "/w", "rev-parse", option])).toBe(false);
    for (const other of ["rev-parse", "status", "log", "rev-list"]) expect(allowed([other, option])).toBe(false);
  }
  for (const more of ["--verify", "--quiet", "--is-shallow-repository", "--git-dir", "--show-toplevel", "HEAD", "--"]) expect(allowed([...all, more])).toBe(false);
  for (const before of [["--git-dir=/x"], ["--work-tree=/x"], ["-c", "a.b=c"]]) expect(allowed([...before, ...all])).toBe(false);
  expect(allowed(["-C", "/w", "rev-parse", "--verify", "HEAD"])).toBe(false); // only that command is for another folder
});

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
  expect([...new Set(calls.map((args) => subcommand(args)[0]))].sort()).toEqual(["for-each-ref", "log", "remote", "rev-list", "rev-parse", "status", "symbolic-ref"]);
});
