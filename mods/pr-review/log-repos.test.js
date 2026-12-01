import { setDefaultTimeout, test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findCommit, fingerprint, readBranches, readLog } from "./log-read.js";
import { allowed, gitFolder } from "./log-setup.js";

// What a repo, or its settings, could make the Git log get wrong.

setDefaultTimeout(30000); // real Git is slow on a busy machine
const { calls, gitIn, newRepo } = gitFolder("log-repos-");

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

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
});
