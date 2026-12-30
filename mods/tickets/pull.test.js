// Approve to a pull request, over real Git and a repository to push to, with a stand-in for gh: what's sent, and what stops it.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
setDefaultTimeout(60_000); // real Git, slow when every suite runs at once; one cut off would go on into the next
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
  if (args[0] === "pr") { const p = prs.find((x) => x.number === Number(args[4])); return ok({ ...p, baseRefName: p.base ?? "main", headRefOid: p.oid ?? there(p.head.ref), mergeable: p.unsure ? "UNKNOWN" : p.clash ? "CONFLICTING" : "MERGEABLE", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] }); }
  if (args.includes("GET")) return ok(prs.filter((p) => p.state === "OPEN"));
  posts.push(args); if (fail === "refused") return { code: 1, stdout: JSON.stringify({ errors: [{ message: "No commits between main and x" }] }), stderr: "gh: Validation Failed (HTTP 422)" };
  prs.push({ number: 40 + prs.length + 1, state: "OPEN", head: { ref: field(args, "head") } });
  return fail === "lost" ? { code: 1, stdout: "", stderr: "timed out" } : ok(prs.at(-1));
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "pull-"))); repo = join(root, "api"); place = join(root, "wt"); server = join(root, "hosts/github.example/acme/api.git"); mkdirSync(repo); mkdirSync(server, { recursive: true }); prs = []; posts = []; fail = null;
  env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; // never the hook's GIT_DIR
  writeFileSync(join(root, "ssh"), `#!/bin/sh\nh=${"$"}{1#*@}; [ "$h" = down.example ] && { echo "Permission denied (publickey)." >&2; exit 255; }\n[ "$h" = work ] && h=github.example\ncd "${root}/hosts/$h" && eval "$2"\n`, { mode: 0o755 });
  writeFileSync(join(root, ".gitconfig"), `[user]\n\tname = t\n\temail = t@t\n[push]\n\tfollowTags = true\n[core]\n\tsshCommand = ${root}/ssh\n[ssh]\n\tvariant = simple\n`); git(root, "init", "-q", "--bare", "-b", "main", server); git(repo, "init", "-q", "-b", "main"); commit(repo, "a.txt", "one\n");
  git(repo, "remote", "add", "origin", "git@github.example:acme/api.git"); git(repo, "push", "-q", "-u", "origin", "main");
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => join(root, "app"), checking: () => false, readTextFile: async (p) => read(p), writeTextFile: async (p, text, was) => { if (read(p) !== was) throw new Error("changed"); writeFileSync(p, text); },
    exec: async (cmd, args) => { if (cmd === "gh") return gh(args); if (cmd === "ssh") return { code: 0, stdout: `user git\nhostname ${args[1] === "work" ? "github.example" : args[1]}\n`, stderr: "" }; if (cmd === "glab") return { code: 1, stdout: "", stderr: "no known GitLab host" }; const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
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
  const t = await approved(); git(repo, "remote", "set-url", "--push", "origin", "https://github.example/me/api.git"); await expect(open(t)).rejects.toThrow("fork"); git(repo, "remote", "set-url", "--push", "origin", "git@work:acme/api.git"); // an ssh name of yours for the same place
  await add({ type: "back", n: null, text: "Not yet" }); await expect(open(t)).rejects.toThrow("hasn't been approved"); expect(there("ticket/t1")).toBe(null);
  git(repo, "update-ref", "-d", "refs/remotes/origin/main"); expect((await says(t)).why).toContain("isn't on origin yet"); expect((await says(t)).ready).toBe(undefined);
});
test("commits of yours that aren't there yet would go along, so they're counted", async () => {
  commit(repo, "mine.txt", "x"); const t = await approved(); expect((await standing(t)).extra).toBe(1); git(repo, "push", "-q", "origin", "main"); expect((await standing(t)).extra).toBe(0);
});
test("open: its checks there are told; a conflict goes back to the agent with the server's main; new work is sent to the same one", async () => {
  let t = await open(await approved()); expect(await says(t, await askPull(t, await standing(t)))).toEqual({ why: "Pull request 41 is open. Its checks failed there" }); prs[0].clash = true; expect(await says(t, await askPull(t, await standing(t)))).toMatchObject({ act: "fix", why: "Pull request 41 conflicts with main" }); prs[0].clash = false;
  git(repo, "worktree", "add", "-q", "--detach", join(root, "o"), "main"); const newer = commit(join(root, "o"), "theirs.txt", "x"); git(join(root, "o"), "push", "-q", server, "HEAD:main");
  const f = await standing(t); await fetchBase(t, f.server); expect((await standing(t)).tip).toBe(newer); await sendBackToFix(t, "origin/main"); expect((await readTicket("T1")).parts[1].asked).toContain("`git merge origin/main`");
  t = await pass(2, commit(place, "b.txt", "newer\n")); expect(await says(t, await askPull(t, await standing(t)))).toMatchObject({ act: "send" }); t = await open(t); expect([there("ticket/t1"), t.pull, posts.length]).toEqual([t.head, "https://github.example/acme/api/pull/41", 1]);
});
test("merged there, the ticket is done by itself; not when newer work hadn't been sent. Closed there, you can open another", async () => {
  let t = await open(await approved()); const { kept } = sharing(), look = async () => { const x = await readTicket("T1"); kept["tickets.pulls"] = {}; await askAbout(x); return { ...approvedFoot, tickets: [x] }.stand().then((f) => f.T1); };
  prs[0].state = "CLOSED"; expect(await says(t, (await look()).pull)).toMatchObject({ act: "open", label: "Open another…" }); prs[0].state = "MERGED";
  await add({ type: "back", n: null, text: "One more" }); t = await pass(2, commit(place, "b.txt", "newer\n")); prs[0].oid = git(place, "rev-parse", "HEAD^"); git(server, "update-ref", "refs/pull/41/head", prs[0].oid); expect(await says(t, (await look()).pull)).toMatchObject({ act: "open", why: "Pull request 41 was merged without the newest work" }); expect((await readTicket("T1")).merged).toBe(null);
  t = await open(t); expect(t.pull).toContain("/pull/42"); prs[1].state = "MERGED"; await look(); expect((await readTicket("T1")).merged).toMatchObject({ there: true });
});
test("new work goes only to the one that's open: with another base there, or merged meanwhile, no second one is made", async () => {
  await open(await approved()); await add({ type: "back", n: null, text: "More" }); const t = await pass(2, commit(place, "b.txt", "newer\n")); prs[0].base = "develop"; await openPull(t, await standing(t), null); expect([posts.length, there("ticket/t1")]).toEqual([1, t.head]);
  prs[0].state = "MERGED"; await expect(openPull(t, await standing(t), null)).rejects.toThrow("merged meanwhile"); const look = await askPull(t, await standing(t)); expect(await says(t, look)).toMatchObject({ act: "open", why: "Pull request 41 was merged into develop, not main" }); expect(posts).toHaveLength(1);
});
test("a branch there that isn't the ticket's isn't moved, not even forward, nor the one it goes into", async () => {
  git(repo, "push", "-q", "origin", "main:ticket/t1"); const was = there("ticket/t1"); commit(repo, "c.txt", "c"); git(repo, "push", "-q", "origin", "main"); const t = await approved(); await expect(open(t)).rejects.toThrow("aren't this ticket's"); expect(there("ticket/t1")).toBe(was);
  const f = await standing(t); await expect(openPull(t, { ...f, server: { ...f.server, base: "ticket/t1" } }, "x")).rejects.toThrow("Rename it"); expect(posts).toEqual([]);
});
test("a place that isn't where its pull requests go: nothing is sent, on another host with the same name, or one that can't be told", async () => {
  const t = await approved(); for (const url of ["git@gitlab.example:acme/api.git", "http://me:s3cret@github.example/acme/api.git", server, "git@github.example:acme/other.git"]) { git(repo, "remote", "set-url", "--push", "origin", url); await expect(open(t)).rejects.toThrow(/^Nothing was sent\.(?!.*s3cret)/); } expect(there("ticket/t1")).toBe(null);
});
test("merged there with a commit its server added on top: it's done", async () => {
  await open(await approved()); git(repo, "fetch", "-q", "origin", "ticket/t1"); git(repo, "worktree", "add", "-q", "--detach", join(root, "o"), "FETCH_HEAD"); commit(join(root, "o"), "main.txt", "x"); git(join(root, "o"), "push", "-q", "origin", "HEAD:refs/pull/41/head"); prs[0].oid = git(join(root, "o"), "rev-parse", "HEAD"); prs[0].state = "MERGED";
  sharing(); await askAbout(await readTicket("T1")); expect((await readTicket("T1")).merged).toMatchObject({ there: true });
});
test("what went wrong is said: ssh turned you down, or the server did", async () => {
  const t = await approved(), f = await standing(t); writeFileSync(join(server, "hooks/pre-receive"), "#!/bin/sh\necho 'Push cannot contain secrets: b.txt:1' >&2\nexit 1\n", { mode: 0o755 }); await expect(open(t)).rejects.toThrow("secrets: b.txt:1");
  git(repo, "remote", "set-url", "origin", "git@down.example:acme/api.git"); await expect(fetchBase(t, f.server)).rejects.toThrow("Permission denied");
});

test("a pull request whose checks failed there waits for you, with the board closed too: asked once a minute, and still known when the server can't be reached", async () => {
  const { pullSaid } = await import("./pull.js"), { Worker, yoursNow } = await import("./worker.js"), was = stand.herdr, kept = {}; let asks = 0, down = false;
  const t = await open(await approved()), says = () => yoursNow(t).map((m) => m.says), at = (ms) => { kept["tickets.pulls"].T1.at -= ms; };
  stand.herdr = { ...was, shared: (k) => kept[k], setShared: (k, v) => { kept[k] = v; }, panes: () => [], terminals: () => [], exec: async (cmd, args, o) => { if (args[0] === "pr") { asks++; if (down) return { code: 1, stdout: "", stderr: "no network" }; } return was.exec(cmd, args, o); } };
  const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(10); }, worker = Object.assign(Object.create(Worker.prototype), { asked: {}, busy: new Set(["T1"]), quiet: {} });
  expect(says()).toEqual([]); await worker.look(); await until(() => pullSaid(t)); await worker.look();
  expect([says(), kept["tickets.yours"]]).toEqual([["Fix its pull request: its checks failed"], 1]);
  const { askAbout, whereNow } = await import("./pull.js"), before = asks; await askAbout(t); expect(asks).toBe(before);
  down = true; at(61_000); await askAbout(t); expect((await whereNow(t)).pull.error).toBeTruthy(); expect(asks).toBeGreaterThan(before); expect(says()).toEqual(["Fix its pull request: its checks failed"]);
  expect(pullSaid({ ...t, pushed: "new", head: "new" })).toBe(null); // what was said is about the commits it had then
  stand.herdr = was;
});

test("a server that doesn't know yet whether it conflicts is asked again soon, and the last answer holds until then", async () => {
  const { askAbout, pullSaid } = await import("./pull.js"), was = stand.herdr, kept = {}, wait = (ms) => { kept["tickets.pulls"].T1.at -= ms; };
  stand.herdr = { ...was, shared: (k) => kept[k], setShared: (k, v) => { kept[k] = v; } };
  const t = await open(await approved()), ask = async (now, ms = 61_000) => { Object.assign(prs[0], now); if (kept["tickets.pulls"]) wait(ms); await askAbout(t); return pullSaid(t).conflicts; };
  expect(await ask({ clash: true, unsure: true })).toBe(false);
  expect([await ask({ unsure: false }, 9_000), await ask({}, 2_000)]).toEqual([false, true]);
  expect([await ask({ unsure: true, clash: false }), await ask({ unsure: false }, 11_000)]).toEqual([true, false]);
  await ask({ state: "CLOSED", unsure: true }); wait(11_000); const { at } = kept["tickets.pulls"].T1; await askAbout(t); expect(kept["tickets.pulls"].T1.at).toBe(at); // one that's closed never knows: not asked again and again
  stand.herdr = was;
});

// The app-wide values, for one test; each ask of the server's checks is counted.
const sharing = (exec = (was, ...a) => was(...a)) => { const was = stand.herdr, kept = {}, seen = { kept, asks: 0, busy: 0 }; stand.herdr = { ...was, shared: (k) => kept[k], setShared: (k, v) => { kept[k] = v; }, panes: () => [], terminals: () => [], exec: async (cmd, args, o) => { if (args.at(-1) === "headRefOid,mergeable,statusCheckRollup") seen.asks++; seen.busy++; try { return await exec(was.exec, cmd, args, o); } finally { seen.busy--; } } }; return seen; };
const { askAbout, pullSaid, whereNow } = await import("./pull.js"), { Worker, yoursNow } = await import("./worker.js"), red = (t) => yoursNow(t).map((m) => m.says), proposals = async () => (await readTicket("T1")).events.filter((e) => e.type === "proposed").length;

test("sent, but the board closed before that was written down: it's noticed once, and what's known of its checks stays", async () => {
  const seen = sharing(); await open(await approved()); await add({ type: "back", n: null, text: "More" }); const t = await pass(2, commit(place, "b.txt", "newer\n"));
  await askAbout(t); expect([await proposals(), red(t)]).toEqual([1, ["Send its new commits"]]); // it isn't there yet
  git(place, "push", "-q", "origin", "HEAD:ticket/t1"); seen.kept["tickets.pulls"] = {}; await Promise.all([askAbout(t), whereNow(t)]); // the worker, and the board
  const now = await readTicket("T1"); expect([await proposals(), now.pushed, seen.asks, red(now)]).toEqual([2, now.head, 2, ["Fix its pull request: its checks failed"]]);
  await askAbout(t); expect(await proposals()).toBe(2); // with the ticket as it was
});
test("merged there: it's done, nothing is kept, and a look with the ticket as it was says no error", async () => {
  const seen = sharing(); await open(await approved()); const t = await readTicket("T1"), said = []; prs[0].state = "MERGED";
  const put = stand.herdr.setShared; stand.herdr.setShared = (k, v) => { put(k, v); said.push(...red(t)); };
  await askAbout(t); expect([said, seen.kept["tickets.pulls"], (await readTicket("T1")).merged.there]).toEqual([[], {}, true]); // never red on the way
  await askAbout(t); await whereNow(t); expect((await readTicket("T1")).events.filter((e) => e.type === "merged")).toHaveLength(1);
});
test("a commit its server added counts, one of ours from before doesn't; a late answer about older work is dropped", async () => {
  let slow = 0; sharing(async (was, cmd, args, o) => { if (slow && args[0] === "repo" && slow-- === 1) await Bun.sleep(400); return was(cmd, args, o); });
  const t = await open(await approved()); prs[0].oid = "f".repeat(40); await askAbout(t); expect(red(t)).toEqual(["Fix its pull request: its checks failed"]); // "Update branch" was pressed there
  await add({ type: "back", n: null, text: "More" }); await pass(2, commit(place, "b.txt", "newer\n")); prs[0].oid = null; const next = await open(await readTicket("T1"), null);
  prs[0].oid = t.head; await askAbout(next); expect([pullSaid(next).checks, red(next)]).toEqual([null, []]); prs[0].oid = null;
  slow = 1; const late = askAbout({ ...t, pushed: "older" }); await Bun.sleep(100); stand.herdr.shared("tickets.pulls").T1.at -= 61_000; await askAbout(next); await late; expect(pullSaid(next)).not.toBe(null);
});
test("the worker alone asks once a minute, after 10 seconds while the server doesn't know, and not for ever", async () => {
  const seen = sharing(), real = Date.now; let clock = real(); await open(await approved()); Date.now = () => clock;
  const worker = Object.assign(Object.create(Worker.prototype), { asked: {}, busy: new Set(["T1"]), quiet: {} }), done = async () => { for (let still = 0; still < 3; still = seen.busy ? 0 : still + 1) await Bun.sleep(1); };
  const play = async (secs) => { const from = seen.asks; for (let s = 0; s < secs; s += 3) { const n = seen.asks; clock += 3000; await worker.look(); await done(); if (seen.asks > n) clock += 1500; } return seen.asks - from; }; // an answer takes a while
  try {
    expect(await play(168)).toBe(3); Object.assign(prs[0], { unsure: true, clash: true }); clock += 60_000;
    expect(await play(30)).toBeGreaterThanOrEqual(3); prs[0].unsure = false; await play(15); expect(red(await readTicket("T1"))).toEqual(["Fix its pull request: it conflicts with main"]);
    prs[0].unsure = true; clock += 60_000; expect(await play(300)).toBeLessThan(12);
  } finally { Date.now = real; }
});
test("the board asks no server: a window that closes takes what it started with it", async () => {
  const seen = sharing(), t = await open(await approved()), view = { ...approvedFoot, tickets: [t] }, before = seen.asks;
  expect([(await view.stand()).T1.pull, seen.asks]).toEqual([null, before]); await askAbout(t); expect([(await view.stand()).T1.pull.checks, seen.asks]).toEqual(["failed", before + 1]);
});
test("the board closed while it looked for a conflict: the worker still asks, and so can a later board; an ask that never ends is given up", async () => {
  const seen = sharing(), t = await open(await approved()), { exec } = stand.herdr; git(repo, "worktree", "add", "-q", "--detach", join(root, "o"), "main"); commit(join(root, "o"), "theirs.txt", root); git(join(root, "o"), "push", "-q", "origin", "HEAD:main"); git(repo, "fetch", "-q", "origin");
  let hung = 0; const never = (what) => { stand.herdr.exec = (cmd, args, o) => (args.includes(what) ? (hung++, new Promise(() => {})) : exec(cmd, args, o)); }, stuck = async (n) => { while (hung < n) await Bun.sleep(5); stand.herdr.exec = exec; };
  never("merge-tree"); whereNow(t); await stuck(1); await askAbout(t); expect(red(t)).toEqual(["Fix its pull request: its checks failed"]); expect((await whereNow(t)).pull.checks).toBe("failed");
  const real = Date.now, worker = Object.assign(Object.create(Worker.prototype), { asked: {}, busy: new Set(["T1"]), quiet: {} }); seen.kept["tickets.pulls"] = {}; never("worktree"); await worker.look(); await stuck(2);
  try { for (const [mins, asked] of [[5, false], [16, true]]) { Date.now = () => real() + mins * 60_000; const n = seen.asks; await worker.look(); await Bun.sleep(600); expect([mins, seen.asks > n]).toEqual([mins, asked]); } } finally { Date.now = real; }
});
