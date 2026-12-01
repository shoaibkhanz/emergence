import { setDefaultTimeout, test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findCommit, fingerprint, readBranches, readLog } from "./log-read.js";
import { allowed, asks, gitFolder } from "./log-setup.js";

// What a repo, or its settings, could make the Git log get wrong.

setDefaultTimeout(30000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, make, newRepo } = gitFolder("log-repos-");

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

  expect(ids(await read(dir))).toEqual([one]);
  for (const list of [heads, [...heads, ...heads]]) {
    const all = await read(dir, {}, 1000, list);
    expect([ids(all), all.unpushed, all.lanes.map(({ pieces }) => pieces.length)]).toEqual([[lost, one], new Set([lost]), [1, 1]]);
  }
  expect(ids(await read(dir, { text: "detached" }, 1000, heads))).toEqual([lost]);
  const filtered = await read(dir, { refs: ["refs/heads/main"] }, 1000, heads);
  expect([ids(filtered), filtered.unpushed]).toEqual([[one], new Set([lost])]);
  g("switch", "-q", "--orphan", "new"); // HEAD has no commit
  expect(ids(await read(dir, {}, 1000, [lost]))).toEqual([lost, one]);

  await expect(read(dir, {}, 1000, ["1".repeat(40)])).rejects.toThrow("bad object");
  expect(ids(await read(dir, { refs: ["refs/heads/main"] }, 1000, ["1".repeat(40)]))).toEqual([one]);
  const before = calls.length;
  const bad = [lost.slice(0, 39), `${lost}\n`, lost.toUpperCase(), "HEAD", "main", "refs/heads/main", "--all", `^${one}`, `${one}..${lost}`, "", null, undefined, [lost]];
  for (const wrong of bad) {
    for (const refs of [[], ["refs/heads/main"]]) await expect(read(dir, { refs }, 1000, [lost, wrong])).rejects.toThrow("isn't a full commit ID");
  }
  await expect(read(dir, { refs: ["--all"] })).rejects.toThrow("isn't a branch or tag");
  await expect(read(dir, {}, 0)).rejects.toThrow(RangeError);
  expect(calls.length).toBe(before); // Git isn't asked
});

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
});
