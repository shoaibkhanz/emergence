// Approve to merged, over real Git: what stops it, bringing in the latest main, and that nothing else is touched.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
setDefaultTimeout(60_000); // real Git, slow when every suite runs at once; one cut off would go on into the next
const { bringIn, mergeIn, sendBackToFix, standing, toMerge } = await import("./merge.js");
const { addEvent, createTicket, readTicket } = await import("./store.js");

let root, repo, place, env;
const sh = (cwd, ...args) => { const r = Bun.spawnSync(args, { cwd, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const git = (cwd, ...args) => sh(cwd, "git", ...args);
const commit = (cwd, name, text) => { writeFileSync(join(cwd, name), text); git(cwd, "add", name); git(cwd, "commit", "-q", "-m", name); return git(cwd, "rev-parse", "HEAD"); };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "merge-"))); repo = join(root, "api"); place = join(root, "wt"); mkdirSync(repo);
  env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; // never the hook's GIT_DIR
  writeFileSync(join(root, ".gitconfig"), "[user]\n\tname = t\n\temail = t@t\n"); git(repo, "init", "-q", "-b", "main"); commit(repo, "a.txt", "one\n");
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => join(root, "app"), checking: () => false, readTextFile: async (p) => read(p), writeTextFile: async (p, text, was) => { if (read(p) !== was) throw new Error("changed"); writeFileSync(p, text); },
    exec: async (cmd, args) => { const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const APP = "bun e2e", want = [{ what: "In the app", cmd: APP, app: true }];
// A ticket you approved, with one commit that changed b.txt (or the file given).
async function approved(name = "b.txt", text = "new\n") {
  const { id } = await createTicket({ title: "Add limits", repo, from: "main", asked: "x", h: "codex", rev: "claude" }), add = (e) => addEvent(id, e);
  git(repo, "worktree", "add", "-q", "-b", "ticket/t1", place, "main"); await add({ type: "opened", path: place, branch: "ticket/t1", base: git(repo, "rev-parse", "main") });
  await add({ type: "spec", what: "w" }); const t = await add({ type: "plan", parts: [{ name: "A", asked: "a" }], want }); await add({ type: "started", plan: t.hold });
  const head = commit(place, name, text); await add({ type: "handin", n: 1, head }); await add({ type: "reviewed", n: 1, head, problems: [] }); await add({ type: "tried", n: null, cmd: APP, on: head, got: "passed" });
  return add({ type: "approved", n: null, head });
}
const says = async (t) => toMerge(t, await standing(t));

test("it goes in as one commit with exactly the tree that was checked, and its branch and folder stay", async () => {
  const t = await approved(), was = git(repo, "rev-parse", "main"); expect(await says(t)).toEqual({ ready: true, why: "1 check passed with the latest main" });
  const done = await mergeIn(t); expect(done.merged.commit).toBe(git(repo, "rev-parse", "main")); expect(git(repo, "rev-parse", "main^{tree}")).toBe(git(repo, "rev-parse", `${t.head}^{tree}`));
  expect(git(repo, "log", "-1", "--format=%P|%s")).toBe(`${was} ${t.head}|Add limits (T1)`); expect(readFileSync(join(repo, "b.txt"), "utf8")).toBe("new\n"); // main's own folder has it too
  expect([git(repo, "branch", "--list", "ticket/t1") !== "", existsSync(place)]).toEqual([true, true]);
});
test("main moved: it's brought in and checked again before it can go in", async () => {
  const t = await approved(); commit(repo, "c.txt", "theirs\n"); expect(await says(t)).toMatchObject({ act: "update", why: "main has moved since the checks ran" }); await expect(mergeIn(t)).rejects.toThrow("main has moved");
  const next = await bringIn(t); expect([next.stage, next.approved !== null, existsSync(join(place, "c.txt"))]).toEqual(["verify", true, true]); expect((await says(next)).why).toBe("Checking again with the latest main");
  await expect(mergeIn(next)).rejects.toThrow("hasn't been approved");
  const bad = await addEvent("T1", { type: "tried", n: null, cmd: APP, on: next.head, got: "failed" }); expect([bad.stage, bad.stuck, bad.round]).toEqual(["merge", false, 1]); expect(await says(bad)).toEqual({ why: "1 check failed" }); await expect(mergeIn(bad)).rejects.toThrow("1 check failed");
});
test("checked again with it, it goes in", async () => {
  const t = await bringIn((commit(repo, "x.txt", "0\n"), await approved())); expect(t.stage).toBe("merge"); // nothing had moved
  commit(repo, "c.txt", "theirs\n"); const next = await bringIn(t), ok = await addEvent("T1", { type: "tried", n: null, cmd: APP, on: next.head, got: "passed" });
  await mergeIn(ok); expect([existsSync(join(repo, "b.txt")), existsSync(join(repo, "c.txt"))]).toEqual([true, true]);
});
test("a conflict goes back to its agent as a sub-ticket, and touches nothing", async () => {
  const t = await approved("a.txt", "mine\n"); commit(repo, "a.txt", "theirs\n"); const f = await standing(t); expect(toMerge(t, f)).toMatchObject({ act: "fix", why: "It conflicts with main in 1 file" });
  await expect(bringIn(t)).rejects.toThrow("conflicts with main"); expect(git(place, "status", "--porcelain")).toBe(""); expect(git(place, "rev-parse", "HEAD")).toBe(t.head);
  const back = await sendBackToFix(t); expect([back.stage, back.approved, back.parts[1].stage]).toEqual(["build", null, "build"]); expect(back.parts[1].asked).toContain("`git merge main`");
});
test("uncommitted work in main's folder, or in the ticket's, stops it", async () => {
  const t = await approved(); writeFileSync(join(repo, "a.txt"), "half done\n"); expect(await says(t)).toMatchObject({ why: "main has uncommitted work in its folder", act: "see" }); await expect(mergeIn(t)).rejects.toThrow("uncommitted"); expect(readFileSync(join(repo, "a.txt"), "utf8")).toBe("half done\n");
  git(repo, "checkout", "-q", "a.txt"); commit(repo, "c.txt", "1\n"); writeFileSync(join(place, "b.txt"), "more\n"); await expect(bringIn(t)).rejects.toThrow("changed since you approved it"); expect(readFileSync(join(place, "b.txt"), "utf8")).toBe("more\n");
});
test("with main open in no folder, only the branch moves", async () => {
  git(repo, "checkout", "-q", "-b", "other"); const t = await approved(); await mergeIn(t); expect(git(repo, "rev-parse", "main^2")).toBe(t.head); expect([git(repo, "branch", "--show-current"), existsSync(join(repo, "b.txt"))]).toEqual(["other", false]);
});
test("you merged it by hand: it says so. With a remote, it doesn't go in behind that one's back", async () => {
  const t = await approved(); git(repo, "remote", "add", "origin", "https://example.com/x/y.git"); expect(await says(t)).toMatchObject({ why: "This repository has a remote, so it goes in through a pull request" }); await expect(mergeIn(t)).rejects.toThrow("remote");
  git(repo, "merge", "-q", "--no-edit", "ticket/t1"); expect((await standing(t)).there).toBe(true); expect((await readTicket("T1")).merged).toBe(null);
});

test("your ignored file in main's folder isn't overwritten, and a file in the way is named", async () => {
  commit(repo, ".gitignore", ".env\n"); const t = await approved("b.txt"); writeFileSync(join(place, ".env"), "THEIRS"); git(place, "add", "-f", ".env"); git(place, "commit", "-q", "-m", "env"); const head = git(place, "rev-parse", "HEAD");
  await addEvent("T1", { type: "back", n: null, text: "x" }); await addEvent("T1", { type: "handin", n: 2, head }); await addEvent("T1", { type: "reviewed", n: 2, head, problems: [] }); await addEvent("T1", { type: "tried", n: null, cmd: APP, on: head, got: "passed" }); const again = await addEvent("T1", { type: "approved", n: null, head });
  await expect(mergeIn(t)).rejects.toThrow("changed since you looked"); // drawn before you sent it back
  writeFileSync(join(repo, ".env"), "MINE"); const was = git(repo, "rev-parse", "main"); await expect(mergeIn(again)).rejects.toThrow(".env"); expect([readFileSync(join(repo, ".env"), "utf8"), git(repo, "rev-parse", "main")]).toEqual(["MINE", was]);
  rmSync(join(repo, ".env")); writeFileSync(join(repo, "b.txt"), "mine"); await expect(mergeIn(again)).rejects.toThrow("b.txt");
});
test("a ticket you sent back in another window doesn't go in", async () => {
  const t = await approved(), was = git(repo, "rev-parse", "main"); await addEvent("T1", { type: "back", n: null, text: "Not yet" }); await expect(mergeIn(t)).rejects.toThrow("hasn't been approved"); expect(git(repo, "rev-parse", "main")).toBe(was);
});
test("main isn't moved while it's being rebased", async () => {
  git(repo, "branch", "onto"); commit(repo, "a.txt", "main\n"); const t = await approved(); git(repo, "checkout", "-q", "onto"); commit(repo, "a.txt", "onto\n"); git(repo, "checkout", "-q", "main"); expect(() => git(repo, "rebase", "onto")).toThrow();
  const was = git(repo, "rev-parse", "main"); expect(await says(t)).toMatchObject({ act: "see" }); await expect(mergeIn(t)).rejects.toThrow("being rebased"); expect(git(repo, "rev-parse", "main")).toBe(was);
});
test("Git settings that only allow a fast merge don't stop the latest main from coming in", async () => { git(repo, "config", "merge.ff", "only"); const t = await approved(); commit(repo, "c.txt", "theirs\n"); expect((await bringIn(t)).stage).toBe("verify"); });
