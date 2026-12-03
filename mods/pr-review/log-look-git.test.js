import { setDefaultTimeout, test, expect } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseWorktrees } from "./git-read.js";
import { LINE_PARENTS, LINE_ROWS, lanes } from "./log-lib.js";
import { fingerprint, look, readLog } from "./log-read.js";
import { allowed, asks, gitFolder, subcommand } from "./log-setup.js";

// look() and readLog() with real Git, as the panel runs them: worktrees of every kind, and lists that describe another repo.

setDefaultTimeout(60000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, make, newRepo, run } = gitFolder("log-look-");
const HERE = join(ROOT, "here"); // where a clone or init is run from: the helper only runs Git inside ROOT
mkdirSync(HERE);
const still = async () => {}; // a pause that doesn't wait
const none = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const unknown = (path) => ({ path, ref: null, head: null, files: null });
const ids = ({ rows }) => rows.map(({ oid }) => oid);
const add = (from, path, ...options) => { // a worktree with a commit and a new file of its own
  make(from, ["worktree", "add", "-q", ...(options.length ? options : ["--detach"]), path]);
  make(path, ["commit", "-q", "--allow-empty", "-m", "w"]);
  writeFileSync(join(path, "new"), "x");
  return path;
};
// What Git's own list says, split here on its own: each record's path and HEAD.
const listOf = (dir) => make(dir, ["worktree", "list", "--porcelain", "-z"]).split("\0\0").filter(Boolean).map((record) => record.split("\0"))
  .map(([path, ...fields]) => ({ path: path.slice(9), head: fields.find((field) => field.startsWith("HEAD "))?.slice(5), fields }));
// A worktree as plain Git sees it from inside, which is what look must give for a worktree it can check.
const asGitSees = (path) => ({
  path,
  ref: run(path, ["symbolic-ref", "-q", "HEAD"]).stdout.trim() || null,
  head: run(path, ["rev-parse", "--verify", "-q", "HEAD"]).stdout.trim() || null,
  files: run(path, ["status", "--porcelain", "-z", "--untracked-files=all"]).stdout.split("\0").filter(Boolean).length,
});

// The only program here: it writes a line in the tests' folder, and passes its input through.
const marker = join(ROOT, "ran");
const ran = () => { const did = existsSync(marker); rmSync(marker, { force: true }); return did; };
const arm = (dir) => make(dir, ["config", "filter.x.clean", `echo ran >> '${marker}'; cat`]);
// A repo with a file its filter is for. Changing f.t in any of its worktrees makes `status` there need the filter.
function filtered(name, init = []) {
  const dir = join(ROOT, name);
  mkdirSync(dir); make(dir, ["init", "-q", "-b", "main", ...init]);
  writeFileSync(join(dir, "f.t"), "1\n"); writeFileSync(join(dir, ".gitattributes"), "*.t filter=x\n");
  make(dir, ["add", "."]); make(dir, ["commit", "-q", "-m", name]);
  return { dir, head: make(dir, ["rev-parse", "HEAD"]) };
}
// `status` alone, with both checks answered as if they passed: what a worktree would be taken for without them.
const statusOnly = (dir, own) => gitIn(dir, (args, answer) => {
  const stdout = asks(args, "--show-prefix") ? "true\n.git\n\n" : asks(args, "--git-common-dir") ? own : null;
  return stdout ? { code: 0, stdout, stderr: "" } : answer();
});

test("look: every kind of worktree, each as its own status says, and print is fingerprint's text for the same ones", async () => {
  const { dir, commit } = newRepo("kinds");
  commit("one");
  writeFileSync(join(dir, "new"), "x");
  const NFD = `cafe${String.fromCharCode(0x301)}`, NFC = NFD.normalize("NFC");
  const names = ["-dash", "a\nb", `n-${NFC}`, `d-${NFD}`, "u v", "r�s", "f\nbare", `f\nHEAD ${"0".repeat(40)}\ndetached`, "f\nworktree x\n\nworktree y", "f\nprunable x\nlocked"];
  const at = (name) => join(ROOT, `kinds-${name}`);
  add(dir, at("linked"), "-b", "linked");
  for (const name of names) add(dir, at(name));
  add(dir, at("locked")); make(dir, ["worktree", "lock", "--reason", "x\nworktree /etc\n\nbare", at("locked")]);
  make(dir, ["worktree", "add", "-q", "--detach", at("empty")]); make(at("empty"), ["switch", "-q", "--orphan", "empty"]); // no commit yet
  add(dir, at("gone")); rmSync(at("gone"), { recursive: true }); // prunable
  add(dir, at("locked-gone")); make(dir, ["worktree", "lock", at("locked-gone")]); rmSync(join(at("locked-gone"), ".git")); // listed, and broken
  add(dir, at("empty-git")); rmSync(join(at("empty-git"), ".git")); mkdirSync(join(at("empty-git"), ".git")); // listed, and broken
  const broken = [at("locked-gone"), at("empty-git")];

  const { worktrees, print } = await look(gitIn(dir), still);
  const paths = listOf(dir).filter(({ fields }) => !fields.some((field) => field.startsWith("prunable "))).map(({ path }) => path);
  expect(paths).not.toContain(at("gone"));
  expect(paths.length).toBe(names.length + 6);
  expect(worktrees).toEqual(paths.map((path) => (broken.includes(path) ? unknown(path) : asGitSees(path))));
  expect(worktrees.find(({ path }) => path === at("empty"))).toEqual({ path: at("empty"), ref: "refs/heads/empty", head: null, files: 0 });
  expect(worktrees.filter(({ files }) => typeof files === "number").length).toBe(names.length + 4);
  expect(print).toBe(await fingerprint(gitIn(dir), paths.map((path) => ({ path })), still));
});

test("look: in an ordinary repo, print is exactly what fingerprint gave for Git's list, and worktrees match their own reads", async () => {
  const { dir, g, commit } = newRepo("plain");
  commit("one");
  add(dir, join(ROOT, "plain-a"), "-b", "a"); add(dir, join(ROOT, "plain-b"));
  const bare = join(ROOT, "plain-bare.git");
  make(dir, ["clone", "-q", "--bare", dir, bare]); add(bare, join(ROOT, "plain-bare-w"), "-b", "w");
  for (const log of [dir, join(ROOT, "plain-a"), join(ROOT, "plain-bare-w")]) {
    const { worktrees, print } = await look(gitIn(log), still);
    expect(print).toBe(await fingerprint(gitIn(log), parseWorktrees(run(log, ["worktree", "list", "--porcelain"]).stdout), still));
    expect(worktrees).toEqual(listOf(log).filter(({ fields }) => !fields.includes("bare")).map(({ path }) => asGitSees(path)));
  }
  expect(g("worktree", "list", "--porcelain")).toContain("plain-b");
});

// Each case makes a worktree whose list entry describes another repo. The log's repo has the filtered file, but no
// filter of its own; each other repo has one.
function hostileCases() {
  const cases = {};
  const reftable = run(HERE, ["init", "-q", "--ref-format=reftable", join(ROOT, "has-reftable")]).code === 0; // Git 2.45 and later
  for (const [name, init] of [["commondir names another repo", []], ...(reftable ? [["the same, with reftable", ["--ref-format=reftable"]]] : [])]) {
    cases[name] = (n) => {
      const own = filtered(`c${n}-own`, init), theirs = filtered(`c${n}-theirs`, init), path = join(ROOT, `c${n}-w`);
      arm(theirs.dir); make(theirs.dir, ["branch", "shared"]);
      make(own.dir, ["worktree", "add", "-q", "-b", "shared", path]); make(path, ["commit", "-q", "--allow-empty", "-m", "its own"]);
      writeFileSync(join(make(path, ["rev-parse", "--absolute-git-dir"]), "commondir"), `${theirs.dir}/.git\n`);
      return { log: own.dir, path, wrong: theirs.head, missing: true };
    };
  }
  cases["a linked HEAD file is another repo's"] = (n) => {
    const own = filtered(`c${n}-own`), theirs = filtered(`c${n}-theirs`), path = add(own.dir, join(ROOT, `c${n}-w`));
    arm(theirs.dir);
    const head = join(make(path, ["rev-parse", "--absolute-git-dir"]), "HEAD");
    rmSync(head); symlinkSync(join(theirs.dir, ".git/refs/heads/main"), head);
    return { log: own.dir, path, wrong: theirs.head, missing: true };
  };
  cases["its HEAD is an ID the repo doesn't have"] = (n) => {
    const own = filtered(`c${n}-own`), path = add(own.dir, join(ROOT, `c${n}-w`));
    writeFileSync(join(make(path, ["rev-parse", "--absolute-git-dir"]), "HEAD"), `${"1".repeat(40)}\n`);
    return { log: own.dir, path, wrong: "1".repeat(40), missing: true, statusRuns: true };
  };
  cases["the log is a copy of the repo"] = (n) => {
    const own = filtered(`c${n}-own`), path = join(ROOT, `c${n}-w`), copy = join(ROOT, `c${n}-copy`);
    make(own.dir, ["worktree", "add", "-q", "-b", "work", path]); make(path, ["commit", "-q", "--allow-empty", "-m", "before the copy"]);
    const before = make(path, ["rev-parse", "HEAD"]);
    cpSync(own.dir, copy, { recursive: true });
    arm(own.dir); make(path, ["commit", "-q", "--allow-empty", "-m", "after the copy"]);
    return { log: copy, path, wrong: before, missing: false, real: make(path, ["rev-parse", "HEAD"]) };
  };
  cases["commondir names a clone with the same commits"] = (n) => {
    const own = filtered(`c${n}-own`), path = join(ROOT, `c${n}-w`), clone = join(ROOT, `c${n}-clone`);
    make(own.dir, ["worktree", "add", "-q", "-b", "other", path]); make(path, ["commit", "-q", "--allow-empty", "-m", "real"]);
    const real = make(path, ["rev-parse", "HEAD"]);
    make(HERE, ["clone", "-q", `file://${own.dir}`, clone]); make(clone, ["branch", "other", "main"]); arm(clone);
    writeFileSync(join(make(path, ["rev-parse", "--absolute-git-dir"]), "commondir"), `${clone}/.git\n`);
    return { log: own.dir, path, wrong: own.head, missing: false, real };
  };
  return cases;
}

test("look: a worktree whose list entry describes another repo is all nulls, the log still reads, and no program runs", async () => {
  const cases = hostileCases();
  let n = 0;
  for (const [name, setUp] of Object.entries(cases)) {
    const { log, path, wrong, missing, statusRuns = false, real } = setUp(n++);
    writeFileSync(join(path, "f.t"), "2\n"); // the same size, so Git must run the filter to tell
    const listed = listOf(log).find((entry) => entry.path === path);
    expect([name, listed?.head]).toEqual([name, wrong]); // the list describes something else
    ran(); // the setting up can run the filter itself (a commit in the same second as the file)
    const since = calls.length;
    const { worktrees } = await look(gitIn(log), still);
    expect([name, worktrees.find((worktree) => worktree.path === path), ran()]).toEqual([name, unknown(path), false]);
    // `status` never runs there: both checks pass only where its HEAD is an ID the repo doesn't have, and there the folder
    // is the log's own, and `status` fails. (With a linked HEAD, the place check already fails.)
    if (!statusRuns) expect([name, calls.slice(since).some((args) => subcommand(args)[0] === "status" && args.includes(path))]).toEqual([name, false]);
    const read = await readLog(gitIn(log), none, 100, still, worktrees);
    expect([name, ids(read).includes(wrong) === !missing && ids(read).length > 0, ran()]).toEqual([name, true, false]);
    // So this can fail: with the listed ID the whole log is an error, or it shows the wrong commit for the worktree.
    if (missing) await expect(readLog(gitIn(log), none, 100, still, [{ path, ref: null, head: wrong, files: 1 }])).rejects.toThrow("bad object");
    else expect([name, real.length, wrong === real]).toEqual([name, 40, false]);
  }
  // And so can this: without the checks, `status` there runs the other repo's filter.
  const { log, path } = cases["commondir names another repo"](n++);
  writeFileSync(join(path, "f.t"), "2\n");
  await fingerprint(statusOnly(log, `${log}/.git\n`), [{ path }], still);
  expect(ran()).toBe(true);
});

test("readLog: the log's own HEAD always stays, when its worktree is unknown or missing in the list, and in a submodule", async () => {
  const origin = newRepo("own-origin"); origin.commit("o1");
  const dir = join(ROOT, "own"); make(HERE, ["clone", "-q", `file://${origin.dir}`, dir]);
  const one = (path, message) => { make(path, ["commit", "-q", "--allow-empty", "-m", message]); return make(path, ["rev-parse", "HEAD"]); };
  const check = async (log, own, change) => {
    const { worktrees } = await look(gitIn(log, change), still);
    const read = await readLog(gitIn(log), none, 100, still, worktrees);
    return [ids(read).includes(own), read.unpushed.has(own), worktrees];
  };
  // 1. Its status gives a warning, so it's unknown in its own list.
  const warns = add(dir, join(ROOT, "own-warns")); const warned = one(warns, "only on a detached HEAD");
  mkdirSync(join(warns, "closed")); writeFileSync(join(warns, "closed/x"), "x"); chmodSync(join(warns, "closed"), 0);
  const [shown, unpushed, worktrees] = await check(warns, warned).finally(() => chmodSync(join(warns, "closed"), 0o700));
  expect([shown, unpushed, worktrees.find(({ path }) => path === warns)]).toEqual([true, true, unknown(warns)]);
  // 2. It was moved by hand, so the list has only its old path, as prunable.
  const moved = add(dir, join(ROOT, "own-was")); const movedHead = one(moved, "moved by hand");
  renameSync(moved, join(ROOT, "own-moved"));
  const [movedShown, movedUnpushed, movedList] = await check(join(ROOT, "own-moved"), movedHead);
  expect([movedShown, movedUnpushed, movedList.some(({ path }) => /own-(was|moved)/.test(path))]).toEqual([true, true, false]);
  // 3. A submodule, whose list names its Git folder; and one under a linked worktree of .bare, which READ can't read there.
  const outer = join(ROOT, "own-bare");
  mkdirSync(outer); make(HERE, ["clone", "-q", "--bare", `file://${origin.dir}`, join(outer, ".bare")]); writeFileSync(join(outer, ".git"), "gitdir: ./.bare\n");
  const feature = join(outer, "feature");
  make(outer, ["worktree", "add", "-q", "-b", "feature", feature]);
  for (const [holder, known] of [[dir, true], [feature, false]]) {
    make(holder, ["-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${origin.dir}`, "sub"]); make(holder, ["commit", "-q", "-m", "sub"]);
    const sub = join(holder, "sub");
    make(sub, ["switch", "-q", "--detach"]);
    const subHead = one(sub, "in the submodule");
    const [subShown, subUnpushed, subList] = await check(sub, subHead);
    expect([holder, subShown, subUnpushed, subList.length, subList[0].files !== null, subList[0].path.includes("modules")]).toEqual([holder, true, true, 1, known, true]);
  }
});

test("look: with core.worktree, each worktree is as Git sees it or unknown, and the log's own HEAD stays", async () => {
  const { dir, g, commit } = newRepo("cw");
  commit("c1");
  const linked = add(dir, join(ROOT, "cw-linked"), "-b", "linked");
  const files = join(ROOT, "cw-files"); mkdirSync(files); writeFileSync(join(files, "new"), "x");
  g("config", "core.worktree", files); // the main worktree's files are elsewhere; Git lists it at its Git folder's place
  const own = commit("c2");
  // A linked worktree with a core.worktree of its own, elsewhere: it can't be told from a broken one, so it's unknown.
  const moved = add(dir, join(ROOT, "cw-moved"));
  const away = join(ROOT, "cw-away"); mkdirSync(away);
  // With worktreeConfig, the shared core.worktree would apply to every worktree (linked would read cw-files: unknown).
  g("config", "extensions.worktreeConfig", "true");
  expect((await look(gitIn(dir), still)).worktrees.slice(1)).toEqual([unknown(linked), unknown(moved)]);
  g("config", "--unset", "core.worktree"); g("config", "--worktree", "core.worktree", files); // where Git's docs say to put it
  make(moved, ["config", "--worktree", "core.worktree", away]);
  for (const log of [dir, linked]) {
    const { worktrees } = await look(gitIn(log), still);
    expect([log, worktrees]).toEqual([log, [{ ...asGitSees(dir), elsewhere: true }, asGitSees(linked), unknown(moved)]]); // dir is its Git folder's place
    expect([log, worktrees[0].head, worktrees[0].files]).toEqual([log, own, 1]); // its files are cw-files's
    const read = await readLog(gitIn(log), none, 100, still, worktrees);
    expect([log, ids(read).includes(own), ids(read).includes(make(linked, ["rev-parse", "HEAD"]))]).toEqual([log, true, true]);
  }
});

test("readLog: an uncommitted row for each dirty worktree with no filter, only for listed HEADs with a Branch filter, and none with another", async () => {
  const { dir, g, commit } = newRepo("dirty");
  const c1 = commit("c1");
  g("switch", "-q", "-c", "side"); const c2 = commit("c2");
  g("switch", "-q", "-c", "other", c1); const c3 = commit("c3");
  g("switch", "-q", "main");
  const at = (name) => join(ROOT, `dirty-${name}`);
  make(dir, ["worktree", "add", "-q", at("side"), "side"]); writeFileSync(join(at("side"), "a"), "x");
  make(dir, ["worktree", "add", "-q", "--detach", at("c3"), c3]); writeFileSync(join(at("c3"), "a"), "x"); writeFileSync(join(at("c3"), "b"), "x");
  make(dir, ["worktree", "add", "-q", "--detach", at("unborn")]); make(at("unborn"), ["switch", "-q", "--orphan", "unborn"]); writeFileSync(join(at("unborn"), "a"), "x");
  make(dir, ["worktree", "add", "-q", "--detach", at("clean"), c1]);
  make(dir, ["worktree", "add", "-q", "--detach", at("unknown"), c2]); writeFileSync(join(at("unknown"), "a"), "x");
  const hide = (args, answer) => (args.includes(at("unknown")) && asks(args, "--show-prefix") ? { code: 0, stdout: "false\n", stderr: "" } : answer());
  const { worktrees } = await look(gitIn(dir, hide), still);
  expect(worktrees.find(({ path }) => path === at("unknown"))).toEqual(unknown(at("unknown")));
  const wip = ({ path, head, files }) => ({ uncommitted: true, oid: `wip:${path}`, parents: head ? [head] : [], path, files });
  const shape = (rows) => rows.map((row) => (row.uncommitted ? row : row.oid));
  const read = (filter, limit = 100) => readLog(gitIn(dir), { ...none, ...filter }, limit, still, worktrees);

  // Each row just before its HEAD's commit; first, in the list's order, if that isn't in the rows (unless a Branch filter).
  const dirty = worktrees.filter(({ files }) => files);
  expect(dirty.map(({ path }) => path).toSorted()).toEqual([at("side"), at("c3"), at("unborn")].toSorted());
  const expected = (commits, filtered = false) => [
    ...(filtered ? [] : dirty.filter(({ head }) => !commits.includes(head)).map(wip)),
    ...commits.flatMap((oid) => [...dirty.filter(({ head }) => head === oid).map(wip), oid]),
  ];
  const all = await read({});
  const commits = ids(all).filter((oid) => !oid.startsWith("wip:"));
  expect(commits.toSorted()).toEqual([c1, c2, c3].toSorted());
  expect(shape(all.rows)).toEqual(expected(commits));
  expect(all.rows[0]).toEqual({ uncommitted: true, oid: `wip:${at("unborn")}`, parents: [], path: at("unborn"), files: 1 });
  expect([all.lanes, all.plain, all.more]).toEqual([lanes(all.rows, all.mainTip), null, false]); // the lines are drawn for the final rows
  const one = await read({}, 1); // not counted in the limit, and first when their HEAD isn't listed
  expect([shape(one.rows), one.more]).toEqual([expected(commits.slice(0, 1)), true]);
  const branch = await read({ refs: ["refs/heads/side"] });
  expect(shape(branch.rows)).toEqual(expected([c2, c1], true));
  const both = await read({ refs: [c3, "refs/heads/side"] });
  expect(shape(both.rows)).toEqual(expected(ids(both).filter((oid) => !oid.startsWith("wip:")), true));
  expect(both.rows.filter((row) => row.uncommitted).length).toBe(2);
  for (const filter of [{ text: "c" }, { author: "Test" }, { agent: true }, { since: "2000-01-01" }, { path: "a" }]) {
    expect([filter, (await read(filter)).rows.some((row) => row.uncommitted)]).toEqual([filter, false]);
  }
  // No uncommitted row: the same rows and lanes as with no worktree that has changes.
  const clean = worktrees.map((worktree) => ({ ...worktree, files: worktree.files === null ? null : 0 }));
  const plain = await readLog(gitIn(dir), none, 100, still, clean);
  expect(plain).toEqual({ ...all, rows: all.rows.filter((row) => !row.uncommitted), lanes: lanes(plain.rows, plain.mainTip) });
});

test("readLog: both line limits count the uncommitted rows, lanes run once after the last pause, and 61 worktrees add no command", async () => {
  const { dir, commit } = newRepo("limits");
  const one = commit("one");
  const row = (i, parents) => `${[String(i).padStart(40, "0"), parents, "A", "", "", "", "", ""].join("\0")}\0`;
  const onLog = (count, parents = () => "") => (args, answer) => (asks(args, "log") ? { ...answer(), stdout: Array.from({ length: count }, (_, i) => row(i, parents(i))).join("") } : answer());
  const dirty = (count) => Array.from({ length: count }, (_, i) => ({ path: `/w${i}`, ref: null, head: one, files: 1 }));
  const read = async (change, worktrees) => { const r = await readLog(gitIn(dir, change), none, 6000, still, worktrees); return [r.plain, r.rows.length]; };
  expect(await read(onLog(LINE_ROWS - 2), dirty(2))).toEqual([null, LINE_ROWS]);
  expect(await read(onLog(LINE_ROWS - 2), dirty(3))).toEqual(["rows", LINE_ROWS + 1]);
  const parents = (count) => () => Array.from({ length: count }, (_, i) => `${i}`.padStart(40, "f")).join(" ");
  expect(await read(onLog(1, parents(LINE_PARENTS - 1)), dirty(1))).toEqual([null, 2]); // each row's line to its HEAD is a parent
  expect(await read(onLog(1, parents(LINE_PARENTS - 1)), dirty(2))).toEqual(["parents", 3]);

  // lanes() checks its `shown` (8) first, so each call of Number.isInteger with 8 is one run of lanes.
  const { isInteger } = Number, runs = [];
  let pauses = 0;
  Number.isInteger = (value) => { if (value === 8) runs.push(pauses); return isInteger(value); };
  try { await readLog(gitIn(dir), none, 10, async () => { pauses++; }, dirty(2)); } finally { Number.isInteger = isInteger; }
  expect([runs, pauses]).toEqual([[3], 3]);

  let now = 0, most = 0, commands = 0;
  const counting = async (args, answer) => { commands++; most = Math.max(most, ++now); await Bun.sleep(1); now--; return answer(); };
  const many = await readLog(gitIn(dir, counting), none, 10, still, dirty(61));
  const withMany = commands;
  await readLog(gitIn(dir, counting), none, 10, still);
  expect([many.rows.length, most, withMany]).toEqual([62, 2, commands - withMany]); // HEAD and the remote's state, then one at a time
});

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
  expect([...new Set(calls.map((args) => subcommand(args)[0]))].sort()).toEqual(["for-each-ref", "log", "remote", "rev-list", "rev-parse", "status", "symbolic-ref", "worktree"]);
});
