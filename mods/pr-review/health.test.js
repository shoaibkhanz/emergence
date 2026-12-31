// Checks and conflicts on the open PR: what GitHub's checks add up to, what the PR header shows, and what each forge
// asks for (with stand-ins for Herdr's modules, mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { githubChecks, healthItems } from "./health.js";
const github = await import("./github.js");
const gitlab = await import("./gitlab.js");

const run = (status, conclusion = null) => ({ __typename: "CheckRun", status, conclusion });
const context = (state) => ({ __typename: "StatusContext", state });
test("githubChecks: failed beats running, running beats passed, and anything unknown is nothing", () => {
  const ok = run("COMPLETED", "SUCCESS");
  expect(githubChecks([ok, run("COMPLETED", "SKIPPED"), run("COMPLETED", "NEUTRAL"), context("SUCCESS")])).toBe("passed");
  for (const bad of ["FAILURE", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE"]) expect(githubChecks([ok, run("COMPLETED", bad)])).toBe("failed");
  expect([githubChecks([context("ERROR")]), githubChecks([context("FAILURE"), run("IN_PROGRESS")])]).toEqual(["failed", "failed"]);
  expect([githubChecks([ok, run("QUEUED")]), githubChecks([context("PENDING")]), githubChecks([context("EXPECTED")])]).toEqual(["running", "running", "running"]);
  expect([githubChecks([]), githubChecks(null), githubChecks([ok, run("COMPLETED", "SOMETHING_NEW")])]).toEqual([null, null, null]);
});

test("githubChecks: every running status counts as running, whatever its conclusion says", () => {
  for (const status of ["QUEUED", "IN_PROGRESS", "WAITING", "PENDING", "REQUESTED"]) {
    expect([status, githubChecks([run(status)]), githubChecks([run(status, "SUCCESS")])]).toEqual([status, "running", "running"]);
  }
});

test("githubChecks: an unknown one is nothing even beside a failure, and so is anything that isn't a check", () => {
  const failed = run("COMPLETED", "FAILURE");
  for (const odd of [run("SOMETHING_NEW"), context("SOMETHING_NEW"), { __typename: "Other", state: "SUCCESS" }, null, "SUCCESS", run("COMPLETED")]) {
    expect([odd, githubChecks([failed, odd])]).toEqual([odd, null]);
  }
  expect([githubChecks({}), githubChecks("passed"), githubChecks(undefined)]).toEqual([null, null, null]);
});

test("githubChecks: a list as long as GitHub's page (100) may have been cut short, so it's nothing", () => {
  const ok = run("COMPLETED", "SUCCESS");
  expect([githubChecks(Array(99).fill(ok)), githubChecks(Array(100).fill(ok)), githubChecks(Array(150).fill(ok))]).toEqual(["passed", null, null]);
});

test("healthItems: shown only for the head the diff shows, each state with its own icon and words", () => {
  const h = (checks, conflicts = false, oid = "abc") => ({ oid, checks, conflicts });
  expect(healthItems(h("passed"), "abc", "main")).toEqual([{ id: "pr-checks", icon: "check", tone: "done", words: "Checks passed" }]);
  expect(healthItems(h("failed"), "abc", "main")).toEqual([{ id: "pr-checks", icon: "x", tone: "blocked", words: "Checks failed" }]);
  expect(healthItems(h("running"), "abc", "main")).toEqual([{ id: "pr-checks", icon: "spinner", tone: "working", words: "Checks running" }]);
  expect(healthItems(h(null, true), "abc", "develop")).toEqual([{ id: "pr-conflicts", icon: "git-merge", tone: "blocked", words: "Conflicts with develop" }]);
  expect(healthItems(h("failed", true), "abc", "main").map((i) => i.words)).toEqual(["Checks failed", "Conflicts with main"]);
  // another head's, no head (GitLab), no diff yet, or nothing asked yet: nothing
  expect([healthItems(h("passed", true), "def", "main"), healthItems(h("passed", true, null), null, "main"), healthItems(h("passed", true), null, "main"),
    healthItems(null, "abc", "main"), healthItems(undefined, "abc", "main"), healthItems(h(null), "abc", "main")]).toEqual([[], [], [], [], [], []]);
});

// What exec was asked, and answers.
let asked, answer;
beforeEach(() => {
  asked = [];
  answer = { code: 0, stdout: "{}", stderr: "" };
  stand.herdr = { exec: async (...a) => { asked.push(a); return answer; } };
});
const ID = { repo: "/r/shop", machine: "box" }, INFO = { nwo: "acme/shop", url: "https://github.com/acme/shop" };
const says = (o) => { answer = { code: 0, stdout: JSON.stringify(o), stderr: "" }; };

test("GitHub's prHealth names the loaded project, has a 30 s limit, and asks for the head, mergeable and the checks", async () => {
  says({ headRefOid: "abc", mergeable: "MERGEABLE", statusCheckRollup: [run("COMPLETED", "SUCCESS")] });
  expect(await github.prHealth(ID, INFO, 7)).toEqual({ oid: "abc", checks: "passed", conflicts: false });
  expect(asked).toEqual([["gh", ["pr", "view", "-R", "github.com/acme/shop", "7", "--json", "headRefOid,mergeable,statusCheckRollup"], { cwd: "/r/shop", on: "box", timeout: 30000 }]]);
});

test("GitHub's prHealth: only CONFLICTING is a conflict, UNKNOWN isn't an answer yet; no head, or no checks, is nothing", async () => {
  const got = [];
  for (const mergeable of ["CONFLICTING", "UNKNOWN", "MERGEABLE", undefined, "SOMETHING_NEW"]) {
    says({ headRefOid: "abc", mergeable, statusCheckRollup: [] });
    got.push((await github.prHealth(ID, INFO, 7)).conflicts);
  }
  expect(got).toEqual([true, null, false, false, false]);
  says({});
  expect(await github.prHealth(ID, INFO, 7)).toEqual({ oid: null, checks: null, conflicts: false });
});

test("GitHub's prHealth throws gh's message, and asks nothing for a project it can't name", async () => {
  answer = { code: 1, stdout: "", stderr: "GraphQL: Could not resolve to a PullRequest\n" };
  await expect(github.prHealth(ID, INFO, 7)).rejects.toThrow("GraphQL: Could not resolve to a PullRequest");
  asked = [];
  await expect(github.prHealth(ID, { nwo: "acme/shop", url: "https://github.com:8443/acme/shop" }, 7)).rejects.toThrow("Nothing was read or sent");
  expect(asked).toEqual([]);
});

test("GitLab's prHealth asks for nothing and shows nothing", async () => {
  expect(await gitlab.prHealth(ID, { nwo: "g/p", url: "https://gitlab.com/g/p", id: 5 }, 7)).toEqual({ oid: null, checks: null, conflicts: false });
  expect(asked).toEqual([]);
});
