// A commit's details (log-detail.js) with real Git in throwaway repos (changes-setup.js's realGit, whose configs turn
// background maintenance off), and in this project's own repo for its real merges (log-setup.js's readerOf).
import { setDefaultTimeout, test, expect, afterAll, afterEach } from "bun:test";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { realGit, everything, NO_MAINTENANCE } from "./changes-setup.js";
import { hostile } from "./hostile-setup.js";
import { READ } from "./git-read.js";
import { allowed, readerOf } from "./log-setup.js";
const { commitMessage, compare, holding, loadView, views } = await import("./log-detail.js"); // after the stand-ins

setDefaultTimeout(60000); // real Git is slow on a busy machine
const real = realGit(), { home, run, git, put, config, repo, commit, program, ran, forget } = real;
const { person, clone } = hostile(real);
afterEach(() => { config(); forget(); });
afterAll(real.remove);

// Git as the log runs it (READ first), only with commands the read-only check allows. Each call is kept.
let calls = [];
const reader = (dir, who = home) => async (args) => {
  if (!allowed(args)) throw new Error(`not read-only: ${JSON.stringify(args)}`);
  calls.push(args);
  return run(dir, [...READ, ...args], who);
};
const head = (dir) => git(dir, "rev-parse", "HEAD").trim();
const save = (dir, files, message) => { put(dir, files); commit(dir, message); return head(dir); };
const parentsOf = (dir, oid) => git(dir, "log", "-1", "--format=%P", oid).trim().split(" ").filter(Boolean);
const shown = (got) => got.files?.map((f) => [f.path, f.status, f.rows.filter((r) => r.kind !== "hunk").map((r) => `${{ add: "+", del: "-", context: " " }[r.kind]}${r.text}`)]) ?? got;
const named = (list) => list.map(({ id, name }) => [id, name]);

test("an ordinary commit has one view, its parent's; the first commit has one too, against nothing; and its message is whole", async () => {
  const dir = repo("plain"), read = reader(dir);
  const one = save(dir, { a: "1\n" }, "one"), two = save(dir, { a: "2\n", b: "new\n" }, "two\n\nwhy it changed\n\n  indented");
  const first = await views(read, { oid: one, parents: [] }), second = await views(read, { oid: two, parents: [one] });
  expect([named(first), named(second)]).toEqual([[["parent", "Changes"]], [["parent", "Changes"]]]);
  expect([shown(await loadView(read, first[0])), shown(await loadView(read, second[0]))])
    .toEqual([[["a", "added", ["+1"]]], [["a", "modified", ["-1", "+2"]], ["b", "added", ["+new"]]]]);
  expect([await commitMessage(read, two), await commitMessage(read, one)]).toEqual(["two\n\nwhy it changed\n\n  indented", "one"]);
});

// main and side each change f's second line; the merge keeps neither, by hand. clean: a merge of another file, untouched.
function merges(name) {
  const dir = repo(name);
  save(dir, { f: "a\nb\nc\n", g: "1\n" }, "base");
  git(dir, "switch", "-qc", "side");
  save(dir, { f: "a\nside\nc\n" }, "side");
  git(dir, "switch", "-qc", "other", "main");
  save(dir, { g: "2\n" }, "other");
  git(dir, "switch", "-q", "main");
  save(dir, { f: "a\nmain\nc\n" }, "main");
  run(dir, ["merge", "-q", "--no-edit", "side"]); // it stops at the conflict
  const byHand = save(dir, { f: "a\nmade by hand\nc\n" }, "merge side");
  git(dir, "merge", "-q", "--no-edit", "other");
  return { dir, byHand, clean: head(dir) };
}

test("a merge with nothing changed by hand has a view for each parent; one resolved by hand has Conflicts first, with the hand-made line", async () => {
  const { dir, byHand, clean } = merges("merges"), read = reader(dir);
  const [main, other] = parentsOf(dir, clean), plain = await views(read, { oid: clean, parents: [main, other] });
  expect(named(plain)).toEqual([["parent", `Parent 1 · ${main.slice(0, 7)}`], ["parent", `Parent 2 · ${other.slice(0, 7)}`]]);
  expect([shown(await loadView(read, plain[0])), shown(await loadView(read, plain[1]))]).toEqual([[["g", "modified", ["-1", "+2"]]], [["f", "modified", [" a", "-b", "+made by hand", " c"]]]]);
  calls = [];
  const parents = parentsOf(dir, byHand), got = await views(read, { oid: byHand, parents });
  expect(named(got)).toEqual([["conflicts", "Conflicts"], ...parents.map((p, i) => ["parent", `Parent ${i + 1} · ${p.slice(0, 7)}`])]);
  expect(shown(await loadView(read, got[0]))[0][2]).toContain("+made by hand");
  expect(calls.filter((args) => args.includes("--remerge-diff")).length).toBe(1); // views and loadView share it
});

// Known limit: --remerge-diff makes its objects in a folder of its own inside .git/objects, and removes it, so that
// folder's time changes. No file is left or changed.
test("reading a merge's conflicts leaves nothing in its repo: only .git/objects' own time changes", async () => {
  const { dir, byHand } = merges("merges-untouched"), read = reader(dir);
  const before = everything(dir), got = await views(read, { oid: byHand, parents: parentsOf(dir, byHand) });
  await loadView(read, got[0]);
  const after = everything(dir), changed = after.filter((entry, i) => JSON.stringify(entry) !== JSON.stringify(before[i]));
  expect([got[0].id, ran(), after.length === before.length, changed.map(([path, is]) => [path, is])]).toEqual(["conflicts", [], true, [[".git/objects", "folder"]]]);
});

// base, side and main each change f; the merge is resolved by hand. attrs: base's .gitattributes. init: git init's options.
function handMerge(name, attrs, init = []) {
  const dir = join(home, name);
  mkdirSync(dir);
  git(dir, "init", "-q", ...init);
  save(dir, { f: "a\nb\nc\n", ...(attrs && { ".gitattributes": attrs }) }, "base");
  git(dir, "switch", "-qc", "side");
  save(dir, { f: "a\nside\nc\n" }, "side");
  git(dir, "switch", "-q", "main");
  save(dir, { f: "a\nmain\nc\n" }, "main");
  run(dir, ["merge", "-q", "--no-edit", "side"]); // it stops at the conflict
  return { dir, oid: save(dir, { f: "a\nby hand\nc\n" }, "merge") };
}
// A merge driver in the person's own config. While it runs, Git puts its .merge_file_* files in the top folder.
const DRIVER = `[merge "pick"]\n\tdriver = "echo merge-driver >> '${join(home, "ran")}'; exit 0"\n`;

test("Conflicts never runs a merge driver the person set up, whichever .gitattributes names it, in SHA-1 and SHA-256 repos; without --attr-source it runs", async () => {
  const committed = handMerge("driver", "f merge=pick\n"), workOnly = handMerge("driver-work", null), emptied = handMerge("driver-emptied", "f merge=pick\n");
  const sha256 = handMerge("driver-256", "f merge=pick\n", ["--object-format=sha256"]);
  put(workOnly.dir, { ".gitattributes": "f merge=pick\n" });
  put(emptied.dir, { ".gitattributes": "" });
  config(DRIVER);
  const each = [];
  for (const { dir, oid } of [committed, workOnly, emptied, sha256]) {
    const top = statSync(dir).mtimeMs, got = await views(reader(dir), { oid, parents: parentsOf(dir, oid) });
    const [[, , lines]] = shown(await loadView(reader(dir), got[0]));
    each.push([got.map(({ id }) => id), lines.includes("+by hand"), statSync(dir).mtimeMs === top]);
  }
  expect([each, ran()]).toEqual([Array(4).fill([["conflicts", "parent", "parent"], true, true]), []]);
  const [conflicts] = await views(reader(committed.dir), { oid: committed.oid, parents: parentsOf(committed.dir, committed.oid) });
  const top = statSync(committed.dir).mtimeMs;
  run(committed.dir, [...READ, ...conflicts.args.filter((arg) => !arg.startsWith("--attr-source="))]);
  expect([ran(), statSync(committed.dir).mtimeMs === top]).toEqual([["merge-driver"], false]); // so the test can fail
});

test("Conflicts has SAFE_DIFF: a textconv (cached) and diff.external the person set up never run in --remerge-diff, and no notes are written; without it textconv runs", async () => {
  const { dir, oid } = handMerge("conflicts-conv", null);
  put(dir, { ".git/info/attributes": "f diff=up\n" }); // the person's own attributes, which the empty tree doesn't replace
  for (const [key, value] of [["diff.up.textconv", program("textconv")], ["diff.up.cachetextconv", "true"], ["diff.external", program("external")]]) git(dir, "config", key, value);
  const got = await views(reader(dir), { oid, parents: parentsOf(dir, oid) });
  for (const each of got) await loadView(reader(dir), each);
  expect([got[0].id, ran(), existsSync(join(dir, ".git/refs/notes"))]).toEqual(["conflicts", [], false]);
  run(dir, [...READ, ...got[0].args.filter((arg) => arg !== "--no-textconv")]);
  expect(ran()).toEqual(["textconv"]); // so the test can fail
});

test("a new clone whose HEAD is a merge resolved by hand, naming merge=, filter= and diff= drivers: nothing runs and only .git/objects' time changes; with the person's drivers set up, still nothing, and without READ's options they run", async () => {
  const made = handMerge("author-c", "* merge=m filter=x diff=up\n"), cloner = join(home, "cloner");
  put(cloner, { ".gitconfig": NO_MAINTENANCE });
  const dir = join(home, "clone-c");
  expect(run(home, ["clone", "-q", `file://${made.dir}`, dir], cloner).code).toBe(0);
  forget();
  const readAll = async (more = [compare(made.oid)]) => {
    const read = reader(dir, cloner), got = await views(read, { oid: made.oid, parents: parentsOf(dir, made.oid) });
    await commitMessage(read, made.oid);
    await holding(read, made.oid);
    for (const each of [...got, ...more]) await loadView(read, each);
    return got;
  };
  const before = everything(dir), got = await readAll(), after = everything(dir);
  const changed = after.filter((entry, i) => JSON.stringify(entry) !== JSON.stringify(before[i])).map(([path]) => path);
  expect([got.map(({ id }) => id), ran(), changed, after.length === before.length]).toEqual([["conflicts", "parent", "parent"], [], [".git/objects"], true]);
  put(cloner, { ".gitconfig": `${NO_MAINTENANCE}[merge "m"]\n\tdriver = "${program("merge")}"\n[filter "x"]\n\tclean = "${program("clean")}"\n\tsmudge = "${program("smudge")}"\n[diff "up"]\n\ttextconv = "${program("textconv")}"\n` });
  await readAll([]); // not Compare: Git runs the person's own clean filter to compare the working tree
  expect(ran()).toEqual([]);
  run(dir, [...READ, ...got[0].args.filter((arg) => !arg.startsWith("--attr-source=") && arg !== "--no-textconv")], cloner);
  expect(ran()).toEqual(expect.arrayContaining(["merge", "textconv"])); // so the test can fail
});

test("a Conflicts check that fails in any way (an old Git's 128 or 129, another code, an error such as a time limit, or the empty tree's lookup) shows only the parents; a merge of three has three parents and never asks", async () => {
  const { dir, byHand } = merges("merges-old"), read = reader(dir), parents = parentsOf(dir, byHand);
  const fails = [...[128, 129, 1, 255].map((code) => () => ({ code, stdout: "", stderr: "error: unknown option `attr-source'" })), () => { throw new Error("timed out"); }];
  for (const fail of fails) {
    for (const which of ["--remerge-diff", "hash-object"]) {
      const old = async (args) => (args.includes(which) ? fail() : read(args));
      expect([which, named(await views(old, { oid: byHand, parents })).map(([id]) => id)]).toEqual([which, ["parent", "parent"]]);
    }
  }
  for (const name of ["x", "y", "z"]) { git(dir, "switch", "-qc", name, "main"); save(dir, { [name]: `${name}\n` }, name); }
  git(dir, "switch", "-q", "x");
  git(dir, "merge", "-q", "--no-edit", "y", "z");
  const three = head(dir);
  calls = [];
  const got = await views(read, { oid: three, parents: parentsOf(dir, three) });
  expect([got.map(({ id }) => id), calls]).toEqual([["parent", "parent", "parent"], []]);
  expect(shown(await loadView(read, got[2]))).toEqual([["x", "added", ["+x"]], ["y", "added", ["+y"]]]);
});

test("a diff over 2,000,000 characters, though Git gave all of it, is too large to preview; so is a merge's Conflicts, read once", async () => {
  const big = `diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-x\n+${"y".repeat(2100000)}\n`, oid = "a".repeat(40), parents = ["b".repeat(40), "c".repeat(40)];
  calls = [];
  const fake = async (args) => { calls.push(args); return { code: 0, stdout: args.includes("hash-object") ? `${"d".repeat(40)}\n` : big, stderr: "" }; };
  const got = await views(fake, { oid, parents });
  expect([await loadView(fake, got[1]), got[0].id, await loadView(fake, got[0])]).toEqual([{ say: "Too large to preview" }, "conflicts", { say: "Too large to preview" }]);
  expect(calls.filter((args) => args.includes("--remerge-diff")).length).toBe(1);
});

const here = readerOf(import.meta.dir);
for (const short of ["b15bdbd", "ec8b079", "c951ab4"]) {
  const found = here.sync(["rev-parse", "--verify", "--quiet", `${short}^{commit}`]);
  test.skipIf(found.code !== 0)(`this repo's merge ${short} has Conflicts first (skipped when a shallow clone hasn't got it)`, async () => {
    const oid = found.stdout.trim(), parents = here.sync(["log", "--max-count=1", "--format=%P", oid]).stdout.trim().split(" ");
    expect([parents.length, (await views(here.git, { oid, parents }))[0].id]).toEqual([2, "conflicts"]);
  });
}

test("holding: the first six branches and remote branches that have the commit, and how many more; never a remote's HEAD", async () => {
  const dir = repo("held"), read = reader(dir), one = save(dir, { a: "1\n" }, "one");
  for (const name of ["b1", "b2", "b3", "b4", "b5", "b6"]) git(dir, "branch", name);
  git(dir, "update-ref", "refs/remotes/origin/main", one);
  git(dir, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  git(dir, "tag", "v1");
  git(dir, "switch", "-qc", "alone");
  const two = save(dir, { a: "2\n" }, "two");
  expect([await holding(read, one), await holding(read, two)])
    .toEqual([{ names: ["alone", "b1", "b2", "b3", "b4", "b5"], more: 3 }, { names: ["alone"], more: 0 }]);
});

test("compare: diff <ID> against the working tree, with READ; new files aren't compared, and it says so", async () => {
  const dir = repo("compare"), one = save(dir, { a: "1\n" }, "one");
  const two = save(dir, { a: "2\n" }, "two");
  put(dir, { a: "3\n" });
  const view = compare(one);
  expect(view.args.slice(view.args.indexOf("diff")).filter((arg) => !arg.startsWith("-"))).toEqual(["diff", one]);
  calls = [];
  const got = await loadView(reader(dir), view);
  expect([shown(got), got.note, calls.find((args) => args.includes("diff")).at(-2)]).toEqual([[["a", "modified", ["-1", "+3"]]], null, one]);
  put(dir, { "new.txt": "x\n" });
  expect((await loadView(reader(dir), view)).note).toBe("New files aren't compared");
  put(dir, { a: "2\n" });
  expect(await loadView(reader(dir), compare(two))).toEqual({ say: "Only new files differ, and they aren't compared" });
});

test("every diff has SAFE_DIFF: a textconv, a diff driver and diff.external never run, and no notes are written; without them they do", async () => {
  const dir = repo("drivers"), one = save(dir, { "f.x": "1\n", "f.run": "1\n", ".gitattributes": "*.x diff=up\n*.run diff=run\n" }, "one");
  const two = save(dir, { "f.x": "2\n", "f.run": "2\n" }, "two");
  for (const [key, value] of [["diff.up.textconv", program("textconv")], ["diff.up.cachetextconv", "true"], ["diff.run.command", program("command")], ["diff.external", program("external")]]) git(dir, "config", key, value);
  const [view] = await views(reader(dir), { oid: two, parents: [one] }), [root] = await views(reader(dir), { oid: one, parents: [] });
  for (const each of [view, root, compare(one)]) await loadView(reader(dir), each);
  expect([ran(), existsSync(join(dir, ".git/refs/notes"))]).toEqual([[], false]);
  run(dir, [...READ, ...view.args.filter((arg) => !["--no-ext-diff", "--no-textconv"].includes(arg))]);
  expect(ran()).not.toEqual([]); // so the test can fail
});

test("in a new clone of a repo someone else made, every detail read runs nothing and writes nothing; in its Git folders, Git refuses", async () => {
  const { dir, inTraps } = clone("clone"), snapshot = () => [...everything(dir), ...everything(person)], before = snapshot();
  const all = async (folder) => {
    const read = reader(folder, person), oid = git(dir, "rev-parse", "HEAD").trim(), parents = parentsOf(dir, oid);
    const tried = async (work) => { try { await work(); return "read"; } catch { return "refused"; } };
    const list = await views(read, { oid, parents }).catch(() => []);
    return [await tried(() => commitMessage(read, oid)), await tried(() => holding(read, oid)),
      ...(await Promise.all([...list, compare(oid)].map((each) => tried(() => loadView(read, each)))))];
  };
  expect(await all(dir)).toEqual(["read", "read", "read", "read"]);
  for (const folder of inTraps) expect([folder, (await all(folder)).every((x) => x === "refused")]).toEqual([folder, true]);
  expect([ran(), snapshot()]).toEqual([[], before]);
});

test("the details say Git's first line, and that an answer too large is too much for Git to show", async () => {
  const oid = "a".repeat(40), why = (p) => p.then(() => null, (e) => e.message);
  const fails = async () => ({ code: 128, stdout: "", stderr: "warning: a\nfatal: b\n" });
  const huge = async () => ({ code: 0, stdout: "x".repeat(2796203), stderr: "" }); // 3 bytes a character could reach Herdr's 8 MB
  const got = await Promise.all([commitMessage(fails, oid), holding(fails, oid), loadView(fails, { id: "parent", args: ["diff"] }),
    loadView(fails, { id: "work", args: ["diff"] }), commitMessage(huge, oid), holding(huge, oid)].map(why));
  expect(got).toEqual([...Array(4).fill("warning: a"), ...Array(2).fill("That's too much for Git to show at once")]);
});
