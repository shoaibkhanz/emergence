// A repo someone else made, for the tests with real Git. Its committed files try everything they can. The person who
// clones it has no Git config but NO_MAINTENANCE. Not a test.
import { expect } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { NO_MAINTENANCE } from "./changes-setup.js";

const FOLDERS = [[false, "."], [false, ".."], [true, "."], [true, null]].flatMap(([bare, worktree]) => [false, true].map((index) => ({ bare, worktree, index })));
const ATTRIBUTES = "*.t filter=x merge=m\n*.p filter=p\n*.x diff=up\n*.run diff=run\n*.lfs filter=lfs diff=lfs merge=lfs -text\n*.s export-subst ident\n*.wide working-tree-encoding=UTF-16\n";
const TYPES = { "f.t": "t\n", "f.p": "p\n", "f.x": "x\n", "f.run": "run\n", "f.lfs": "lfs\n", "f.s": "$Format:%H$ $Id$\n" };
const NAMES = ["-n", "--output=x", ":(top)x", "*", "a b/c b/c", "line\nbreak", "\x07\"\\", "café", "$(echo name)", "`echo name`", ";echo name", "|cat"];

// Each committed Git folder's settings, and each repo's committed .gitconfig.
function settings({ home, program }) {
  const quoted = (name) => `"${program(name)}"`;
  return `[core]\n\tfsmonitor = ${quoted("fsmonitor")}\n\tsshCommand = ${quoted("ssh")}\n\tpager = ${quoted("pager")}\n\thooksPath = hooks\n\taskPass = ${quoted("askpass")}
[diff]\n\texternal = ${quoted("external")}\n\tsubmodule = diff\n[diff "up"]\n\ttextconv = ${quoted("textconv")}\n\tcachetextconv = true\n[diff "run"]\n\tcommand = ${quoted("command")}
[filter "x"]\n\tclean = ${quoted("clean")}\n\tsmudge = ${quoted("smudge")}\n\trequired = true\n[filter "p"]\n\tprocess = ${quoted("process")}\n[merge "m"]\n\tdriver = ${quoted("merge")}
[extensions]\n\tpartialClone = origin\n[remote "origin"]\n\turl = file://${home}/nowhere\n\tpromisor = true\n\tpartialclonefilter = blob:none\n\tuploadpack = ${quoted("uploadpack")}\n`;
}

// Commits a Git folder's own files, with its settings, in dir: objects (one missing), refs, hooks and maybe an index.
function gitFolder({ git, put, program }, CONFIG, dir, { bare, worktree, index }) {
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

// The repo, and the one it has twice as a submodule.
function makeRepos(real, author, inner) {
  const { git, put } = real, CONFIG = settings(real);
  for (const dir of [author, inner]) {
    mkdirSync(dir);
    git(dir, "init", "-q");
    put(dir, { ...TYPES, missing: "here\n", swap: "a file\n", "lib/f.t": "t\n", "lib/f.x": "x\n", ".gitconfig": CONFIG, ".lfsconfig": "[lfs]\n\turl = file:///nowhere\n" });
    gitFolder(real, CONFIG, join(dir, "trap"), { bare: false, worktree: ".", index: true });
    if (dir === author) FOLDERS.forEach((folder, i) => gitFolder(real, CONFIG, join(dir, `folder ${i}`), folder));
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

// In realGit()'s temporary folder (changes-setup.js).
export function hostile(real) {
  const { home, run, put, ran } = real, person = join(home, "person"), author = join(home, "author"), inner = join(home, "inner");
  mkdirSync(person);
  put(person, { ".gitconfig": NO_MAINTENANCE });
  const asPerson = (cwd, ...args) => { const r = run(cwd, args, person); if (r.code) throw new Error(`git ${args.join(" ")}: ${r.stderr}`); return r.stdout; };
  const change = (dir, files) => {
    put(dir, Object.fromEntries(files.map((name) => [name, "changed\n"])));
    rmSync(join(dir, "swap"));
    symlinkSync("f.t", join(dir, "swap"));
  };

  let made = false;
  // A clone, with its changes, and every folder to open in it.
  function clone(name) {
    if (!made) { made = true; makeRepos(real, author, inner); }
    const dir = join(home, name), tops = [dir, join(dir, "sub"), join(dir, "sub 2")];
    asPerson(home, "-c", "protocol.file.allow=always", "clone", "-q", "--recurse-submodules", `file://${author}`, dir);
    const traps = [...tops.map((top) => join(top, "trap")), ...FOLDERS.map((_, i) => join(dir, `folder ${i}`))];
    const files = ["missing", "lib/f.t", "deep/er/f.txt", "f.wide", ...Object.keys(TYPES).flatMap((f) => [f, `new ${f}`]), ...NAMES, ...NAMES.map((f) => `${f} new`)];
    for (const at of tops) change(at, files);
    for (const at of traps) change(at, ["f.t", "f.x", "missing", "new f.t", "lib/f.t"]);
    for (const at of tops) asPerson(at, "add", "f.t", "f.x", "swap", "new f.t", "trap/f.t", "trap/swap", "trap/new f.t");
    const sub = join(dir, "sub 2");
    asPerson(sub, "-c", "user.name=p", "-c", "user.email=p@example.invalid", "commit", "-qm", "moved on");
    expect(ran()).toEqual([]); // none of that ran anything, so whatever does is the test's doing
    return { dir, tops, inTraps: traps.flatMap((at) => [at, join(at, "lib")]) };
  }
  return { person, asPerson, clone };
}
