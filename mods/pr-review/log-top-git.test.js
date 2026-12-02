// With real Git (log-setup.js's gitFolder, maintenance off): a click or Enter on an uncommitted row opens Changes only
// when Git's listed path is its worktree's top. A submodule's main checkout is listed at its Git folder, and a .git
// whose core.worktree is elsewhere at that .git's folder: their rows open nothing, and the log never reads from there.
import { setDefaultTimeout, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { READ } from "./git-read.js";
import { allowed, gitFolder } from "./log-setup.js";
import { answer, go, draw, key } from "./tabs-setup.js";
import { calm, show, pick } from "./log-live-setup.js";
import { byId, val } from "../sidebar-setup.js";

setDefaultTimeout(60000);
const { ROOT, make, newRepo, run } = gitFolder("log-top-git-");
beforeEach(begin);
afterEach(end);

async function realGit(args, options, program) {
  if (program !== "git" || !READ.every((option, i) => args[i] === option)) return answer(args, options, program);
  const own = args.slice(READ.length);
  if (own[0] === "--no-replace-objects" && !allowed(own)) throw new Error(`not read-only: ${JSON.stringify(own)}`);
  return run(options.cwd, args);
}
const isLog = (args) => READ.every((option, i) => args[i] === option) && args[READ.length] === "--no-replace-objects";

// Opens the log in `dir`, then clicks the uncommitted row of `path` (or presses Enter on it): what happens, and where
// the log reads from after that.
async function tryRow(dir, path, how) {
  await go({ exec: realGit, cwd: dir, saved: { "git.last": "log" } });
  await calm();
  const row = view.log.data.rows.find((r) => r.uncommitted && r.path === path);
  const pin = view.changesPane.pin, n = w.runs.length;
  if (!row) return { found: false };
  if (how === "click") val(byId(draw(), "log-rows"), "on_item_click")(row.oid, cx);
  else { view.setLog({ picked: row.oid }, cx); key("enter"); }
  await show();
  await pick("log");
  await calm();
  const elsewhere = [...new Set(w.runs.slice(n).filter(({ args }) => isLog(args)).map(({ cwd }) => cwd))].filter((cwd) => cwd !== dir);
  return { found: Boolean(row), tab: view.tab, pinSame: view.changesPane.pin === pin, elsewhere };
}

test.each(["click", "enter"])("a submodule's checkout listed at its Git folder: a %s on its row opens nothing", async (how) => {
  const sub = newRepo(`subsrc-${how}`); sub.commit("s1");
  const sup = newRepo(`super-${how}`); sup.commit("p1");
  make(sup.dir, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", sub.dir, "sub"]);
  make(sup.dir, ["commit", "-q", "-m", "add sub"]);
  const inSub = join(sup.dir, "sub");
  writeFileSync(join(inSub, "dirty"), "x");
  const gitDir = join(sup.dir, ".git/modules/sub");
  expect(await tryRow(inSub, gitDir, how)).toEqual({ found: true, tab: "log", pinSame: true, elsewhere: [] });
});

test.each(["click", "enter"])("a .git whose core.worktree is elsewhere: a %s on its row opens nothing", async (how) => {
  const m = newRepo(`cw-${how}`); m.commit("c1");
  const files = join(ROOT, `cwfiles-${how}`); mkdirSync(files);
  make(m.dir, ["config", "core.worktree", files]);
  writeFileSync(join(files, "dirty"), "x");
  const linked = join(ROOT, `cwl-${how}`);
  make(m.dir, ["worktree", "add", "-q", "--detach", linked]);
  writeFileSync(join(linked, "dirty2"), "y");
  expect(await tryRow(linked, m.dir, how)).toEqual({ found: true, tab: "log", pinSame: true, elsewhere: [] });
});

test("a linked worktree's own row, at its top, still opens Changes there", async () => {
  const m = newRepo("plain"); m.commit("c1");
  const linked = join(ROOT, "plain-linked");
  make(m.dir, ["worktree", "add", "-q", "--detach", linked]);
  writeFileSync(join(m.dir, "dirty"), "x");
  const got = await tryRow(linked, m.dir, "click");
  expect([got.found, got.pinSame, view.changesPane.pin?.root, got.elsewhere]).toEqual([true, false, m.dir, [m.dir]]);
});
