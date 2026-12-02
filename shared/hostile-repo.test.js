// The helpers' own Git settings. No repo is made here, and nothing is committed: only `git config --get`.
import { test, expect } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnv } from "./hostile-repo.js";

test("Git started by either helper never starts background maintenance: the HOME config they share turns it off", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hostile-repo-")));
  try {
    // hostile_repo.py writes its HOME config, as build() does, and says what its Git gets.
    const writes = "import json, os, sys, hostile_repo as h\nh.put(os.path.join(sys.argv[1], 'home', '.gitconfig'), h.HOME)\nprint(json.dumps(h.env(sys.argv[1])))";
    const python = Bun.spawnSync(["python3", "-B", "-c", writes, root], { cwd: import.meta.dir, env: { PATH: process.env.PATH }, stdin: "ignore", timeout: 20000 });
    const get = (env, key) => Bun.spawnSync(["git", "config", "--get", key], { cwd: root, env, stdin: "ignore", timeout: 20000 }).stdout.toString().trim();
    for (const env of [JSON.parse(python.stdout.toString()), gitEnv(root)]) {
      expect([env.HOME, get(env, "maintenance.auto"), get(env, "gc.auto")]).toEqual([join(root, "home"), "false", "0"]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
