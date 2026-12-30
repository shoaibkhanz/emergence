// What a ticket that reviews is about, as commits: a pull request's (or a GitLab merge request's) newest one, or a branch's.
// It only reads. A pull request's commits are fetched when they aren't here, and no branch of yours is made or moved.
import { exec } from "herdr";
import * as github from "./github.js";
import * as gitlab from "./gitlab.js";
import { git, holds } from "./git.js";
import { READ, SAFE, defaultBase } from "./git-read.js";
import { remoteWeb } from "./web-url.js";

const FORGES = { github: { api: github, ref: (n) => `refs/pull/${n}/head` }, gitlab: { api: gitlab, ref: (n) => `refs/merge-requests/${n}/head` } };
const FETCH = 300_000; // ms
const PULL = [[/^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/, "github"], [/^https:\/\/([^/]+)\/(.+?)\/-\/merge_requests\/(\d+)/, "gitlab"]];

/** The pull request a link is to: { forge, at: "host/owner/name", n }, or null. */
export function pullIn(url) {
  const [re, forge] = PULL.find(([re]) => re.test(url ?? "")) ?? [], m = re?.exec(url);
  return m ? { forge, at: `${m[1]}/${m[2]}`, n: Number(m[3]) } : null;
}
/** How to ask about a ticket's pull request, and to post to it: { api (github.js or gitlab.js), id, info, n }. Throws when it isn't this repository's. */
export async function forgeOf(t) {
  const { forge, at, n } = pullIn(t.pull), { api } = FORGES[forge], id = { repo: t.repo, machine: null }, info = await api.repoInfo(id), here = info.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (here.toLowerCase() !== at.toLowerCase()) throw new Error(`That pull request is in ${at}, and this repository is ${here}.`);
  return { api, id, info, n, ref: FORGES[forge].ref(n) };
}

const has = async (repo, oid) => (await exec("git", [...READ, "-C", repo, "cat-file", "-e", `${oid}^{commit}`])).code === 0;
const both = async (repo, a, b) => (await git(repo, ["merge-base", a, b])).trim();

async function aimAtPull(t) {
  const { api, id, info, n, ref } = await forgeOf(t), [pr, talk, health] = await Promise.all([api.viewPR(id, info, n), api.threads(id, info, n), api.prHealth(id, info, n)]);
  const remotes = [...new Set((await git(t.repo, ["remote"])).split("\n").filter(Boolean))];
  const urls = await Promise.all(remotes.map((r) => git(t.repo, ["remote", "get-url", r]))), remote = remotes[urls.findIndex((u) => remoteWeb(u)?.nwo.toLowerCase() === info.nwo.toLowerCase())] ?? "origin";
  const base = `refs/heads/${pr.baseRefName}`, tip = (await git(t.repo, ["ls-remote", remote, base], SAFE, { timeout: FETCH })).split("\t")[0];
  if (!tip) throw new Error(`Couldn't find the branch ${pr.baseRefName} it goes into.`);
  if (!(await has(t.repo, pr.headRefOid)) || !(await has(t.repo, tip))) await git(t.repo, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", remote, ref, base], SAFE, { timeout: FETCH });
  return { type: "aimed", head: pr.headRefOid, base: await both(t.repo, tip, pr.headRefOid), title: pr.title, by: pr.author?.login ?? null, body: talk.talk.find((x) => x.kind === "body")?.body?.trim() || null, ci: health.oid === pr.headRefOid ? health.checks : null };
}
// A branch: what it changed since it left the main one. On the main one itself, nothing changed: it's about the code.
async function aimAtBranch(t) {
  const head = (await git(t.repo, ["rev-parse", "--verify", `refs/heads/${t.start}^{commit}`])).trim(), main = await defaultBase((args) => exec("git", [...READ, "-C", t.repo, ...args]));
  return { type: "aimed", head, base: main && !await holds(t.repo, head, main.oid) ? await both(t.repo, main.oid, head) : null };
}
/** The event that says which commits it's about. Throws, in words, when they can't be had. */
export const aim = (t) => (t.pull ? aimAtPull(t) : aimAtBranch(t));
