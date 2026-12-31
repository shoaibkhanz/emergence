// findForge (find-forge.js): which forge a repo is on, and what its lookup loaded, over a stand-in for Herdr's exec.
// No real program is started.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
const forge = await import("./find-forge.js");
const FORGE = { github: await import("./github.js"), gitlab: await import("./gitlab.js") };
const { SAFE, git } = await import("./ui.js"), findForge = (id) => forge.findForge(id, git);

const ID = { repo: "/r/shop", machine: "box" };
const ANSWER = {
  gh: { nameWithOwner: "own/shop", url: "https://github.com/own/shop", defaultBranchRef: { name: "main" } },
  glab: { id: 7, path_with_namespace: "grp/shop", web_url: "https://gitlab.com/grp/shop", default_branch: "trunk" },
};
const INFO = { github: { nwo: "own/shop", url: "https://github.com/own/shop", defaultBranch: "main" }, gitlab: { nwo: "grp/shop", url: "https://gitlab.com/grp/shop", id: 7, defaultBranch: "trunk" } };
const ASK = { git: ["git", [...SAFE, "remote", "get-url", "origin"], { cwd: "/r/shop", on: "box" }],
  gh: ["gh", ["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"], { cwd: "/r/shop", on: "box", timeout: 30000 }],
  glab: ["glab", ["repo", "view", "-F", "json"], { cwd: "/r/shop", on: "box", timeout: 30000 }] };

// origin: the remote's address, or null when there's none. fails: the tools that fail, with what they say. Gives every
// command started, in order.
function world(origin, fails = {}) {
  const runs = [];
  stand.herdr = { exec: async (program, args, options) => {
    runs.push([program, args, options]);
    if (program === "git") return origin == null ? { code: 2, stdout: "", stderr: "error: No such remote 'origin'" } : { code: 0, stdout: `${origin}\n`, stderr: "" };
    return fails[program] ? { code: 1, stdout: "", stderr: fails[program] } : { code: 0, stdout: JSON.stringify(ANSWER[program]), stderr: "" };
  } };
  return runs;
}
const thrown = (p) => p.then(() => "no error", (e) => [e instanceof Error, e.message]);

test("findForge: an origin on GitHub asks gh, and gives github.js with what it loaded; glab isn't asked", async () => {
  const runs = world("git@github.com:own/shop.git");
  const got = await findForge(ID);
  expect([got.api === FORGE.github, got.info, runs]).toEqual([true, INFO.github, [ASK.git, ASK.gh]]);
});

test("findForge: an origin on GitLab asks glab, and gives gitlab.js with what it loaded; gh isn't asked", async () => {
  const runs = world("https://gitlab.com/grp/shop.git");
  const got = await findForge(ID);
  expect([got.api === FORGE.gitlab, got.info, runs]).toEqual([true, INFO.gitlab, [ASK.git, ASK.glab]]);
});

test("findForge: an origin that names neither, or none, asks glab first, then gh", async () => {
  for (const origin of ["git@ghe-corp:own/shop.git", null]) {
    const runs = world(origin, { glab: "none of the git remotes configured for this repository points to a known GitLab host" });
    const got = await findForge(ID);
    expect([origin, got.api === FORGE.github, got.info, runs]).toEqual([origin, true, INFO.github, [ASK.git, ASK.glab, ASK.gh]]);
  }
});

test("findForge: when the likelier forge's lookup fails it asks the other; when both fail it throws the likelier's error", async () => {
  let runs = world("https://github.com/own/shop", { gh: "HTTP 502: Bad Gateway" });
  const got = await findForge(ID);
  expect([got.api === FORGE.gitlab, got.info, runs]).toEqual([true, INFO.gitlab, [ASK.git, ASK.gh, ASK.glab]]);
  runs = world("https://github.com/own/shop", { gh: "HTTP 502: Bad Gateway", glab: "no known GitLab host" });
  expect([await thrown(findForge(ID)), runs]).toEqual([[true, "HTTP 502: Bad Gateway"], [ASK.git, ASK.gh, ASK.glab]]);
  runs = world("https://gitlab.com/grp/shop", { gh: "not a github repository", glab: "401 Unauthorized" });
  expect([await thrown(findForge(ID)), runs]).toEqual([[true, "401 Unauthorized"], [ASK.git, ASK.glab, ASK.gh]]);
});

test("findForge: a repo whose origin is one forge, with a remote on the other too, asks only origin's forge", async () => {
  for (const [origin, forge, tool] of [["https://github.com/own/shop", "github", "gh"], ["https://gitlab.com/grp/shop", "gitlab", "glab"]]) {
    const runs = world(origin); // both tools would answer
    const got = await findForge(ID);
    expect([forge, got.api === FORGE[forge], got.info, runs]).toEqual([forge, true, INFO[forge], [ASK.git, ASK[tool]]]);
  }
});

// ---- a commit on the web, and merged pull requests (the Git log's) ----

const OID = "a".repeat(40);
test("commitUrl: the loaded https address, each part encoded; anything else (http, another path, a port, nothing) is null", () => {
  const { github, gitlab } = FORGE;
  expect([github.commitUrl(INFO.github, OID), gitlab.commitUrl(INFO.gitlab, OID), gitlab.commitUrl({ ...INFO.gitlab, nwo: "grp/sub/shop", url: "https://gitlab.com/grp/sub/shop" }, OID)])
    .toEqual([`https://github.com/own/shop/commit/${OID}`, `https://gitlab.com/grp/shop/-/commit/${OID}`, `https://gitlab.com/grp/sub/shop/-/commit/${OID}`]);
  expect(github.commitUrl(INFO.github, "a b/#?")).toBe("https://github.com/own/shop/commit/a%20b%2F%23%3F");
  const odd = [undefined, null, {}, { ...INFO.github, url: "http://github.com/own/shop" }, { ...INFO.github, nwo: "own/other" },
    { ...INFO.github, url: "https://github.com:8443/own/shop" }, { ...INFO.github, url: "javascript:alert(1)//github.com/own/shop" }];
  expect([...odd.map((info) => github.commitUrl(info, OID)), ...odd.map((info) => gitlab.commitUrl(info && { ...info, id: 7 }, OID))]).toEqual(odd.concat(odd).map(() => null));
});

test("mergedPRs: GitHub's merged pull requests, each with the commit it was merged as, from gh pr list on the loaded project; none without one", async () => {
  const runs = [];
  stand.herdr = { exec: async (program, args, options) => {
    runs.push([program, args, options]);
    return { code: 0, stdout: JSON.stringify([{ number: 4, title: "Four", mergeCommit: { oid: "m4" } }, { number: 3, title: "Three", mergeCommit: null }, { number: 2, title: "Two" }]), stderr: "" };
  } };
  expect(await FORGE.github.mergedPRs(ID, INFO.github)).toEqual([{ number: 4, oid: "m4", title: "Four" }]);
  expect(runs).toEqual([["gh", ["pr", "list", "-R", "github.com/own/shop", "--state", "merged", "--limit", "100", "--json", "number,title,mergeCommit"], { cwd: "/r/shop", on: "box", timeout: 30000 }]]);
});

test("mergedPRs: GitLab's is empty, and asks nothing", async () => {
  const runs = world("https://gitlab.com/grp/shop");
  expect([await FORGE.gitlab.mergedPRs(ID, INFO.gitlab), runs]).toEqual([[], []]);
});
