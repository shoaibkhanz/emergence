// What Changes reads, with real Git in throwaway repos (changes-setup.js says how, and how the rest works).
import { describe, test, expect, beforeEach, afterEach, afterAll } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { w, view, cx, kindOf, settle, draw, open, c, d, picked, click, pick, says, rowsOf, realGit, everything, begin, end } from "./changes-setup.js";
import { words } from "../sidebar-setup.js";
import { readHover } from "../spaces-plus/git-hover.js";
import { SAFE_DIFF, diffOf } from "./changes-lib.js";
import { READ } from "./git-read.js";

const real = realGit(), { home, run, git, put, config, repo, commit } = real;
const option = READ.indexOf("safe.bareRepository=explicit"), READ_BEFORE = READ.filter((_, i) => i !== option && i !== option - 1);
// Each program a test's config names only adds its own name to this file. Git runs it in a shell.
const RAN = join(home, "ran"), program = (name) => `echo ${name} >> '${RAN}'; cat`;
const ran = () => (existsSync(RAN) ? [...new Set(readFileSync(RAN, "utf8").trim().split("\n"))].sort() : []);
beforeEach(begin);
afterEach(() => { end(); rmSync(RAN, { force: true }); });
afterAll(real.remove);

async function openReal(dir) {
  const before = everything(dir);
  await open({ cwd: dir, exec: async (args, { cwd }) => run(cwd, args) });
  expect(everything(dir)).toEqual(before); // a plain status would rewrite the index
  expect(c().cur.id).toEqual({ repo: dir, machine: null });
}
// Picks a file, and checks that reading it, and the list, wrote nothing at all. → what it draws, or says instead.
async function reads(dir, path) {
  const before = everything(dir);
  await pick(path);
  view.refreshChanges(cx);
  await settle();
  const after = everything(dir);
  expect([path, after]).toEqual([path, before]);
  expect(after.filter(([name]) => name.endsWith(".lock"))).toEqual([]);
  const f = picked();
  expect(f.file).toBe(path);
  expect(c().cur.error ?? f.error ?? null).toBeNull();
  return f.say ?? (f.binary ? words(draw()).find((x) => x.startsWith("Binary")) : f.rows.filter((r) => r.kind !== "hunk").map((r) => ({ add: "+", del: "-", context: " " })[r.kind] + r.text).join("|"));
}
async function readsAll(dir, paths) {
  const got = {};
  for (const path of paths) got[path] = await reads(dir, path);
  return got;
}

describe("a picked file's diff, read by real Git", () => {
  test("every kind of file, each showing exactly itself, and these reads write nothing", async () => {
    const dir = repo("kinds"), tracked = ["both", "x", ":(top)x", "a.js", "*.js", "-n", "gone", "touched"];
    put(dir, { ...Object.fromEntries(tracked.map((f) => [f, `${f} 1\n`])), logo: Buffer.from([0, 1]), "t.x": "one\n", ".gitattributes": "*.x diff=up\n" });
    git(dir, "--literal-pathspecs", "add", "--", ...tracked, "logo", "t.x", ".gitattributes");
    git(dir, "commit", "-qm", "first");
    git(dir, "config", "diff.up.textconv", "cat"); // a diff would cache what this makes, in refs/notes/textconv
    git(dir, "config", "diff.up.cachetextconv", "true");
    put(dir, { both: "both 1\nstaged\n" });
    git(dir, "add", "both");
    put(dir, { both: "both 1\nstaged\nthen not\n", ...Object.fromEntries(["x", ":(top)x", "a.js", "*.js", "-n"].map((f) => [f, `${f} 2\n`])), logo: Buffer.from([0, 2]), "t.x": "two\n" });
    rmSync(join(dir, "gone"));
    utimesSync(join(dir, "touched"), new Date(1e12), new Date(1e12)); // a plain status would write this in the index
    put(dir, { "-": "dash\n", "café.txt": "coffee\n", "line\nbreak": "two lines\n", empty: "", "new.bin": Buffer.from([0, 3]), null: "a file\n", huge: "x".repeat(400001) });
    mkdirSync(join(dir, "inner"));
    git(join(dir, "inner"), "init", "-q");
    put(join(dir, "inner"), { f: "inner\n" });
    const outside = join(home, "outside"), plain = join(home, "plain");
    mkdirSync(outside);
    mkdirSync(plain);
    put(outside, { null: "SECRET\n" });
    symlinkSync(outside, join(dir, "link"));
    symlinkSync(plain, join(dir, "link-2"));
    await openReal(dir);
    const wants = { both: " both 1|+staged|+then not", x: "-x 1|+x 2", ":(top)x": "-:(top)x 1|+:(top)x 2", "a.js": "-a.js 1|+a.js 2", "*.js": "-*.js 1|+*.js 2", "-n": "-n 1|+-n 2".replace("-n 1", "--n 1"),
      gone: "-gone 1", "t.x": "-one|+two", "-": "+dash", "café.txt": "+coffee", "line\nbreak": "+two lines", null: "+a file",
      empty: "Empty file", "inner/": "A separate Git repo", huge: "Too large to preview", logo: "Binary file not shown.", "new.bin": "Binary file not shown.",
      link: "A folder, or a link to one", "link-2": "A folder, or a link to one" };
    expect(await readsAll(dir, Object.keys(wants))).toEqual(wants);
    expect(d().files.map((f) => f.file).sort()).toEqual(Object.keys(wants).sort()); // "touched" isn't listed: nothing changed in it
    expect(words(draw())).not.toContain("SECRET");
  });

  test("a conflict shows its diff with HEAD, and says so in words", async () => {
    const dir = repo("conflict");
    put(dir, { f: "base\n", kept: "base\n" });
    commit(dir);
    git(dir, "switch", "-qc", "side");
    git(dir, "rm", "-q", "kept");
    put(dir, { f: "side\n" });
    commit(dir);
    git(dir, "switch", "-q", "main");
    put(dir, { f: "main\n", kept: "main\n" });
    commit(dir);
    expect(run(dir, ["merge", "side"]).code).toBe(1);
    await openReal(dir);
    expect(rowsOf()).toEqual([["U", "Conflict", "f"], ["U", "Conflict", "kept"]]);
    expect(await reads(dir, "f")).toBe("+<<<<<<< HEAD| main|+=======|+side|+>>>>>>> side");
    expect(await reads(dir, "kept")).toBe("Same as the last commit"); // deleted on the other side
  });

  test("a repo with no commits, and files staged and then undone", async () => {
    const dir = repo("unborn");
    put(dir, { staged: "1\n", gone: "1\n", fresh: "new\n" });
    git(dir, "add", "staged", "gone");
    put(dir, { staged: "2\n" });
    rmSync(join(dir, "gone"));
    await openReal(dir);
    expect(says()).toContain("No commits yet");
    const before = w.runs.length;
    expect(await reads(dir, "gone")).toBe("Deleted before its first commit");
    expect(w.runs.slice(before).filter((r) => kindOf(r.args) === "diff")).toEqual([]);
    expect([await reads(dir, "staged"), await reads(dir, "fresh")]).toEqual(["+2", "+new"]);
    rmSync(join(dir, "fresh"));
    put(dir, { gone: "1\n" });
    commit(dir);
    put(dir, { staged: "3\n", added: "1\n" });
    git(dir, "add", "-A");
    put(dir, { staged: "2\n" });
    rmSync(join(dir, "added"));
    view.refreshChanges(cx);
    await settle();
    expect([await reads(dir, "staged"), await reads(dir, "added")]).toEqual(["Same as the last commit", "Deleted before its first commit"]);
  });

  test("a file that's gone by the time it's read is an error, not an empty file", async () => {
    const dir = repo("race");
    put(dir, { f: "1\n", g: "1\n" });
    await openReal(dir);
    rmSync(join(dir, "f"));
    await pick("f");
    expect(says()).toEqual(expect.arrayContaining(["error: Could not access './f'", "Try again"]));
    expect(says()).not.toContain("Empty file");
    await click("changes-retry");
    expect([picked().file, says().includes("error: Could not access './f'")]).toEqual(["g", false]); // the list moved on
  });
});

describe("a changed submodule", () => {
  const inSub = { "diff.up.textconv": program("textconv"), "diff.up.cachetextconv": "true" };
  const cases = {
    "diff.submodule=diff, and a cached textconv in it": { top: { "diff.submodule": "diff" }, sub: inSub },
    "the same, with diff.external in it": { top: { "diff.submodule": "diff" }, sub: { ...inSub, "diff.external": program("external") } },
    "diff.submodule=diff and diff.external, in the person's own config": { top: {}, sub: {}, person: `[diff]\n\tsubmodule = diff\n\texternal = "${program("external")}"\n` },
    "diff.submodule=log": { top: { "diff.submodule": "log" }, sub: inSub },
  };
  test.each(Object.keys(cases))("%s: nothing runs, nothing's written, and it shows the two commits' IDs", async (name) => {
    const dir = repo(`sub ${name}`), sub = join(dir, "sub"), id = () => git(sub, "rev-parse", "HEAD").trim();
    git(dir, "init", "-q", sub);
    put(sub, { "t.x": "one\n", z: "one\n", ".gitattributes": "*.x diff=up\n" });
    commit(sub);
    put(dir, { ".gitmodules": "[submodule \"sub\"]\n\tpath = sub\n\turl = ./sub\n" });
    commit(dir);
    const from = id();
    put(sub, { "t.x": "two\n", z: "two\n" });
    commit(sub);
    for (const [at, settings] of [[dir, cases[name].top], [sub, cases[name].sub]]) for (const [key, value] of Object.entries(settings)) git(at, "config", key, value);
    config(cases[name].person);
    await openReal(dir);
    expect([await reads(dir, "sub"), ran()]).toEqual([`-Subproject commit ${from}|+Subproject commit ${id()}`, []]);
    config();
  }, 20000);
});

// The committed files try everything they can. The person has no Git config at all.
describe("a new clone of a repo someone else made", () => {
  const person = join(home, "person"), author = join(home, "author"), inner = join(home, "inner");
  mkdirSync(person);
  const asPerson = (cwd, ...args) => { const r = run(cwd, args, person); if (r.code) throw new Error(`git ${args.join(" ")}: ${r.stderr}`); return r.stdout; };
  const quoted = (name) => `"${program(name)}"`;
  const CONFIG = `[core]\n\tfsmonitor = ${quoted("fsmonitor")}\n\tsshCommand = ${quoted("ssh")}\n\tpager = ${quoted("pager")}\n\thooksPath = hooks\n\taskPass = ${quoted("askpass")}
[diff]\n\texternal = ${quoted("external")}\n\tsubmodule = diff\n[diff "up"]\n\ttextconv = ${quoted("textconv")}\n\tcachetextconv = true\n[diff "run"]\n\tcommand = ${quoted("command")}
[filter "x"]\n\tclean = ${quoted("clean")}\n\tsmudge = ${quoted("smudge")}\n\trequired = true\n[filter "p"]\n\tprocess = ${quoted("process")}\n[merge "m"]\n\tdriver = ${quoted("merge")}
[extensions]\n\tpartialClone = origin\n[remote "origin"]\n\turl = file://${home}/nowhere\n\tpromisor = true\n\tpartialclonefilter = blob:none\n\tuploadpack = ${quoted("uploadpack")}\n`;
  const ATTRIBUTES = "*.t filter=x merge=m\n*.p filter=p\n*.x diff=up\n*.run diff=run\n*.lfs filter=lfs diff=lfs merge=lfs -text\n*.s export-subst ident\n*.wide working-tree-encoding=UTF-16\n";
  const TYPES = { "f.t": "t\n", "f.p": "p\n", "f.x": "x\n", "f.run": "run\n", "f.lfs": "lfs\n", "f.s": "$Format:%H$ $Id$\n" };
  const NAMES = ["-n", "--output=x", ":(top)x", "*", "a b/c b/c", "line\nbreak", "\x07\"\\", "café", "$(echo name)", "`echo name`", ";echo name", "|cat"];

  // Commits a Git folder's own files, with its settings, in dir: objects (one missing), refs, hooks and maybe an index.
  function gitFolder(dir, { bare, worktree, index }) {
    const there = (...args) => git(dir, "--git-dir=.", "--work-tree=.", ...args);
    put(dir, { HEAD: "ref: refs/heads/main\n", config: "", "objects/keep": "", "refs/keep": "" });
    put(dir, { ...TYPES, missing: "its object is missing\n", swap: "a file\n", "lib/f.t": "t\n", "lib/f.x": "x\n" });
    there("add", ...Object.keys(TYPES), "missing", "swap", "lib");
    there("commit", "-qm", "1");
    const id = there("rev-parse", "HEAD:missing").trim();
    rmSync(join(dir, "objects", id.slice(0, 2), id.slice(2)));
    if (!index) rmSync(join(dir, "index"));
    put(dir, { config: `[core]\n\trepositoryformatversion = 1\n\tbare = ${bare}\n${worktree ? `\tworktree = ${worktree}\n` : ""}${CONFIG}`, ".gitattributes": ATTRIBUTES });
    for (const hook of ["post-index-change", "reference-transaction", "fsmonitor-watchman"]) { put(dir, { [`hooks/${hook}`]: `#!/bin/sh\n${program(hook)}\n` }); chmodSync(join(dir, "hooks", hook), 0o755); }
  }
  const FOLDERS = [[false, "."], [false, ".."], [true, "."], [true, null]].flatMap(([bare, worktree]) => [false, true].map((index) => ({ bare, worktree, index })));
  const change = (dir, files) => {
    put(dir, Object.fromEntries(files.map((name) => [name, "changed\n"])));
    rmSync(join(dir, "swap"));
    symlinkSync("f.t", join(dir, "swap"));
  };

  let made = false;
  function makeRepos() {
    if (made) return;
    made = true;
    for (const dir of [author, inner]) {
      mkdirSync(dir);
      git(dir, "init", "-q");
      put(dir, { ...TYPES, missing: "here\n", swap: "a file\n", "lib/f.t": "t\n", "lib/f.x": "x\n", ".gitconfig": CONFIG, ".lfsconfig": "[lfs]\n\turl = file:///nowhere\n" });
      gitFolder(join(dir, "trap"), { bare: false, worktree: ".", index: true });
      if (dir === author) FOLDERS.forEach((folder, i) => gitFolder(join(dir, `folder ${i}`), folder));
      put(dir, { "deep/er/f.txt": "deep\n", "deep/er/.gitattributes": "*.txt filter=x diff=run\n", "deep/.gitattributes": "* diff=up merge=m\n", ...Object.fromEntries(NAMES.map((name) => [name, "1\n"])),
        "f.wide": Buffer.from("﻿wide\n", "utf16le"), ".gitattributes": ATTRIBUTES });
      for (const [link, to] of [["link", "../outside"], ["link to lib", "lib"], ["loop", "."], ["deep/attributes", "../.gitattributes"], ["gone", "nowhere"]]) symlinkSync(to, join(dir, link));
    }
    git(inner, "add", "-A", "-f");
    git(inner, "commit", "-qm", "1");
    for (const [path, name] of [["sub", "a"], ["sub 2", "odd ]name"]]) git(author, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", "--name", name, `file://${inner}`, path);
    const modules = readFileSync(join(author, ".gitmodules"), "utf8").replace("path = sub\n", "path = sub\n\tignore = none\n").replace("path = sub 2\n", "path = sub 2\n\tignore = odd\n");
    put(author, { ".gitmodules": `${modules}[submodule "../../x"]\n\tpath = ../x\n\turl = ext::sh -c id\n\tignore = all\n[submodule "-n"]\n\tpath = -n\n\turl = --upload-pack=id\n\tignore = all\n[submodule "c"]\n\tpath = lib\n\turl = -u\n` });
    git(author, "add", "-A", "-f");
    git(author, "commit", "-qm", "1");
  }

  // A clone, with its changes, and every folder to open in it.
  function clone(name) {
    makeRepos();
    const dir = join(home, name), tops = [dir, join(dir, "sub"), join(dir, "sub 2")];
    asPerson(home, "-c", "protocol.file.allow=always", "clone", "-q", "--recurse-submodules", `file://${author}`, dir);
    const traps = [...tops.map((top) => join(top, "trap")), ...FOLDERS.map((_, i) => join(dir, `folder ${i}`))];
    const files = ["missing", "lib/f.t", "deep/er/f.txt", "f.wide", ...Object.keys(TYPES).flatMap((f) => [f, `new ${f}`]), ...NAMES, ...NAMES.map((f) => `${f} new`)];
    for (const at of tops) change(at, files);
    for (const at of traps) change(at, ["f.t", "f.x", "missing", "new f.t", "lib/f.t"]);
    for (const at of tops) asPerson(at, "add", "f.t", "f.x", "swap", "new f.t", "trap/f.t", "trap/swap", "trap/new f.t");
    const sub = join(dir, "sub 2");
    asPerson(sub, "-c", "user.name=p", "-c", "user.email=p@example.invalid", "commit", "-qm", "moved on");
    expect(ran()).toEqual([]); // none of that ran anything, so whatever does is Changes' doing
    return { dir, tops, inTraps: traps.flatMap((at) => [at, join(at, "lib")]) };
  }

  // Opens Changes in a folder, and by a link to it (openChanges), and picks every file listed. Then it runs both kinds of
  // diff on each file in that folder, in case it's ever listed. → [how many files were listed, its error, theirs], each time
  async function tryAll(folder, exec) {
    const got = [];
    const pickAll = async () => {
      const files = c().cur ? d().files.map((f) => f.file) : [], wrong = [];
      for (const file of files) { await pick(file); if (picked().error) wrong.push(`${file}: ${picked().error}`); }
      if (c().cur) await click("changes-worktree");
      got.push([files.length, c().cur?.error ?? c().home?.error ?? null, wrong]);
    };
    await open({ cwd: folder, exec });
    await pickAll();
    const { cur } = c();
    view.openChanges(null, { root: folder, machine: null }, cx);
    await settle();
    if (c().cur !== cur) await pickAll();
    for (const path of readdirSync(folder)) for (const untracked of [false, true]) await exec([...READ, ...diffOf({ path, letter: "M", untracked }, "abc").args], { cwd: folder });
    return got;
  }
  const asIs = async (args, { cwd }) => run(cwd, args, person);

  test("Changes runs nothing and writes nothing in it, from any folder", async () => {
    const { dir, tops, inTraps } = clone("clone"), snapshot = () => [...everything(dir), ...everything(person)];
    const before = snapshot(), refused = [0, expect.stringContaining("safe.bareRepository is 'explicit'"), []];
    for (const folder of [...tops, ...inTraps]) {
      const said = await tryAll(folder, asIs);
      expect([folder, ran(), snapshot()]).toEqual([folder, [], before]);
      expect([folder, said]).toEqual([folder, tops.includes(folder) ? [[expect.any(Number), null, []]] : [refused, refused]]);
      if (tops.includes(folder)) expect([folder, said[0][0] > 30, [...new Set(w.runs.map((r) => kindOf(r.args)))].sort()]).toEqual([folder, true, ["diff", "rev-parse", "status", "worktree"]]);
    }
  }, 120000);

  test("that test can fail: without safe.bareRepository, a committed Git folder's filter runs", async () => {
    const { dir } = clone("clone without READ's option");
    await tryAll(join(dir, "trap"), async (args, { cwd }) => run(cwd, [...READ_BEFORE, ...args.slice(READ.length)], person));
    expect(ran()).toContain("clean");
  }, 60000);

  test("that test can fail: with a driver's settings, a diff without SAFE_DIFF runs its program, and writes", async () => {
    const { dir } = clone("clone without SAFE_DIFF");
    for (const [key, value] of [["diff.up.textconv", program("textconv")], ["diff.up.cachetextconv", "true"], ["diff.run.command", program("command")]]) asPerson(dir, "config", key, value);
    const before = everything(dir);
    await tryAll(dir, asIs);
    expect([ran(), everything(dir)]).toEqual([[], before]);
    await tryAll(dir, async (args, { cwd }) => run(cwd, args.filter((arg) => !SAFE_DIFF.includes(arg)), person));
    expect(ran()).toEqual(["command", "textconv"]);
    const names = (list) => list.map(([name]) => name);
    expect(names(everything(dir)).filter((name) => !names(before).includes(name))).toContain(".git/refs/notes/textconv/up");
  }, 60000);

  test("an update = !command in .gitmodules: Git refuses to read it, and Changes says so", async () => {
    const maker = repo("update maker"), part = repo("update part"), dir = join(home, "update clone");
    put(part, { f: "1\n" });
    commit(part);
    git(maker, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${part}`, "sub");
    put(maker, { f: "1\n", ".gitmodules": `${readFileSync(join(maker, ".gitmodules"), "utf8")}\tupdate = !${program("update")}\n` });
    commit(maker);
    asPerson(home, "clone", "-q", `file://${maker}`, dir);
    put(dir, { f: "2\n" });
    for (const checkedOut of [false, true]) {
      if (checkedOut) asPerson(join(dir, "sub"), "clone", "-q", `file://${part}`, ".");
      const before = everything(dir);
      await tryAll(dir, asIs);
      expect([checkedOut, ran(), everything(dir)]).toEqual([checkedOut, [], before]);
      expect(says()).toEqual(expect.arrayContaining([expect.stringContaining("invalid value for 'submodule.sub.update'"), "Try again"]));
    }
  }, 30000);
});

describe("READ's safe.bareRepository=explicit, on every read that Changes and the sidebar's Git card make", () => {
  // Each place's branch conflicts with the one others merge into, with changes and new files in it.
  const origin = join(home, "origin"), top = join(home, "ordinary"), bare = join(home, "bare.git"), unborn = join(home, "no commits");
  const PLACES = { "an ordinary repo, with a changed submodule": top, "a submodule": join(top, "sub"), "a linked worktree": join(home, "linked"), "a linked worktree of a bare repo": join(home, "from bare") };
  let made = false;
  function makePlaces() {
    if (made) return;
    made = true;
    repo("origin");
    put(origin, { f: "1\n" });
    commit(origin);
    git(home, "clone", "-q", `file://${origin}`, top);
    git(top, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${origin}`, "sub");
    commit(top);
    git(home, "clone", "-q", "--bare", `file://${origin}`, bare);
    git(top, "worktree", "add", "-q", "-b", "side", PLACES["a linked worktree"]);
    git(bare, "worktree", "add", "-q", "-b", "side", PLACES["a linked worktree of a bare repo"]);
    put(origin, { f: "theirs\n" });
    commit(origin);
    for (const at of [top, join(top, "sub")]) { git(at, "fetch", "-q"); git(at, "switch", "-qc", "work"); }
    git(bare, "fetch", "-q", "origin", "main:main");
    for (const at of Object.values(PLACES)) {
      put(at, { f: `${at}\n` });
      git(at, "commit", "-qm", "mine", "f");
      git(at, "branch", "-q", "-u", at.endsWith("bare") ? "main" : "origin/main");
      put(at, { f: "changed\n", new: "new\n", staged: "staged\n" });
      git(at, "add", "staged");
    }
    repo("no commits");
    put(unborn, { f: "1\n", new: "new\n" });
    git(unborn, "add", "f");
  }
  const card = async (dir) => {
    const asked = [];
    const facts = await readHover(async (args) => { asked.push(args); return run(dir, [...READ, ...args]); }, { cache: new Map(), sleep: () => new Promise(() => {}) }).catch((e) => e.message);
    return { asked, facts };
  };
  const CARD = ["status", "symbolic-ref", "rev-parse", "rev-list", "log", "merge-tree"];

  test.each([...Object.entries(PLACES), ["a repo with no commits", unborn]])("in %s, each gives the same code and output without it", async (place, dir) => {
    makePlaces();
    const { asked, facts } = await card(dir);
    expect([...new Set(asked.map(([command]) => command))]).toEqual(dir === unborn ? CARD.slice(0, -1) : CARD);
    if (dir !== unborn) expect(facts).toMatchObject({ push: expect.any(Number), behind: 1, conflict: { files: 1 }, status: { changed: expect.any(Number), fresh: 1 } });
    await openReal(dir);
    for (const { file } of d().files) await reads(dir, file);
    const all = [...asked.map((args) => ({ cwd: dir, args })), ...w.runs.map(({ cwd, args }) => ({ cwd, args: args.slice(READ.length) }))];
    for (const { cwd, args } of all) expect([place, args, run(cwd, [...READ, ...args])]).toEqual([place, args, run(cwd, [...READ_BEFORE, ...args])]);
  }, 20000);

  test("in a bare repo, Git refuses each of them in its own words: Changes shows them, and the card has no facts", async () => {
    makePlaces();
    const words = `fatal: cannot use bare repository '${bare}' (safe.bareRepository is 'explicit')`;
    for (const args of [["rev-parse", "--show-toplevel"], ["status"], ["worktree", "list", "--porcelain"], ...(await card(top)).asked])
      expect([args, run(bare, [...READ, ...args])]).toEqual([args, { code: 128, stdout: "", stderr: `${words}\n` }]);
    expect((await card(bare)).facts).toBe("git symbolic-ref exited 128");
    await open({ cwd: bare, exec: async (args, { cwd }) => run(cwd, args) });
    expect(says()).toEqual([words, "Try again"]);
  });
});

describe("a file's whole change, and only its own, whatever the person's prefix settings", () => {
  const PREFIXES = [["diff.mnemonicPrefix", "true"], ["diff.noprefix", "true"], ["diff.srcPrefix", "zz/"], ["diff.dstPrefix", "yy/"]];
  const cases = [false, true].flatMap((staged) => [["no setting"], ...PREFIXES].map(([key, value]) => [key, staged ? "staged" : "not staged", value]));
  test.each(cases)("%s, %s: a file and a link swapped, a new mode, and a file and a folder swapped", async (key, staged, value) => {
    const dir = repo(`swaps ${key} ${staged}`);
    put(dir, { f: "a file\n", mode: "same\n", "p/x": `${"y".repeat(99)}\n`.repeat(5000), q: "q, a file\n", to: "" });
    symlinkSync("to", join(dir, "link"));
    commit(dir);
    if (value) config(`[diff]\n\t${key.slice("diff.".length)} = ${value}\n`);
    for (const path of ["f", "link", "p", "q"]) rmSync(join(dir, path), { recursive: true });
    symlinkSync("to", join(dir, "f"));
    put(dir, { link: "not a link\n", p: "p, a file\n", "q/x": "in q\n" });
    chmodSync(join(dir, "mode"), 0o755);
    if (staged === "staged") git(dir, "add", "-A");
    await openReal(dir);
    const wants = { f: "-a file|+to", link: "-to|+not a link", mode: "", p: "+p, a file", "p/x": "Too large to preview", q: "-q, a file", "q/x": "+in q" };
    expect(await readsAll(dir, Object.keys(wants))).toEqual(wants);
    expect(d().files.map((f) => f.file)).toEqual(Object.keys(wants));
    await pick("link");
    expect([picked().status, picked().additions, picked().deletions, picked().rows.map((r) => r.hunk)]).toEqual(["modified", 1, 1, [0, 0, 1, 1]]);
    await pick("mode");
    expect(says()).toContain("No text changes.");
    config();
  }, 20000);

  test.each([["true"], ["false"]])("with core.quotePath %s, each name Git quotes: tracked and not", async (quote) => {
    const dir = repo(`names ${quote}`), names = ["bell\x07", "b\bv\vf\f", "t\tn\nr\r", "\"q\"", "back\\slash", "\\a", "\x01\x7f", "a b/c b/a b/c", "x b/x", "café", "日本\t語", " lead", "trail ", "%41", "é"];
    git(dir, "config", "core.quotePath", quote);
    put(dir, { seed: "", ...Object.fromEntries(names.map((name) => [name, "old\n"])) });
    commit(dir);
    put(dir, Object.fromEntries(names.flatMap((name) => [[name, "new\n"], [`${name}2`, "fresh\n"]])));
    await openReal(dir);
    const listed = d().files.map((f) => f.file);
    expect(listed.length).toBe(names.length * 2);
    expect(await readsAll(dir, listed)).toEqual(Object.fromEntries(listed.map((name) => [name, name.endsWith("2") ? "+fresh" : "-old|+new"])));
  }, 20000);
});
