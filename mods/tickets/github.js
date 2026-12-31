// GitHub through `gh`. Every function takes the repo identity { repo, machine } (repo: the git toplevel, where gh runs)
// and throws Error(gh's message) on failure. All but repoInfo also take what repoInfo gave (info), and put its host
// and repository in their command, so gh takes neither from the folder. gitlab.js exports the same functions. Source of truth: shared/; copies are made by
// scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { exec } from "herdr";
import { webHost, webUrl, commitPath, pullPath } from "./web-url.js";
import { githubChecks } from "./health.js";

async function run(id, args, timeout) {
  const r = await exec("gh", args, { cwd: id.repo, on: id.machine, timeout });
  if (r.code !== 0) throw Object.assign(new Error((r.stderr || r.stdout).trim().split("\n").pop() || `gh exited ${r.code}`), { said: r.stdout });
  return r.stdout;
}
// The host and repository a lookup loaded, for a command. It throws unless the address is exactly
// http(s)://host/owner/name (web-url.js webHost). Only repoInfo runs gh without it.
function named(info) {
  const host = webHost(info?.url, info?.nwo), [owner, name, more] = host ? info.nwo.split("/") : [];
  if (!host || more !== undefined) throw new Error(`Nothing was read or sent: PR review needs an address like https://host/owner/name, with no port or subfolder. This repository's is ${info?.url ?? "missing"}.`);
  return { host, owner, name, repo: `repos/${owner}/${name}` };
}
// `gh pr <verb> -R host/owner/name …`
const pulls = async (id, info, verb, rest, timeout) => { const p = named(info); return run(id, ["pr", verb, "-R", `${p.host}/${p.owner}/${p.name}`, ...rest], timeout); };
// `gh api --hostname host …`: rest(p) gives the endpoint, under p.repo, and its fields.
const api = async (id, info, rest, timeout) => { const p = named(info); return run(id, ["api", "--hostname", p.host, ...rest(p)], timeout); };
const json = async (out) => JSON.parse(await out);
// -f sends strings, -F numbers/booleans.
const fields = (o) => Object.entries(o).flatMap(([k, v]) => [typeof v === "string" ? "-f" : "-F", `${k}=${v}`]);

// { nwo: "owner/name", url: its web address, defaultBranch } — throws when the repo has no GitHub remote.
export async function repoInfo(id) {
  const r = JSON.parse(await run(id, ["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"], 30000));
  return { nwo: r.nameWithOwner, url: r.url, defaultBranch: r.defaultBranchRef?.name || null };
}

const PR_FIELDS = "number,title,state,isDraft,author,additions,deletions,updatedAt,headRefName,baseRefName,headRefOid,isCrossRepository";
// timeout: Herdr's limit in ms, if any.
export function listPRs(id, info, state, search, timeout) {
  return json(pulls(id, info, "list", ["--state", state, "--limit", "100", ...(search ? ["--search", search] : []), "--json", PR_FIELDS], timeout));
}
export const viewPR = (id, info, number) => json(pulls(id, info, "view", [String(number), "--json", PR_FIELDS]));
// { oid: the head they're for, checks (health githubChecks), conflicts: whether GitHub says it conflicts with its base; null
// while it doesn't know: after its base moved, the first question only makes it work that out }.
export async function prHealth(id, info, number) {
  const r = await json(pulls(id, info, "view", [String(number), "--json", "headRefOid,mergeable,statusCheckRollup"], 30000));
  return { oid: r.headRefOid ?? null, checks: githubChecks(r.statusCheckRollup), conflicts: r.mergeable === "UNKNOWN" ? null : r.mergeable === "CONFLICTING" };
}
// The 100 last merged, each as { number, oid: the commit it was merged as, title }. One without that commit is left out.
export const mergedPRs = async (id, info) => (await json(pulls(id, info, "list", ["--state", "merged", "--limit", "100", "--json", "number,title,mergeCommit"], 30000)))
  .flatMap((p) => (p.mergeCommit?.oid ? [{ number: p.number, oid: p.mergeCommit.oid, title: p.title }] : []));
// A commit's page, or null (web-url.js webUrl). Nothing is run.
export const commitUrl = (info, oid) => webUrl(info, commitPath("github", oid));

export const prUrl = (info, number) => webUrl(info, pullPath("github", number));

export const prDiff = (id, info, number) => pulls(id, info, "diff", [String(number)], 120000);
// Oldest first: [{ oid, headline, author, at }].
export const prCommits = async (id, info, number) => (await json(pulls(id, info, "view", [String(number), "--json", "commits"]))).commits
  .map((c) => ({ oid: c.oid, headline: c.messageHeadline, author: c.authors?.[0]?.login || c.authors?.[0]?.name || "", at: c.committedDate }));
// One commit's own changes, as a unified diff (it need not be fetched locally).
export const commitDiff = (id, info, oid) => api(id, info, (p) => ["-H", "Accept: application/vnd.github.diff", `${p.repo}/commits/${oid}`], 120000);
// How head moved on from base: { status ("ahead" when base is an ancestor), files: [{ path, oldPath, patch }] } (patch
// null for a file too big to show). gitlab.js has none: its threads carry no commit to start from.
export const compare = (id, info, base, head) => json(api(id, info, (p) => [`${p.repo}/compare/${base}...${head}`,
  "--jq", "{status, files: [.files[]? | {path: .filename, oldPath: (.previous_filename // .filename), patch}]}"]));
// A file's text at a ref (a commit or branch).
export const fileAt = (id, info, path, ref) =>
  api(id, info, (p) => ["-H", "Accept: application/vnd.github.raw", `${p.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`], 120000);

const PAGE = "pageInfo{hasNextPage endCursor}";
const COMMENT = "id databaseId body author{login} createdAt viewerCanDelete viewerCanUpdate isMinimized minimizedReason";
// shortcut: the first 100 comments of one thread, page those too if a thread ever has more.
const THREADS = `query($owner:String!,$name:String!,$number:Int!,$talk:String,$reviews:String,$threads:String){repository(owner:$owner,name:$name){pullRequest(number:$number){
  headRefOid body createdAt author{login}
  comments(first:100,after:$talk){${PAGE} nodes{${COMMENT}}}
  reviews(first:100,after:$reviews){${PAGE} nodes{id body state author{login} submittedAt isMinimized minimizedReason}}
  reviewThreads(first:100,after:$threads){${PAGE} nodes{id isResolved isOutdated subjectType path line startLine originalLine originalStartLine diffSide
  comments(first:100){nodes{${COMMENT} state diffHunk originalCommit{oid}}}}}}}}`;
const LISTS = [["comments", "talk"], ["reviews", "reviews"], ["reviewThreads", "threads"]]; // each, and the name of its page in the query

// { headOid, pages: how many calls it took, threads: [{ id, isResolved, isOutdated, subjectType ("FILE": on the whole file), path, line, startLine, originalLine,
//   originalStartLine, diffSide, comments: [{ ..., state ("PENDING": not submitted), diffHunk, originalCommit: { oid } }] }]
//   (line null once outdated; original*: where it was written),
//   talk: the conversation, oldest first: the description, PR comments, and reviews with a verdict or a note —
//   [{ id, kind: "body" | "comment" | "review", author, at, body, state?, databaseId?, viewerCanUpdate?, viewerCanDelete?, isMinimized?, minimizedReason? }] }
export async function threads(id, info, number) {
  const all = Object.fromEntries(LISTS.map(([list]) => [list, new Map()])), after = {}; // by ID: a list that's done can be read again with the others
  let pr, more, pages = 0;
  do {
    pages++;
    pr = (await json(api(id, info, ({ owner, name }) => ["graphql", ...fields({ query: THREADS, owner, name, number, ...after })]))).data.repository.pullRequest;
    more = false;
    for (const [list, page] of LISTS) {
      for (const node of pr[list].nodes) all[list].set(node.id, node);
      const { hasNextPage, endCursor } = pr[list].pageInfo ?? {};
      more ||= Boolean(hasNextPage && endCursor && endCursor !== after[page]);
      if (endCursor) after[page] = endCursor;
    }
  } while (more);
  const [comments, reviews, found] = LISTS.map(([list]) => [...all[list].values()]);
  const talk = [
    { id: "body", kind: "body", author: pr.author?.login, at: pr.createdAt, body: pr.body },
    ...comments.map((c) => ({ ...c, kind: "comment", author: c.author?.login, at: c.createdAt })),
    ...reviews.filter((r) => r.state !== "PENDING" && (r.body || r.state !== "COMMENTED")).map((r) => ({ id: r.id, kind: "review", author: r.author?.login, at: r.submittedAt, body: r.body, state: r.state, isMinimized: r.isMinimized, minimizedReason: r.minimizedReason })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { headOid: pr.headRefOid, pages, threads: found.map((t) => ({ ...t, comments: t.comments.nodes })), talk };
}

// A comment on the pull request itself, not on a line.
export const postComment = (id, info, number, body) => json(api(id, info, (p) => ["-X", "POST", `${p.repo}/issues/${number}/comments`, ...fields({ body })]));

// payload: { body, commit_id, path, line, side, start_line?, start_side? } (anchor and old_path are GitLab's)
export const createComment = (id, info, number, { anchor, old_path, ...payload }) =>
  json(api(id, info, (p) => ["-X", "POST", `${p.repo}/pulls/${number}/comments`, ...fields(payload)])).catch((e) => { throw refused(e); });
// A whole review at once, about commit `head`: how is "changes" | "approved" | "comment", comments [{ path, line, body }] on
// lines the change shows. Throws with `refused` when GitHub turned it down, so nothing was posted.
const EVENT = { changes: "REQUEST_CHANGES", approved: "APPROVE", comment: "COMMENT" };
// GitHub's own reasons are in what it answered; gh's last line only has the number.
function refused(e) {
  let why = [];
  try { why = [JSON.parse(e.said).errors ?? []].flat().map((x) => x?.message ?? x).filter((x) => typeof x === "string"); } catch { /* it gave none */ }
  const no = /HTTP 4\d\d/.test(e.message);
  if (why.some((x) => x.includes("one pending review"))) why = ["you've started a review here and haven't submitted it. Submit or discard it on GitHub, then send this again."];
  return Object.assign(no && why.length ? new Error(`GitHub turned it down: ${why.join(". ")}`) : e, { refused: no });
}
export async function submitReview(id, info, number, { head, how, body, comments }) {
  const words = body || (how === "approved" ? "" : "See the comments on the lines."); // GitHub wants some for these
  const lines = comments.flatMap((c) => ["-f", `comments[][path]=${c.path}`, "-F", `comments[][line]=${c.line}`, "-f", "comments[][side]=RIGHT", "-f", `comments[][body]=${c.body}`]);
  try { return JSON.parse(await api(id, info, (p) => ["-X", "POST", `${p.repo}/pulls/${number}/reviews`, ...fields({ commit_id: head, event: EVENT[how], ...(words && { body: words }) }), ...lines], 60000)); } catch (e) { throw refused(e); }
}
// The open pull request that takes `branch` into `base`, both in this repository: its number. It's made when there's none.
export async function openPR(id, info, { branch, base, title, body }) {
  const all = await json(api(id, info, (p) => ["-X", "GET", `${p.repo}/pulls`, ...fields({ head: `${p.owner}:${branch}`, base, state: "open" })], 60000)), there = all.find((p) => p.head?.ref === branch);
  try { return (there ?? await json(api(id, info, (p) => ["-X", "POST", `${p.repo}/pulls`, ...fields({ head: branch, base, title, body })], 60000))).number; } catch (e) { throw refused(e); }
}
export const reply = (id, info, number, commentId, body) =>
  json(api(id, info, (p) => ["-X", "POST", `${p.repo}/pulls/${number}/comments/${commentId}/replies`, ...fields({ body })])).catch((e) => { throw refused(e); });
// where: "pulls" for a review comment (on a line), "issues" for one on the PR itself.
export const editComment = (id, info, commentId, body, where = "pulls") =>
  json(api(id, info, (p) => ["-X", "PATCH", `${p.repo}/${where}/comments/${commentId}`, ...fields({ body })]));
export const deleteComment = (id, info, commentId, where = "pulls") =>
  api(id, info, (p) => ["-X", "DELETE", `${p.repo}/${where}/comments/${commentId}`]);

// A thread's id is all GitHub takes here, so only its host can be named.
const RESOLVE = (verb) => `mutation($id:ID!){${verb}(input:{threadId:$id}){thread{id isResolved}}}`;
export const resolveThread = (id, threadId, info) => api(id, info, () => ["graphql", ...fields({ query: RESOLVE("resolveReviewThread"), id: threadId })]);
export const unresolveThread = (id, threadId, info) => api(id, info, () => ["graphql", ...fields({ query: RESOLVE("unresolveReviewThread"), id: threadId })]);
