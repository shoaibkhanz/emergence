// The Git log's tab with real Git: what it reads through the panel, as Herdr would run it.
import { setDefaultTimeout, test, expect, beforeEach, afterEach } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { view, begin, end } from "./changes-setup.js";
import { READ } from "./git-read.js";
import { allowed, gitFolder } from "./log-setup.js";
import { answer, go } from "./tabs-setup.js";
import { calm, later } from "./log-live-setup.js";

setDefaultTimeout(60000); // real Git is slow on a busy machine
const { ROOT, make, newRepo, run } = gitFolder("log-live-git-");
beforeEach(begin);
afterEach(end);

// Changes' and the log's commands run in real Git. Each of the log's must be one the read-only check allows.
async function realGit(args, options, program) {
  if (program !== "git" || !READ.every((option, i) => args[i] === option)) return answer(args, options, program);
  const own = args.slice(READ.length);
  if (own[0] === "--no-replace-objects" && !allowed(own)) throw new Error(`not read-only: ${JSON.stringify(own)}`);
  return run(options.cwd, args);
}

test("it reads a repo and its worktrees, with a row for uncommitted changes, and a new commit within 5 s", async () => {
  const { dir, commit } = newRepo("repo");
  const one = commit("one"), two = commit("two"), linked = join(ROOT, "linked");
  make(dir, ["worktree", "add", "-q", "-b", "side", linked]);
  writeFileSync(join(linked, "new"), "x");
  await go({ exec: realGit, cwd: dir, saved: { "git.last": "log" } });
  await calm();
  const oids = () => view.log.data.rows.map(({ oid }) => oid);
  expect([view.log.error, view.log.lookError, oids()]).toEqual([null, null, [`wip:${linked}`, two, one]]);
  expect(view.log.data.worktrees).toEqual([{ path: dir, ref: "refs/heads/main", head: two, files: 0 }, { path: linked, ref: "refs/heads/side", head: two, files: 1 }]);
  const three = commit("three");
  await later(5000);
  expect([view.log.error, oids()]).toEqual([null, [three, `wip:${linked}`, two, one]]);
});
