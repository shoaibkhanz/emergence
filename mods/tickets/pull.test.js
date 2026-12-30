// Approve to a pull request, over real Git and a repository to push to, with a stand-in for gh: what's sent, and what stops it.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
const { mergeIn, sendBackToFix, standing } = await import("./merge.js");
const { askPull, fetchBase, openPull, pullWords, toPull } = await import("./pull.js");
const { approvedFoot } = await import("./approved.js");
const { addEvent, createTicket, readTicket } = await import("./store.js");

let root, repo, place, server, env, prs, posts, fail;
const sh = (cwd, ...args) => { const r = Bun.spawnSync(args, { cwd, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const git = (cwd, ...args) => sh(cwd, "git", ...args);
const commit = (cwd, name, text) => { writeFileSync(join(cwd, name), text); git(cwd, "add", name); git(cwd, "commit", "-q", "-m", name); return git(cwd, "rev-parse", "HEAD"); };
const there = (branch) => { try { return git(server, "rev-parse", "--verify", `refs/heads/${branch}`); } catch { return null; } };
const field = (args, k) => args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
function gh(args) {
  const ok = (x) => ({ code: 0, stdout: JSON.stringify(x), stderr: "" });
  if (args[0] === "repo") return ok({ nameWithOwner: "acme/api", url: "https://github.example/acme/api", defaultBranchRef: { name: "main" } });
  if (args[0] === "pr") { const p = prs.find((x) => x.number === Number(args[4])); return ok({ ...p, headRefOid: there(p.head.ref), mergeable: p.clash ? "CONFLICTING" : "MERGEABLE", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] }); }
  if (args.includes("GET")) return ok(prs.filter((p) => p.state === "OPEN"));
  posts.push(args); if (fail === "refused") return { code: 1, stdout: JSON.stringify({ errors: [{ message: "No commits between main and x" }] }), stderr: "gh: Validation Failed (HTTP 422)" };
  prs.push({ number: 40 + prs.length + 1, state: "OPEN", head: { ref: field(args, "head") } });
  return fail === "lost" ? { code: 1, stdout: "", stderr: "timed out" } : ok(prs.at(-1));
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "pull-"))); repo = join(root, "api"); place = join(root, "wt"); server = join(root, "server.git"); mkdirSync(repo); prs = []; posts = []; fail = null;
  env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; // never the hook's GIT_DIR
  writeFileSync(join(root, ".gitconfig"), "[user]\n\tname = t\n\temail = t@t\n[push]\n\tfollowTags = true\n"); git(root, "init", "-q", "--bare", "-b", "main", server); git(repo, "init", "-q", "-b", "main"); commit(repo, "a.txt", "one\n");
  git(repo, "remote", "add", "origin", server); git(repo, "push", "-q", "-u", "origin", "main");
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => join(root, "app"), checking: () => false, readTextFile: async (p) => read(p), writeTextFile: async (p, text, was) => { if (read(p) !== was) throw new Error("changed"); writeFileSync(p, text); },
    exec: async (cmd, args) => { if (cmd === "gh") return gh(args); if (cmd === "glab") return { code: 1, stdout: "", stderr: "no known GitLab host" }; const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const APP = "bun e2e /Users/me/x", want = [{ what: "In the app", cmd: APP, app: true }, { what: "It reads well" }];
const add = (e) => addEvent("T1", e);
const pass = async (n, head) => { await add({ type: "handin", n, head }); await add({ type: "reviewed", n, head, problems: [] }); await add({ type: "tried", n: null, cmd: APP, on: head, got: "passed" }); return add({ type: "approved", n: null, head }); };
async function approved() {
  await createTicket({ title: "Add limits", repo, from: "main", asked: "See https://acme.atlassian.net/browse/PAY-2", h: "codex", rev: "claude" });
  git(repo, "worktree", "add", "-q", "-b", "ticket/t1", place, "main"); await add({ type: "opened", path: place, branch: "ticket/t1", base: git(repo, "rev-parse", "main") });
  await add({ type: "spec", what: "A limit for each key.", out: ["A page for it"] }); const t = await add({ type: "plan", parts: [{ name: "A", asked: "a" }], want }); await add({ type: "started", plan: t.hold });
  return pass(1, commit(place, "b.txt", "new\n"));
}
const says = async (t, pull = null) => toPull(t, await standing(t), pull);
const open = async (t, words = pullWords(t)) => openPull(t, await standing(t), words);

test("its checked commit goes to its own branch there, and one pull request is opened, however often you press", async () => {
  const t = await approved(); git(repo, "tag", "-a", "mine", "-m", "x"); expect(await says(t)).toMatchObject({ ready: true, act: "open" }); commit(place, "later.txt", "not checked\n");
  const done = await open(t); expect([there("ticket/t1"), done.pull, done.pushed, done.stage]).toEqual([t.head, "https://github.example/acme/api/pull/41", t.head, "merge"]);
  await open(t); expect(posts).toHaveLength(1); expect(["title", "head", "base"].map((k) => field(posts[0], k))).toEqual(["Add limits", "ticket/t1", "main"]);
  expect(git(server, "tag")).toBe(""); await expect(mergeIn(done)).rejects.toThrow("remote"); // and never behind the server's back
});
test("what it says: what was wanted, the ticket, what was checked; no command, and no line that is one there", async () => {
  const t = await approved(), words = pullWords(t);
  expect(words).toBe("A limit for each key.\n\nTicket: [Jira PAY-2](https://acme.atlassian.net/browse/PAY-2)\n\nChecked before this was opened:\n- In the app: passed\n- It reads well: not checked\n\nLeft out:\n- A page for it");
  await open(t, "Mine\n/merge"); expect(field(posts[0], "body")).toBe("Mine\n\\/merge");
});
test("someone else's commits on that branch are never overwritten, and a hook of yours that says no is heard", async () => {
  const t = await approved(); git(repo, "branch", "theirs", "main"); git(repo, "checkout", "-q", "theirs"); const theirs = commit(repo, "c.txt", "x"); git(repo, "push", "-q", "origin", "theirs:ticket/t1"); git(repo, "checkout", "-q", "main");
  await expect(open(t)).rejects.toThrow("nothing was sent"); expect([there("ticket/t1"), posts]).toEqual([theirs, []]); git(server, "update-ref", "-d", "refs/heads/ticket/t1");
  writeFileSync(join(repo, ".git/hooks/pre-push"), "#!/bin/sh\necho '2 tests failed' >&2\nexit 1\n", { mode: 0o755 }); await expect(open(t)).rejects.toThrow("2 tests failed"); expect([there("ticket/t1"), posts]).toEqual([null, []]);
});
test("turned down, or no answer: it says why, and pressing again finds the one that was made", async () => {
  const t = await approved(); fail = "refused"; await expect(open(t)).rejects.toThrow("No commits between"); fail = "lost"; await expect(open(t)).rejects.toThrow("won't make a second"); expect((await readTicket("T1")).pull).toBe(null);
  fail = null; expect((await open(t)).pull).toContain("/pull/41"); expect(prs).toHaveLength(1);
});
test("sent back in another window, a fork, or a main that isn't there yet: nothing is sent", async () => {
  const t = await approved(); git(repo, "remote", "set-url", "--push", "origin", "https://github.example/me/api.git"); await expect(open(t)).rejects.toThrow("fork"); git(repo, "remote", "set-url", "--push", "origin", server);
  await add({ type: "back", n: null, text: "Not yet" }); await expect(open(t)).rejects.toThrow("hasn't been approved"); expect(there("ticket/t1")).toBe(null);
  git(repo, "update-ref", "-d", "refs/remotes/origin/main"); expect((await says(t)).why).toContain("isn't on origin yet"); expect((await says(t)).ready).toBe(undefined);
});
test("commits of yours that aren't there yet would go along, so they're counted", async () => {
  commit(repo, "mine.txt", "x"); const t = await approved(); expect((await standing(t)).extra).toBe(1); git(repo, "push", "-q", "origin", "main"); expect((await standing(t)).extra).toBe(0);
});
test("open: its checks there are told; a conflict goes back to the agent with the server's main; new work is sent to the same one", async () => {
  let t = await open(await approved()); expect(await says(t, await askPull(t))).toEqual({ why: "Pull request 41 is open. Its checks failed there" }); prs[0].clash = true; expect(await says(t, await askPull(t))).toMatchObject({ act: "fix", why: "Pull request 41 conflicts with main" }); prs[0].clash = false;
  git(repo, "worktree", "add", "-q", "--detach", join(root, "o"), "main"); const newer = commit(join(root, "o"), "theirs.txt", "x"); git(join(root, "o"), "push", "-q", server, "HEAD:main");
  const f = await standing(t); await fetchBase(t, f.server); expect((await standing(t)).tip).toBe(newer); await sendBackToFix(t, "origin/main"); expect((await readTicket("T1")).parts[1].asked).toContain("`git merge origin/main`");
  t = await pass(2, commit(place, "b.txt", "newer\n")); expect(await says(t, await askPull(t))).toMatchObject({ act: "send" }); t = await open(t); expect([there("ticket/t1"), t.pull, posts.length]).toEqual([t.head, "https://github.example/acme/api/pull/41", 1]);
});
test("merged there, the ticket is done by itself; not when newer work hadn't been sent. Closed there, you can open another", async () => {
  let t = await open(await approved()); const look = async () => { const view = { ...approvedFoot, asked: {}, tickets: [await readTicket("T1")] }; return (await view.stand()).T1; };
  prs[0].state = "CLOSED"; expect(await says(t, (await look()).pull)).toMatchObject({ act: "open", label: "Open another…" }); prs[0].state = "MERGED";
  await add({ type: "back", n: null, text: "One more" }); t = await pass(2, commit(place, "b.txt", "newer\n")); expect(await says(t, (await look()).pull)).toMatchObject({ act: "open" }); expect((await readTicket("T1")).merged).toBe(null);
  t = await open(t); expect(t.pull).toContain("/pull/42"); prs[1].state = "MERGED"; await look(); expect((await readTicket("T1")).merged).toMatchObject({ there: true });
});
