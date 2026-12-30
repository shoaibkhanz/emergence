// The runner itself, over real Git: what counts as passed, and that nothing it starts is left behind.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUNNER = join(import.meta.dir, "run_check.py");
let root, repo, data, env, head;
const sh = (...args) => { const r = Bun.spawnSync(args, { cwd: repo, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "check-"))); repo = join(root, "api"); data = join(root, "data"); env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
  Bun.spawnSync(["mkdir", "-p", repo, data]); sh("git", "init", "-q", "-b", "main"); writeFileSync(join(repo, "a.txt"), "a\n"); sh("git", "add", "."); sh("git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a"); head = sh("git", "rev-parse", "HEAD");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const start = (cmd, more) => Bun.spawnSync(["python3", "-B", RUNNER, data, "T1", JSON.stringify({ n: 1, cmd, on: head, cwd: repo, limit: 30, ...more })], { env });
const until = async (f) => { for (let i = 0; i < 200; i++) { if (f()) return; await Bun.sleep(25); } throw new Error("it never came"); };
const ran = () => join(data, "T1.ran"), result = async (...of) => { expect(start(...of).exitCode).toBe(0); await until(() => existsSync(ran())); const r = JSON.parse(readFileSync(ran(), "utf8")); rmSync(ran()); return r; };

test("passed is an exit of 0, and nothing else; its output is kept as plain words, the end of it", async () => {
  expect(await result("echo fine; pwd")).toMatchObject({ n: 1, cmd: "echo fine; pwd", on: head, got: "passed", out: `fine\n${repo}`, why: null });
  expect(await result("printf '\\033[31mred\\033[0m\\007'; echo ' bad' >&2; exit 3")).toMatchObject({ got: "failed", out: "red bad" });
  expect(await result("nosuchprogram")).toMatchObject({ got: "failed" });
  const long = await result("seq 1 100000; exit 1"); expect(long.out.length).toBeLessThanOrEqual(4000); expect(long.out.endsWith("99999\n100000")).toBe(true);
});
test("a result only counts for that commit: a folder that moved on or was changed, before or meanwhile, isn't checked", async () => {
  expect(await result("true", { on: "b".repeat(40) })).toMatchObject({ got: "untried", why: "The folder isn't on that commit any more." });
  expect(await result("echo b >> a.txt")).toMatchObject({ got: "untried", why: "Files in the folder changed after they were handed in." });
  expect(await result("true")).toMatchObject({ got: "untried" }); // still changed
  sh("git", "checkout", "-q", "."); expect(await result("echo x > new.log")).toMatchObject({ got: "passed" }); // what a check leaves behind isn't the work
});
test("one at a time, and what it started ends with it", async () => {
  start("sleep 1; echo one"); start("echo two"); await until(() => existsSync(ran()));
  expect(JSON.parse(readFileSync(ran(), "utf8")).out).toBe("one"); start("echo two"); await Bun.sleep(300); expect(JSON.parse(readFileSync(ran(), "utf8")).out).toBe("one"); // not taken yet
  rmSync(ran()); await result("sleep 60 & echo $! > ../pid; echo up"); const pid = readFileSync(join(root, "pid"), "utf8").trim();
  await until(() => Bun.spawnSync(["kill", "-0", pid]).exitCode !== 0);
});
test("one that never ends is stopped, and failed", async () => {
  expect(await result("echo busy; sleep 60", { limit: 0.5 })).toMatchObject({ got: "failed", out: "busy\n\nStopped: it was still running after its time limit." });
});
