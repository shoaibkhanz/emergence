// Which commits a review is about, over real Git, with a stand-in for gh.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
const { aim, forgeOf } = await import("./aim.js"), { pullIn } = await import("./link.js");

let root, repo, origin, env, main, theirs, nwo;
const sh = (cwd, ...args) => { const r = Bun.spawnSync(args, { cwd, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const commit = (cwd, name) => { writeFileSync(join(cwd, name), name); sh(cwd, "git", "add", "."); sh(cwd, "git", "commit", "-q", "-m", name); return sh(cwd, "git", "rev-parse", "HEAD"); };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "aim-"))); origin = join(root, "origin"); repo = join(root, "api"); env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; nwo = "acme/api";
  writeFileSync(join(root, ".gitconfig"), "[user]\n\tname = t\n\temail = t@t\n"); sh(root, "git", "init", "-q", "-b", "main", origin); main = commit(origin, "a"); sh(root, "git", "clone", "-q", origin, repo);
  sh(origin, "git", "checkout", "-q", "-b", "theirs"); theirs = commit(origin, "b"); sh(origin, "git", "update-ref", "refs/pull/4/head", theirs); sh(origin, "git", "checkout", "-q", "main"); sh(origin, "git", "branch", "-q", "-D", "theirs"); commit(origin, "later");
  const gh = (args) => args[0] === "repo" ? { nameWithOwner: nwo, url: `https://github.example/${nwo}`, defaultBranchRef: { name: "main" } } : args[0] === "api" ? { data: { repository: { pullRequest: { headRefOid: theirs, body: "Adds b", createdAt: "", author: { login: "sam" }, comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] } } } } }
    : args.at(-1).startsWith("headRefOid,mergeable") ? { headRefOid: theirs, mergeable: "MERGEABLE", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] } : { number: 4, title: "Add b", author: { login: "sam" }, headRefOid: theirs, baseRefName: "main", headRefName: "theirs" };
  stand.herdr = { exec: async (cmd, args) => { if (cmd === "gh") return { code: 0, stdout: JSON.stringify(gh(args)), stderr: "" }; const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const pull = "https://github.example/acme/api/pull/4";

test("a pull request: its commits are fetched, against where it left its branch, and no branch or tag here changes", async () => {
  const refs = () => sh(repo, "git", "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags"), was = refs();
  expect(await aim({ repo, start: "main", pull })).toEqual({ type: "aimed", head: theirs, base: main, title: "Add b", by: "sam", body: "Adds b", ci: "failed" });
  expect(sh(repo, "git", "diff", "--name-only", main, theirs)).toBe("b"); expect(refs()).toBe(was);
});
test("one of another repository is refused, before anything is asked about it", async () => {
  await expect(aim({ repo, start: "main", pull: "https://github.example/evil/api/pull/4" })).rejects.toThrow("That pull request is in github.example/evil/api, and this repository is github.example/acme/api."); await expect(forgeOf({ repo, pull: "https://github.com/acme/api/pull/4" })).rejects.toThrow("is in github.com");
});
test("a branch: what it changed since it left main; main itself is the code as it is", async () => {
  sh(repo, "git", "checkout", "-q", "-b", "mine"); const head = commit(repo, "c");
  expect(await aim({ repo, start: "mine", pull: null })).toEqual({ type: "aimed", head, base: main }); expect(await aim({ repo, start: "main", pull: null })).toEqual({ type: "aimed", head: main, base: null });
});
test("what a link is to", () => {
  expect(pullIn(`${pull}/files`)).toEqual({ forge: "github", at: "github.example/acme/api", n: 4 }); expect(pullIn("https://gitlab.com/a/b/c/-/merge_requests/12")).toEqual({ forge: "gitlab", at: "gitlab.com/a/b/c", n: 12 });
  for (const other of ["https://github.com/a/b/issues/4", "see pull 4", null]) expect(pullIn(other)).toBe(null);
});
