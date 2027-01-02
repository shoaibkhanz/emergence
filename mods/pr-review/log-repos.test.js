import { setDefaultTimeout, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultBase } from "./git-read.js";
import { findCommit, fingerprint, logArgs, look, readBranches, readLog } from "./log-read.js";
import { allowed, asks, gitFolder } from "./log-setup.js";

// What a repo, or its settings, could make the Git log get wrong.

setDefaultTimeout(30000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, oldGitIn, make, newRepo, run } = gitFolder("log-repos-");

const none = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const still = async () => {}; // a pause that doesn't wait
const read = (dir, filter = {}, limit = 1000, ...more) => readLog(gitIn(dir), { ...none, ...filter }, limit, still, ...more);

test("git replace changes nothing: the commits, labels, numbers and files are the ones really in the repo", async () => {
  const { dir, g, commit } = newRepo("replaced");
  writeFileSync(join(dir, "file"), "x"); g("add", "file");
  commit("one"); const two = commit("two"); const three = commit("three");
  g("remote", "add", "origin", "/nowhere"); g("update-ref", "refs/remotes/origin/main", three); g("branch", "old", two);
  const all = async () => [
    await read(dir), await read(dir, { refs: ["refs/heads/main"] }), await readBranches(gitIn(dir), { oid: three }),
    await findCommit(gitIn(dir), three.slice(0, 8)), await fingerprint(gitIn(dir), [{ path: dir }], still),
  ];
  const before = await all();
  expect([before[0].unpushed, before[2][1].ahead]).toEqual([new Set(), 0]);
  const empty = g("hash-object", "-t", "tree", "/dev/null");
  const start = calls.length;
  for (const object of [g("commit-tree", empty, "-m", "replaced"), empty]) { // with other parents and files, or not a commit at all
    g("replace", "-f", three, object);
    expect(await all()).toEqual(before);
  }
  expect(calls.slice(start).filter(([first]) => first !== "--no-replace-objects")).toEqual([]);
  g("replace", "-d", three); g("replace", three, g("commit-tree", empty, "-m", "replaced"));
  expect(g("log", "--format=%s", "main")).toBe("replaced"); // so it would have changed the log
});

test("unpushed: says nothing in a shallow clone, or if it can't tell whether it's one, before or after rev-list", async () => {
  const origin = newRepo("shallow-origin");
  for (const name of ["o1", "o2", "o3"]) origin.commit(name);
  const dir = join(ROOT, "shallow");
  origin.g("clone", "-q", "--depth=1", `file://${origin.dir}`, dir);
  for (const name of ["o4", "o5", "o6"]) origin.commit(name);
  make(dir, ["fetch", "-q", "--depth=1", "origin"]); // now o3 is on the remote, but nothing here links it to o6
  const shallow = await read(dir);
  expect([shallow.rows.map(({ subject }) => subject).sort(), shallow.unpushed]).toEqual([["o3", "o6"], new Set()]);

  make(dir, ["fetch", "-q", "--unshallow", "origin"]);
  make(dir, ["commit", "-q", "--allow-empty", "-m", "mine"]);
  const mine = new Set([make(dir, ["rev-parse", "HEAD"])]);
  expect((await read(dir)).unpushed).toEqual(mine);
  const answers = [
    (r) => ({ ...r, stdout: "true\n" }), (r) => ({ ...r, stdout: "--is-shallow-repository\n" }), (r) => ({ ...r, stdout: "" }), (r) => ({ ...r, stdout: "false" }),
    (r) => ({ ...r, stdout: "false\nfalse\n" }), (r) => ({ ...r, code: 128 }), () => { throw null; },
  ];
  for (const change of answers) {
    for (const time of [1, 2]) {
      let asked = 0;
      const git = gitIn(dir, (args, answer) => (asks(args, "--is-shallow-repository") && ++asked === time ? change(answer()) : answer()));
      const { rows, unpushed } = await readLog(git, none, 10, still);
      expect([rows.length, unpushed]).toEqual([7, new Set()]);
    }
  }
});

test("a person's Git settings hide no label and no agent, in the log or with the agent filter", async () => {
  const { dir, g, commit } = newRepo("hiding");
  commit("plain");
  g("switch", "-q", "--detach");
  const made = commit("made by an agent\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>");
  for (const ref of ["refs/heads/a/b", "refs/remotes/origin/a/b", "refs/tags/v1", "refs/other/x"]) g("update-ref", ref, made);
  const both = async () => [await read(dir), await read(dir, { agent: true })];
  const plain = await both();
  const labels = ["head HEAD", "branch a/b", "remote origin/a/b", "tag v1"].sort();
  for (const { rows } of plain) {
    expect([rows[0].oid, rows[0].agents]).toEqual([made, ["Claude"]]);
    expect(rows[0].refs.map(({ kind, name }) => `${kind} ${name}`).sort()).toEqual(labels);
  }
  expect(plain.map(({ rows }) => rows.length)).toEqual([2, 1]);
  const settings = [
    ...["refs/heads/*", "refs/heads", "refs/remotes/*", "refs/tags/*", "HEAD", "*"].map((value) => [["log.excludeDecoration", value]]),
    [["log.initialDecorationSet", "all"]], [["trailer.separators", "="]], [["core.commentChar", "C"]], [["core.commentString", "Co-"]],
    [["core.commentChar", "C"], ["core.commentString", "Co-"]], [["core.commentString", "Co-"], ["core.commentChar", "C"]],
  ];
  for (const setting of settings) {
    for (const [name, value] of setting) g("config", name, value);
    expect([setting, ...await both()]).toEqual([setting, ...plain]);
    for (const [name] of setting) g("config", "--unset", name);
  }
});

test("Date and Path leave out no commit: not below an old date, nor on a branch whose merge dropped its changes", async () => {
  const { dir, g } = newRepo("left-out");
  const [old, recent] = [Date.parse("2020-01-01") / 1000, Date.parse("2026-01-01") / 1000];
  const trees = ["1", "2", "3"].map((text) => {
    const blob = make(dir, ["hash-object", "-w", "--stdin"], { input: text });
    return make(dir, ["mktree"], { input: `100644 blob ${blob}\tf\n` });
  });
  const raw = (tree, date, subject, ...parents) => make(dir, ["hash-object", "-t", "commit", "-w", "--stdin"], {
    input: `tree ${trees[tree]}\n${parents.map((id) => `parent ${id}\n`).join("")}author T <t@x> ${date} +0000\ncommitter T <t@x> ${date} +0000\n\n${subject}\n`,
  });
  const first = raw(0, recent, "adds f");
  const side = raw(2, recent + 2, "side again", raw(1, old, "side, with an old date", first));
  const other = raw(0, recent + 1, "main", first);
  g("update-ref", "refs/heads/main", raw(0, recent + 3, "merge that keeps main's f", other, side));
  let tip = raw(0, recent, "bottom");
  for (let i = 0; i < 12; i++) tip = raw(0, old, `old ${i}`, tip); // --since only looks a few commits past an old date
  tip = raw(0, recent, "middle", tip);
  for (let i = 12; i < 24; i++) tip = raw(0, old, `old ${i}`, tip);
  g("update-ref", "refs/heads/dates", raw(0, recent, "top", tip));

  const since = "2025-01-01T00:00:00Z";
  const expected = [
    [{ refs: ["refs/heads/dates"], since }, ["top", "middle", "bottom"]],
    [{ refs: ["refs/heads/main"], path: "f" }, ["merge that keeps main's f", "side again", "side, with an old date", "adds f"]],
    [{ refs: ["refs/heads/main"], path: "f", since }, ["merge that keeps main's f", "side again", "adds f"]],
  ];
  for (const [filter, subjects] of expected) {
    for (const limit of [subjects.length - 1, subjects.length, subjects.length + 1]) {
      const { rows, more } = await read(dir, filter, limit);
      expect([rows.map(({ subject }) => subject), more]).toEqual([subjects.slice(0, limit), limit < subjects.length]);
    }
  }
});

test("every worktree's commit: in the log and in \"Not pushed\", but not with a Branch filter", async () => {
  const { dir, g, commit } = newRepo("heads");
  const one = commit("one");
  g("remote", "add", "origin", "/nowhere"); g("update-ref", "refs/remotes/origin/main", one);
  const detached = join(ROOT, "heads-detached");
  g("worktree", "add", "-q", "--detach", detached);
  make(detached, ["commit", "-q", "--allow-empty", "-m", "only on a detached HEAD"]);
  const lost = make(detached, ["rev-parse", "HEAD"]);
  const heads = g("worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("HEAD ")).map((line) => line.slice(5));
  expect(heads).toEqual([one, lost]); // the first is already in the list
  const ids = ({ rows }) => rows.map(({ oid }) => oid);
  const clean = (list) => list.map((head, i) => ({ path: `/w${i}`, ref: null, head, files: 0 })); // as look gives them, with nothing to commit

  expect(ids(await read(dir))).toEqual([one]);
  for (const list of [heads, [...heads, ...heads]]) {
    const all = await read(dir, {}, 1000, clean(list));
    expect([ids(all), all.unpushed, all.lanes.map(({ pieces }) => pieces.length)]).toEqual([[lost, one], new Set([lost]), [1, 1]]);
  }
  expect(ids(await read(dir, { text: "detached" }, 1000, clean(heads)))).toEqual([lost]);
  const filtered = await read(dir, { refs: ["refs/heads/main"] }, 1000, clean(heads));
  expect([ids(filtered), filtered.unpushed]).toEqual([[one], new Set([lost])]);
  g("switch", "-q", "--orphan", "new"); // HEAD has no commit
  expect(ids(await read(dir, {}, 1000, clean([lost])))).toEqual([lost, one]);
  expect(ids(await read(dir, {}, 1000, clean([null, lost, null])))).toEqual([lost, one]); // no commit: nothing to add

  await expect(read(dir, {}, 1000, clean(["1".repeat(40)]))).rejects.toThrow("bad object");
  expect(ids(await read(dir, { refs: ["refs/heads/main"] }, 1000, clean(["1".repeat(40)])))).toEqual([one]);
  const before = calls.length;
  const bad = [lost.slice(0, 39), `${lost}\n`, lost.toUpperCase(), "HEAD", "main", "refs/heads/main", "--all", `^${one}`, `${one}..${lost}`, "", undefined, [lost]];
  for (const wrong of bad) {
    for (const refs of [[], ["refs/heads/main"]]) await expect(read(dir, { refs }, 1000, clean([lost, wrong]))).rejects.toThrow("isn't a full commit ID");
  }
  expect(() => logArgs(none, 10, true, [lost, null])).toThrow("isn't a full commit ID"); // only readLog leaves out a worktree with no commit
  for (const worktrees of [[null], [5], ["x"], null]) await expect(read(dir, {}, 1000, worktrees)).rejects.toThrow();
  await expect(read(dir, { refs: ["--all"] })).rejects.toThrow("isn't a branch or tag");
  await expect(read(dir, {}, 0)).rejects.toThrow(RangeError);
  expect(calls.length).toBe(before); // Git isn't asked
});

// ---- A hostile repo, cloned with normal settings ----

const box = () => join(ROOT, "box"); // everything below is made here, and everything here is compared
const ran = () => join(box(), "RAN"); // the programs below write here when they run
const evil = (name) => `echo ${name} >> '${ran()}'; cat`;

// Files that also make their folder a Git folder, whose settings run programs. `extra` is more of its files.
function gitFolderFiles(extra) {
  const config = `
[core]
	repositoryformatversion = 0
	bare = false
	worktree = .
	fsmonitor = "${evil("fsmonitor")}"
	hooksPath = hooks
	pager = "${evil("pager")}"
	sshCommand = "${evil("ssh")}"
[filter "x"]
	clean = "${evil("clean")}"
	smudge = "${evil("smudge")}"
[diff]
	external = "${evil("external")}"
[diff "x"]
	command = "${evil("command")}"
	textconv = "${evil("textconv")}"
	cachetextconv = true
[merge "x"]
	driver = "${evil("driver")}"
[gpg]
	program = "${evil("gpg")}"
[log]
	showSignature = true
[pager]
	log = "${evil("pager.log")}"
	status = "${evil("pager.status")}"
[trailer "co"]
	key = Co-authored-by
	cmd = "${evil("trailer")}"
[alias]
	log = "!${evil("alias")}"
[protocol]
	allow = always
[remote "origin"]
	url = "ext::sh -c echo% ext% >>% ${ran()}"
	uploadpack = "${evil("uploadpack")}"
	promisor = true
	partialclonefilter = blob:none
	fetch = +refs/heads/*:refs/remotes/origin/*
`;
  return {
    HEAD: "ref: refs/heads/main\n", config, "objects/keep": "", "refs/keep": "", "hooks/post-index-change": `#!/bin/sh\n${evil("hook")}\n`,
    ".gitattributes": "*.t filter=x diff=x merge=x\n", "f.t": "text\n", "lib/g.t": "text\n", ...extra,
  };
}

const hostileFiles = (index) => ({
  ".gitattributes": [
    "[attr]all filter=x diff=x merge=x", "*.t filter=x diff=x merge=x", "*.m all", "*.lfs filter=lfs diff=lfs merge=lfs -text", "*.e export-subst ident",
    "*.utf16 working-tree-encoding=UTF-16LE-BOM eol=crlf", "*.crlf text eol=crlf", "*.b -diff -merge", "",
  ].join("\n"),
  ".gitmodules": [
    '[submodule "sub"]', `\tpath = sub`, `\turl = "ext::sh -c echo% ext% >>% ${ran()}"`, "\tignore = none", "\tfetchRecurseSubmodules = true", "\tbranch = --output=x",
    '[submodule "../../x"]', "\tpath = -odd", "\turl = -u", "\tignore = all", "",
  ].join("\n"),
  ".mailmap": "Someone Else <t@example.com>\n", ".lfsconfig": "[lfs]\n\turl = file:///nowhere\n", ".gitconfig": `[core]\n\tfsmonitor = "${evil("gitconfig")}"\n`,
  ".gitignore": "ignored\n!*.t\n", "ignored/x": "", "hooks/post-checkout": `#!/bin/sh\n${evil("top-hook")}\n`,
  "a.t": "1\n", "a.m": "1\n", "a.lfs": "version https://git-lfs.github.com/spec/v1\n", "a.e": "$Format:%(trailers)$ $Id$\n", "a.utf16": "", "a.crlf": "1\n2\n", "a.b": "\0",
  "-n": "", "--output=x": "", "*.js": "", ":(glob)**": "", "HEAD": "", "%(objectname)": "", "$(touch x)": "", "new\nline\t\"q\\": "", "é\u2028 x": "", "log": "", "x;y|z": "",
  ...Object.fromEntries(Object.entries({ with: { index }, without: {}, missing: { "refs/heads/main": `${"1".repeat(40)}\n` } })
    .flatMap(([folder, extra]) => Object.entries(gitFolderFiles(extra)).map(([name, text]) => [`${folder}/${name}`, text]))),
});

// The hostile repo, a clone of it, and a linked worktree of that clone. Both have changed files, whose filters would be
// needed. `update` is another clone, of a branch that sets a submodule's update command: `git status` is an error there.
function hostileClone() {
  mkdirSync(box());
  const seed = newRepo("box/seed");
  for (const [name, text] of [["f.t", "text\n"], [".gitattributes", "*.t filter=x\n"]]) writeFileSync(join(seed.dir, name), text);
  seed.g("add", ".");
  const { dir, g, commit } = newRepo("box/origin");
  for (const [name, text] of Object.entries(hostileFiles(readFileSync(join(seed.dir, ".git/index"))))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text, { mode: name.includes("hooks/") ? 0o755 : 0o644 });
  }
  for (const [name, to] of [["out", "../seed/f.t"], ["loop", "loop"], ["gone", "nowhere"], ["folder", "with"], ["inside", ".git/config"]]) symlinkSync(to, join(dir, `link-${name}`));
  g("--literal-pathspecs", "add", "--force", "--", ...readdirSync(dir).filter((name) => name !== ".git"));
  const first = commit("--output=x %x00%H $(touch x) \x1b[2J\n\nCo-authored-by: Claude <x@example.com>\nCo-authored-by: $(touch x)", "--exec=x");
  for (const name of ["sub", "-odd"]) g("update-index", "--add", "--cacheinfo", `160000,${first},${name}`);
  const second = commit("with submodules");
  g("switch", "-q", "-c", "update");
  appendFileSync(join(dir, ".gitmodules"), `[submodule "cmd"]\n\tpath = cmd\n\turl = ./cmd\n\tupdate = "!${evil("update")}"\n`);
  g("add", ".gitmodules"); g("update-index", "--add", "--cacheinfo", `160000,${first},cmd`);
  commit("an update command");
  g("switch", "-q", "main");
  const signed = `tree ${g("rev-parse", "HEAD^{tree}")}\nparent ${second}\nparent ${first}\nauthor X <x> 99999999999999999999 +9999999\ncommitter -x <> -5 +0000\nencoding UTF-16\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\nodd\n`;
  g("update-ref", "refs/heads/main", make(dir, ["hash-object", "-t", "commit", "-w", "--stdin", "--literally"], { input: signed }));
  for (const name of ["heads/-x", "heads/$(touch;x)", "heads/%(objectname)", "heads/a,b", "heads/x|y", "heads/a\u2028b", "heads/refs/heads/main", "tags/main", "tags/HEAD", "tags/--all"]) g("update-ref", `refs/${name}`, second);
  g("update-ref", "refs/tags/blob", g("rev-parse", "HEAD:a.t")); g("tag", "-a", "-m", "%(refname)\n\n--x", "-f", "note", first);

  const [top, linked, update] = ["clone", "linked", "update"].map((name) => join(box(), name));
  g("clone", "-q", "--branch=main", `file://${dir}`, top); g("clone", "-q", "--branch=update", `file://${dir}`, update);
  make(top, ["worktree", "add", "-q", "--detach", linked, "refs/remotes/origin/-x"]);
  for (const at of [top, linked]) for (const name of ["a.t", "a.m", "a.lfs", "a.e", "a.utf16", "a.crlf"]) writeFileSync(join(at, name), name === "a.utf16" ? Buffer.from("\ufeffx\r\n", "utf16le") : "changed\n");
  return { top, linked, update };
}

// Everything in a folder: each name, kind, ID on the disk, size, time, and what's in it. Links aren't followed.
function everything(dir) {
  const { ino, mode, size, mtimeNs } = lstatSync(dir, { bigint: true });
  const type = Number(mode) & 0o170000;
  const own = [dir, ino, mode, size, mtimeNs].join(" ");
  if (type === 0o120000) return [`${own} ${readlinkSync(dir)}`];
  if (type !== 0o040000) return [`${own} ${createHash("sha256").update(readFileSync(dir)).digest("hex")}`];
  return [own, ...readdirSync(dir).sort().flatMap((name) => everything(join(dir, name)))];
}
// The same, and every ref and object in the clone.
const snapshot = (top) => [
  ...everything(ROOT), make(top, ["for-each-ref"]), make(top, ["cat-file", "--batch-all-objects", "--batch-check"]),
];

// Every read here, with every filter. It gives each one's answer, or its error.
async function everyRead(git, paths) {
  const list = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", "HEAD"]);
  const head = list.stdout.trim() || "1".repeat(40);
  const filters = [
    {}, { text: "--output=x" }, { text: "odd" }, { author: "--exec=x" }, { agent: true }, { since: "2000-01-01" }, { refs: [head] }, { refs: ["refs/remotes/origin/-x"] },
    { refs: ["refs/remotes/origin/$(touch;x)"] }, { refs: ["refs/tags/main"] },
    ...["a.t", "a.utf16", "-n", "--output=x", ":(glob)**", "sub", "-odd", "link-out", "link-folder/f.t", "with/f.t"].map((path) => ({ path })),
    { path: "a.t", since: "2000-01-01", author: "x", text: "x" },
  ];
  const work = [
    ...filters.map((filter) => () => readLog(git, { ...none, ...filter }, 10, still, [{ path: paths[0], ref: null, head, files: 0 }])),
    () => readLog(git, none, 1, still), () => findCommit(git, head), () => findCommit(git, head.slice(0, 7)), () => findCommit(git, "deadbeef"), () => defaultBase(git),
    () => readBranches(git, { oid: head }), () => readBranches(git, null),
    () => readBranches(async (args) => (args.some((arg) => arg.includes("ahead-behind")) ? { code: 128, stdout: "", stderr: "" } : git(args)), { oid: head }),
    () => look(git, still),
    () => fingerprint(git, paths.map((path) => ({ path })), still),
  ];
  const answers = [];
  for (const each of work) answers.push(await each().catch((error) => error));
  return answers;
}

test("a hostile repo: in a new clone and a linked worktree, no read runs or writes anything", async () => {
  const { top, linked, update } = hostileClone();
  const paths = [top, linked];
  const before = snapshot(top);
  const places = [[top, paths], [linked, paths], [update, [update]]];
  for (const [reader, dir, list] of [gitIn, oldGitIn].flatMap((each) => places.map((place) => [each, ...place]))) {
    const answers = await everyRead(reader(dir), list);
    expect(answers.filter((answer) => answer instanceof Error)).toEqual([]);
    expect(answers[0].rows.length).toBe(4);
    // Git warns about a tag called HEAD and a submodule's odd name, so how many files have changed isn't known.
    const states = JSON.parse(answers.at(-1)).slice(1).map(([, oid, , files]) => [oid !== null, files]);
    expect(states).toEqual(dir === update ? [[false, null]] : [[true, null], [true, null]]);
    // So look can't check either one: neither has a label, an uncommitted row or a count.
    expect(answers.at(-2).worktrees).toEqual(list.map((path) => ({ path, ref: null, head: null, files: null })));
  }
  expect(existsSync(ran())).toBe(false);
  expect(snapshot(top)).toEqual(before);

  // From inside a committed Git folder, only READ's safe.bareRepository stops its settings.
  for (const dir of [...["with", "with/lib", "without", "without/lib", "missing"].map((name) => join(top, name)), join(linked, "with")]) {
    const answers = await everyRead(gitIn(dir), [dir]);
    expect(answers.filter((answer) => !(answer instanceof Error) && answer !== null)).toEqual([]);
    expect(answers.filter((answer) => answer instanceof Error).every(({ message }) => message.includes("safe.bareRepository"))).toBe(true);
  }
  expect(existsSync(ran())).toBe(false);
  expect(snapshot(top)).toEqual(before);

  // So this can fail. Without the option, reads inside those folders run the committed filter, and a command for the
  // missing commits. In the clone, the filter would run if the person set it up. An ordinary `git status` writes.
  const programs = () => { const names = readFileSync(ran(), "utf8"); rmSync(ran()); return [...new Set(names.trim().split("\n"))].sort(); };
  for (const [name, expected] of [["with", ["clean", "ext"]], ["missing", ["ext"]]]) {
    const dir = join(top, name);
    await findCommit(oldGitIn(dir), "1".repeat(40));
    await fingerprint(oldGitIn(dir), [{ path: dir }], still).catch(() => {});
    expect(snapshot(top)).not.toEqual(before);
    expect(programs()).toEqual(expected);
  }
  make(top, ["config", "filter.x.clean", evil("set up")]);
  utimesSync(join(top, "with/f.t"), 1700000000, 1700000000); // not the time in the index, so Git reads it again however long the clone took
  await fingerprint(gitIn(top), [{ path: top }], still);
  expect(programs()).toEqual(["set up"]);
  make(top, ["config", "--unset", "filter.x.clean"]);
  utimesSync(join(top, "a.b"), 1700000000, 1700000000);
  const touched = snapshot(top);
  await everyRead(gitIn(top), paths);
  expect(snapshot(top)).toEqual(touched);
  run(top, ["status"]);
  expect(snapshot(top)).not.toEqual(touched);
}, 120000); // it runs Git hundreds of times

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
});
