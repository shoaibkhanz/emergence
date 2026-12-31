// What Changes reads, with real Git in throwaway repos (changes-setup.js says how, and how the rest works).
import { describe, test, expect, beforeEach, afterEach, afterAll } from "bun:test";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { w, view, cx, kindOf, settle, draw, open, c, d, picked, click, pick, says, rowsOf, realGit, everything, begin, end } from "./changes-setup.js";
import { hostile } from "./hostile-setup.js";
import { words } from "../sidebar-setup.js";
import { readHover } from "../spaces-plus/git-hover.js";
import { SAFE_DIFF, diffOf } from "./changes-lib.js";
import { READ, isMergeCheck } from "./git-read.js";

const real = realGit(), { home, run, git, put, config, repo, commit, program, ran, forget } = real;
const { person, asPerson, clone } = hostile(real);
const option = READ.indexOf("safe.bareRepository=explicit"), READ_BEFORE = READ.filter((_, i) => i !== option && i !== option - 1);
beforeEach(begin);
afterEach(() => { config(); forget(); end(); });
afterAll(real.remove);

async function openReal(dir) {
  const before = everything(dir);
  await open({ cwd: dir, exec: async (args, { cwd }) => run(cwd, args) });
  expect(everything(dir)).toEqual(before); // a plain status would rewrite the index
  expect(c().cur.id).toEqual({ repo: dir, machine: null });
}
// Picks a file, and checks that reading it, and the list, wrote nothing at all. → what it draws, or says instead.
async function reads(dir, path) {
  const before = everything(dir);
  await pick(path);
  view.refreshChanges(cx);
  await settle();
  const after = everything(dir);
  expect([path, after]).toEqual([path, before]);
  expect(after.filter(([name]) => name.endsWith(".lock"))).toEqual([]);
  const f = picked();
  expect(f.file).toBe(path);
  expect(c().cur.error ?? f.error ?? null).toBeNull();
  return f.say ?? (f.binary ? words(draw()).find((x) => x.startsWith("Binary")) : f.rows.filter((r) => r.kind !== "hunk").map((r) => ({ add: "+", del: "-", context: " " })[r.kind] + r.text).join("|"));
}
async function readsAll(dir, paths) {
  const got = {};
  for (const path of paths) got[path] = await reads(dir, path);
  return got;
}

describe("a picked file's diff, read by real Git", () => {
  test("every kind of file, each showing exactly itself, and these reads write nothing", async () => {
    const dir = repo("kinds"), tracked = ["both", "x", ":(top)x", "a.js", "*.js", "-n", "gone", "touched"];
    put(dir, { ...Object.fromEntries(tracked.map((f) => [f, `${f} 1\n`])), logo: Buffer.from([0, 1]), "t.x": "one\n", ".gitattributes": "*.x diff=up\n" });
    git(dir, "--literal-pathspecs", "add", "--", ...tracked, "logo", "t.x", ".gitattributes");
    git(dir, "commit", "-qm", "first");
    git(dir, "config", "diff.up.textconv", "cat"); // a diff would cache what this makes, in refs/notes/textconv
    git(dir, "config", "diff.up.cachetextconv", "true");
    put(dir, { both: "both 1\nstaged\n" });
    git(dir, "add", "both");
    put(dir, { both: "both 1\nstaged\nthen not\n", ...Object.fromEntries(["x", ":(top)x", "a.js", "*.js", "-n"].map((f) => [f, `${f} 2\n`])), logo: Buffer.from([0, 2]), "t.x": "two\n" });
    rmSync(join(dir, "gone"));
    utimesSync(join(dir, "touched"), new Date(1e12), new Date(1e12)); // a plain status would write this in the index
    put(dir, { "-": "dash\n", "café.txt": "coffee\n", "line\nbreak": "two lines\n", empty: "", "new.bin": Buffer.from([0, 3]), null: "a file\n", huge: "x".repeat(400001) });
    mkdirSync(join(dir, "inner"));
    git(join(dir, "inner"), "init", "-q");
    put(join(dir, "inner"), { f: "inner\n" });
    const outside = join(home, "outside"), plain = join(home, "plain");
    mkdirSync(outside);
    mkdirSync(plain);
    put(outside, { null: "SECRET\n" });
    symlinkSync(outside, join(dir, "link"));
    symlinkSync(plain, join(dir, "link-2"));
    await openReal(dir);
    const wants = { both: " both 1|+staged|+then not", x: "-x 1|+x 2", ":(top)x": "-:(top)x 1|+:(top)x 2", "a.js": "-a.js 1|+a.js 2", "*.js": "-*.js 1|+*.js 2", "-n": "-n 1|+-n 2".replace("-n 1", "--n 1"),
      gone: "-gone 1", "t.x": "-one|+two", "-": "+dash", "café.txt": "+coffee", "line\nbreak": "+two lines", null: "+a file",
      empty: "Empty file", "inner/": "A separate Git repo", huge: "Too large to preview", logo: "Binary file not shown.", "new.bin": "Binary file not shown.",
      link: "A folder, or a link to one", "link-2": "A folder, or a link to one" };
    expect(await readsAll(dir, Object.keys(wants))).toEqual(wants);
    expect(d().files.map((f) => f.file).sort()).toEqual(Object.keys(wants).sort()); // "touched" isn't listed: nothing changed in it
    expect(words(draw())).not.toContain("SECRET");
  }, 20000);

  test("a conflict shows its diff with HEAD, and says so in words", async () => {
    const dir = repo("conflict");
    put(dir, { f: "base\n", kept: "base\n" });
    commit(dir);
    git(dir, "switch", "-qc", "side");
    git(dir, "rm", "-q", "kept");
    put(dir, { f: "side\n" });
    commit(dir);
    git(dir, "switch", "-q", "main");
    put(dir, { f: "main\n", kept: "main\n" });
    commit(dir);
    expect(run(dir, ["merge", "side"]).code).toBe(1);
    await openReal(dir);
    expect(rowsOf()).toEqual([["f", "Conflict", "U"], ["kept", "Conflict", "U"]]);
    expect(await reads(dir, "f")).toBe("+<<<<<<< HEAD| main|+=======|+side|+>>>>>>> side");
    expect(await reads(dir, "kept")).toBe("Same as the last commit"); // deleted on the other side
  });

  test("a repo with no commits, and files staged and then undone", async () => {
    const dir = repo("unborn");
    put(dir, { staged: "1\n", gone: "1\n", fresh: "new\n" });
    git(dir, "add", "staged", "gone");
    put(dir, { staged: "2\n" });
    rmSync(join(dir, "gone"));
    await openReal(dir);
    expect(says()).toContain("No commits yet");
    const before = w.runs.length;
    expect(await reads(dir, "gone")).toBe("Deleted before its first commit");
    expect(w.runs.slice(before).filter((r) => kindOf(r.args) === "diff")).toEqual([]);
    expect([await reads(dir, "staged"), await reads(dir, "fresh")]).toEqual(["+2", "+new"]);
    rmSync(join(dir, "fresh"));
    put(dir, { gone: "1\n" });
    commit(dir);
    put(dir, { staged: "3\n", added: "1\n" });
    git(dir, "add", "-A");
    put(dir, { staged: "2\n" });
    rmSync(join(dir, "added"));
    view.refreshChanges(cx);
    await settle();
    expect([await reads(dir, "staged"), await reads(dir, "added")]).toEqual(["Same as the last commit", "Deleted before its first commit"]);
  });

  test("a file that's gone by the time it's read is an error, not an empty file", async () => {
    const dir = repo("race");
    put(dir, { f: "1\n", g: "1\n" });
    await openReal(dir);
    rmSync(join(dir, "f"));
    await pick("f");
    expect(says()).toEqual(expect.arrayContaining(["error: Could not access './f'", "Try again"]));
    expect(says()).not.toContain("Empty file");
    await click("changes-retry");
    expect([picked().file, says().includes("error: Could not access './f'")]).toEqual(["g", false]); // the list moved on
  });

  test("an fsmonitor program in an ordinary repo's own config never runs; without READ's core.fsmonitor=false, it does", async () => {
    const watched = (name) => {
      const dir = repo(name);
      put(dir, { f: "1\n" });
      commit(dir);
      git(dir, "config", "core.fsmonitor", program("fsmonitor"));
      put(dir, { f: "2\n", g: "new\n" });
      forget();
      return dir;
    };
    const dir = watched("fsmonitor");
    await openReal(dir);
    expect([await reads(dir, "f"), await reads(dir, "g"), ran()]).toEqual(["-1|+2", "+new", []]);
    const at = READ.indexOf("core.fsmonitor=false"), without = READ.filter((_, i) => i !== at && i !== at - 1), other = watched("fsmonitor without the option");
    await open({ cwd: other, exec: async (args, { cwd }) => run(cwd, [...without, ...args.slice(READ.length)]) });
    expect([d().files.length, ran()]).toEqual([2, ["fsmonitor"]]);
  });
});

describe("a name that isn't UTF-8: Latin-1's caf\u00e9.txt", () => {
  const NAME = "caf\ufffd.txt", bytes = (dir) => Buffer.concat([Buffer.from(`${dir}/caf`), Buffer.from([0xe9]), Buffer.from(".txt")]);
  const canWrite = (() => { try { writeFileSync(bytes(home), ""); rmSync(bytes(home)); return true; } catch { return false; } })();
  // Committed without its file, by a patch that quotes its name, so any file system can do it.
  function latin(name) {
    const dir = repo(name);
    put(dir, { f: "1\n" });
    commit(dir);
    put(home, { "latin.patch": 'diff --git "a/caf\\351.txt" "b/caf\\351.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\351.txt"\n@@ -0,0 +1 @@\n+committed\n' });
    git(dir, "apply", "--cached", join(home, "latin.patch"));
    git(dir, "commit", "-qm", "2");
    expect(git(dir, "ls-tree", "--name-only", "HEAD")).toBe('"caf\\351.txt"\nf\n');
    return dir;
  }
  async function saysNoPreview(dir) { // not openReal(): everything() can't read such a file
    await open({ cwd: dir, exec: async (args, { cwd }) => run(cwd, args) });
    await pick(NAME);
    expect([picked()?.file, picked()?.say, picked()?.error, w.runs.filter((r) => kindOf(r.args) === "diff")]).toEqual([NAME, "No preview", null, []]);
  }
  test("in the repo where it was committed, with its file missing, and in a clone, whether or not that could write it", async () => {
    const dir = latin("latin"), clone = join(home, "latin clone");
    await saysNoPreview(dir);
    const { code } = run(home, ["clone", "-q", `file://${dir}`, clone]);
    if (canWrite) rmSync(bytes(clone));
    expect(code).toBe(canWrite ? 0 : 128);
    await saysNoPreview(clone);
  }, 20000);
  test.skipIf(!canWrite)("changed, staged and new files (skipped where the file system refuses such a name, as macOS's does)", async () => {
    const dir = latin("latin changed"), fresh = repo("latin fresh");
    writeFileSync(bytes(dir), "changed\n");
    await saysNoPreview(dir);
    git(dir, "add", "-A");
    await saysNoPreview(dir);
    writeFileSync(bytes(fresh), "new\n");
    await saysNoPreview(fresh);
    for (const at of [dir, fresh]) rmSync(bytes(at));
  }, 20000);
});

describe("a changed submodule", () => {
  const inSub = { "diff.up.textconv": program("textconv"), "diff.up.cachetextconv": "true" };
  const cases = {
    "diff.submodule=diff, and a cached textconv in it": { top: { "diff.submodule": "diff" }, sub: inSub },
    "the same, with diff.external in it": { top: { "diff.submodule": "diff" }, sub: { ...inSub, "diff.external": program("external") } },
    "diff.submodule=diff and diff.external, in the person's own config": { top: {}, sub: {}, person: `[diff]\n\tsubmodule = diff\n\texternal = "${program("external")}"\n` },
    "diff.submodule=log": { top: { "diff.submodule": "log" }, sub: inSub },
  };
  test.each(Object.keys(cases))("%s: nothing runs, nothing's written, and it shows the two commits' IDs", async (name) => {
    const dir = repo(`sub ${name}`), sub = join(dir, "sub"), id = () => git(sub, "rev-parse", "HEAD").trim();
    git(dir, "init", "-q", sub);
    put(sub, { "t.x": "one\n", z: "one\n", ".gitattributes": "*.x diff=up\n" });
    commit(sub);
    put(dir, { ".gitmodules": "[submodule \"sub\"]\n\tpath = sub\n\turl = ./sub\n" });
    commit(dir);
    const from = id();
    put(sub, { "t.x": "two\n", z: "two\n" });
    commit(sub);
    for (const [at, settings] of [[dir, cases[name].top], [sub, cases[name].sub]]) for (const [key, value] of Object.entries(settings)) git(at, "config", key, value);
    config(cases[name].person);
    await openReal(dir);
    expect([await reads(dir, "sub"), ran()]).toEqual([`-Subproject commit ${from}|+Subproject commit ${id()}`, []]);
  }, 20000);
});

describe("a new clone of a repo someone else made", () => {
  // Opens Changes in a folder, and by a link to it (openChanges), and picks every file listed. Then it runs both kinds of
  // diff on each file in that folder, in case it's ever listed. → [how many files were listed, its error, theirs], each time
  async function tryAll(folder, exec) {
    const got = [];
    const pickAll = async () => {
      const files = c().cur ? d().files.map((f) => f.file) : [], wrong = [];
      for (const file of files) { await pick(file); if (picked().error) wrong.push(`${file}: ${picked().error}`); }
      if (c().cur) await click("changes-worktree");
      got.push([files.length, c().cur?.error ?? c().home?.error ?? null, wrong]);
    };
    await open({ cwd: folder, exec });
    await pickAll();
    const { cur } = c();
    view.openChanges(null, { root: folder, machine: null }, cx);
    await settle();
    if (c().cur !== cur) await pickAll();
    for (const path of readdirSync(folder)) for (const untracked of [false, true]) await exec([...READ, ...diffOf({ path, letter: "M", untracked }, "abc").args], { cwd: folder });
    return got;
  }
  const asIs = async (args, { cwd }) => run(cwd, args, person);

  test("Changes runs nothing and writes nothing in it, from any folder", async () => {
    const { dir, tops, inTraps } = clone("clone"), snapshot = () => [...everything(dir), ...everything(person)];
    const before = snapshot(), refused = [0, expect.stringContaining("safe.bareRepository is 'explicit'"), []];
    for (const folder of [...tops, ...inTraps]) {
      const said = await tryAll(folder, asIs);
      expect([folder, ran(), snapshot()]).toEqual([folder, [], before]);
      expect([folder, said]).toEqual([folder, tops.includes(folder) ? [[expect.any(Number), null, []]] : [refused, refused]]);
      if (tops.includes(folder)) expect([folder, said[0][0] > 30, [...new Set(w.runs.map((r) => kindOf(r.args)).filter((kind) => kind !== "count"))].sort()]).toEqual([folder, true, ["diff", "rev-parse", "status", "worktree"]]);
    }
  }, 120000);

  test("that test can fail: without safe.bareRepository, a committed Git folder's filter runs", async () => {
    const { dir } = clone("clone without READ's option");
    await tryAll(join(dir, "trap"), async (args, { cwd }) => run(cwd, [...READ_BEFORE, ...args.slice(READ.length)], person));
    expect(ran()).toContain("clean");
  }, 60000);

  test("that test can fail: with a driver's settings, a diff without SAFE_DIFF runs its program, and writes", async () => {
    const { dir } = clone("clone without SAFE_DIFF");
    for (const [key, value] of [["diff.up.textconv", program("textconv")], ["diff.up.cachetextconv", "true"], ["diff.run.command", program("command")]]) asPerson(dir, "config", key, value);
    const before = everything(dir);
    await tryAll(dir, asIs);
    expect([ran(), everything(dir)]).toEqual([[], before]);
    await tryAll(dir, async (args, { cwd }) => run(cwd, args.filter((arg) => !SAFE_DIFF.includes(arg)), person));
    expect(ran()).toEqual(["command", "textconv"]);
    const names = (list) => list.map(([name]) => name);
    // Not the notes ref: on Linux, Git wrote only a new object, because it trusts the index entry (and so writes the ref) depending on file times.
    expect(names(everything(dir)).filter((name) => !names(before).includes(name))).not.toEqual([]);
  }, 60000);

  test("an update = !command in .gitmodules: Git refuses to read it, and Changes says so", async () => {
    const maker = repo("update maker"), part = repo("update part"), dir = join(home, "update clone");
    put(part, { f: "1\n" });
    commit(part);
    git(maker, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${part}`, "sub");
    put(maker, { f: "1\n", ".gitmodules": `${readFileSync(join(maker, ".gitmodules"), "utf8")}\tupdate = !${program("update")}\n` });
    commit(maker);
    asPerson(home, "clone", "-q", `file://${maker}`, dir);
    put(dir, { f: "2\n" });
    for (const checkedOut of [false, true]) {
      if (checkedOut) asPerson(join(dir, "sub"), "clone", "-q", `file://${part}`, ".");
      const before = everything(dir);
      await tryAll(dir, asIs);
      expect([checkedOut, ran(), everything(dir)]).toEqual([checkedOut, [], before]);
      expect(says()).toEqual(expect.arrayContaining([expect.stringContaining("invalid value for 'submodule.sub.update'"), "Try again"]));
    }
  }, 30000);
});

describe("READ's safe.bareRepository=explicit, on every read that Changes and the sidebar's Git card make", () => {
  // Each place's branch conflicts with the one others merge into, with changes and new files in it.
  const origin = join(home, "origin"), top = join(home, "ordinary"), bare = join(home, "bare.git"), unborn = join(home, "no commits");
  const PLACES = { "an ordinary repo, with a changed submodule": top, "a submodule": join(top, "sub"), "a linked worktree": join(home, "linked"), "a linked worktree of a bare repo": join(home, "from bare") };
  let made = false;
  function makePlaces() {
    if (made) return;
    made = true;
    repo("origin");
    put(origin, { f: "1\n" });
    commit(origin);
    git(home, "clone", "-q", `file://${origin}`, top);
    git(top, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${origin}`, "sub");
    commit(top);
    git(home, "clone", "-q", "--bare", `file://${origin}`, bare);
    git(top, "worktree", "add", "-q", "-b", "side", PLACES["a linked worktree"]);
    git(bare, "worktree", "add", "-q", "-b", "side", PLACES["a linked worktree of a bare repo"]);
    put(origin, { f: "theirs\n" });
    commit(origin);
    for (const at of [top, join(top, "sub")]) { git(at, "fetch", "-q"); git(at, "switch", "-qc", "work"); }
    git(bare, "fetch", "-q", "origin", "main:main");
    for (const at of Object.values(PLACES)) {
      put(at, { f: `${at}\n` });
      git(at, "commit", "-qm", "mine", "f");
      git(at, "branch", "-q", "-u", at.endsWith("bare") ? "main" : "origin/main");
      put(at, { f: "changed\n", new: "new\n", staged: "staged\n" });
      git(at, "add", "staged");
    }
    repo("no commits");
    put(unborn, { f: "1\n", new: "new\n" });
    git(unborn, "add", "f");
  }
  const card = async (dir) => {
    const asked = [];
    const facts = await readHover(async (args) => { asked.push(args); return run(dir, [...READ, ...args]); }, { cache: new Map(), sleep: () => new Promise(() => {}) }).catch((e) => e.message);
    return { asked, facts };
  };
  const name = (args) => (isMergeCheck(args) ? "merge-tree" : args[0]);
  const CARD = ["status", "symbolic-ref", "rev-parse", "rev-list", "log", "hash-object", "merge-tree"];

  test.each([...Object.entries(PLACES), ["a repo with no commits", unborn]])("in %s, each gives the same code and output without it", async (place, dir) => {
    makePlaces();
    const { asked, facts } = await card(dir);
    expect([...new Set(asked.map(name))]).toEqual(dir === unborn ? CARD.slice(0, -2) : CARD);
    if (dir !== unborn) expect(facts).toMatchObject({ push: expect.any(Number), behind: 1, conflict: { files: 1 }, status: { changed: expect.any(Number), fresh: 1 } });
    await openReal(dir);
    for (const { file } of d().files) await reads(dir, file);
    const all = [...asked.map((args) => ({ cwd: dir, args })), ...w.runs.map(({ cwd, args }) => ({ cwd, args: args.slice(READ.length) }))];
    for (const { cwd, args } of all) expect([place, args, run(cwd, [...READ, ...args])]).toEqual([place, args, run(cwd, [...READ_BEFORE, ...args])]);
  }, 20000);

  test("in a bare repo, Git refuses each of them in its own words: Changes shows them, and the card has no facts", async () => {
    makePlaces();
    const words = `fatal: cannot use bare repository '${bare}' (safe.bareRepository is 'explicit')`;
    const asked = (await card(top)).asked, merges = asked.filter(isMergeCheck), before = everything(bare);
    expect(merges.length).toBe(2);
    // hash-object needs no repository, so Git runs it in a bare one, and it writes nothing.
    const others = asked.filter((args) => args[0] !== "hash-object");
    for (const args of [["rev-parse", "--show-toplevel"], ["status"], ["worktree", "list", "--porcelain"], ...others])
      expect([args, run(bare, [...READ, ...args])]).toEqual([args, { code: 128, stdout: "", stderr: `${words}\n` }]);
    const hash = asked.find((args) => args[0] === "hash-object");
    expect(run(bare, [...READ, ...hash])).toEqual({ code: 0, stdout: "4b825dc642cb6eb9a060e54bf8d69288fbee4904\n", stderr: "" });
    expect(everything(bare)).toEqual(before);
    expect((await card(bare)).facts).toBe("git symbolic-ref exited 128");
    await open({ cwd: bare, exec: async (args, { cwd }) => run(cwd, args) });
    expect(says()).toEqual([words, "Try again"]);
  }, 20000);
});

describe("with diff.suppressBlankEmpty, every row and line number is the same as without it", () => {
  const WHERE = { "the person's config": () => config("[diff]\n\tsuppressBlankEmpty = true\n"), "the repo's config": (dir) => git(dir, "config", "diff.suppressBlankEmpty", "true") };
  // Three hunks, each with a blank line at its start and end. The first has one in its middle, and a CRLF one, too.
  const line = (n) => ([7, 9, 13, 27, 33, 47, 53].includes(n) ? "" : n === 8 ? "\r" : `line ${n}`);
  const lines = (at) => Array.from({ length: 60 }, (_, i) => at(i + 1)).flat();
  const was = { f: lines(line), fresh: [] }, now = { f: lines((n) => ([10, 30, 50].includes(n) ? [`new ${n}`, ""] : line(n))), fresh: ["", "one", "\r", "", "two", ""] };
  test.each(Object.keys(WHERE))("in %s", async (where) => {
    const dir = repo(`blank lines, ${where}`), texts = (files) => Object.fromEntries(Object.entries(files).map(([name, all]) => [name, all.map((l) => `${l}\n`).join("")]));
    put(dir, { f: texts(was).f });
    commit(dir);
    put(dir, texts(now));
    const rows = async () => {
      const got = {};
      await openReal(dir);
      for (const name of Object.keys(now)) { await reads(dir, name); got[name] = picked().rows; }
      return got;
    };
    const without = await rows(), { stdout } = run(dir, ["diff"]);
    WHERE[where](dir);
    expect(run(dir, ["diff"]).stdout).toBe(stdout.replaceAll("\n \n", "\n\n")); // it does leave the space out, but not before a CR
    expect(await rows()).toEqual(without);
    const kinds = (name, kind) => without[name].filter((r) => r.kind === kind), texted = (all, kind) => all.filter((r) => r.kind === kind && r.text === "").length;
    expect([kinds("f", "hunk").length, texted(without.f, "context"), kinds("f", "context").filter((r) => r.text === "\r").length, texted(without.f, "add")]).toEqual([3, 7, 1, 3]);
    expect([kinds("fresh", "context"), kinds("fresh", "add").map((r) => r.text)]).toEqual([[], now.fresh]); // an untracked file's lines are all added
    for (const [name, all] of Object.entries(without)) for (const r of all.filter((x) => x.kind !== "hunk"))
      expect([r, r.old && was[name][r.old - 1], r.new && now[name][r.new - 1]]).toEqual([r, r.old && r.text, r.new && r.text]);
  }, 20000);
});

test.each([["U+2028", "\u{2028}"], ["a lone CR", "\r"]])("%s in the function name in a hunk's header: its lines are there, with their own numbers", async (what, ch) => {
  const dir = repo(`header ${what}`), name = `function a${ch}b() {`, plain = "function c() {";
  // The name is in both headers of `both`, and only in the second of `second`.
  const text = (at, changed) => Array.from({ length: 40 }, (_, i) => `${i + 1 === at ? name : i ? `\t${changed && [10, 30].includes(i + 1) ? "new " : ""}${i + 1}` : plain}\n`).join("");
  put(dir, { both: text(1, false), second: text(20, false) });
  commit(dir);
  put(dir, { both: text(1, true), second: text(20, true) });
  await openReal(dir);
  for (const [path, names] of [["both", [name, name]], ["second", [plain, name]]]) {
    expect([path, (await reads(dir, path)).split("|").filter((l) => l[0] !== " ")]).toEqual([path, ["-\t10", "+\tnew 10", "-\t30", "+\tnew 30"]]);
    const { rows } = picked();
    expect([path, rows.filter((r) => r.kind === "hunk").map((r) => r.text.split(" @@ ")[1])]).toEqual([path, names]);
    expect(rows.filter((r) => ["add", "del"].includes(r.kind)).map((r) => [r.hunk, r.old, r.new])).toEqual([[0, 10, null], [0, null, 10], [1, 30, null], [1, null, 30]]);
  }
}, 20000);

describe("a file's whole change, and only its own, whatever the person's prefix settings", () => {
  const PREFIXES = [["diff.mnemonicPrefix", "true"], ["diff.noprefix", "true"], ["diff.srcPrefix", "zz/"], ["diff.dstPrefix", "yy/"]];
  const cases = [false, true].flatMap((staged) => [["no setting"], ...PREFIXES].map(([key, value]) => [key, staged ? "staged" : "not staged", value]));
  test.each(cases)("%s, %s: a file and a link swapped, a new mode, and a file and a folder swapped", async (key, staged, value) => {
    const dir = repo(`swaps ${key} ${staged}`);
    put(dir, { f: "a file\n", mode: "same\n", "p/x": `${"y".repeat(99)}\n`.repeat(5000), q: "q, a file\n", to: "" });
    symlinkSync("to", join(dir, "link"));
    commit(dir);
    if (value) config(`[diff]\n\t${key.slice("diff.".length)} = ${value}\n`);
    for (const path of ["f", "link", "p", "q"]) rmSync(join(dir, path), { recursive: true });
    symlinkSync("to", join(dir, "f"));
    put(dir, { link: "not a link\n", p: "p, a file\n", "q/x": "in q\n" });
    chmodSync(join(dir, "mode"), 0o755);
    if (staged === "staged") git(dir, "add", "-A");
    await openReal(dir);
    const wants = { f: "-a file|+to", link: "-to|+not a link", mode: "", p: "+p, a file", "p/x": "Too large to preview", q: "-q, a file", "q/x": "+in q" };
    expect(await readsAll(dir, Object.keys(wants))).toEqual(wants);
    expect(d().files.map((f) => f.file)).toEqual(Object.keys(wants));
    await pick("link");
    expect([picked().status, picked().additions, picked().deletions, picked().rows.map((r) => r.hunk)]).toEqual(["modified", 1, 1, [0, 0, 1, 1]]);
    await pick("mode");
    expect(says()).toContain("No text changes.");
  }, 20000);

  test.each([["true"], ["false"]])("with core.quotePath %s, each name Git quotes: tracked and not", async (quote) => {
    const dir = repo(`names ${quote}`), names = ["bell\x07", "b\bv\vf\f", "t\tn\nr\r", "\"q\"", "back\\slash", "\\a", "\x01\x7f", "a b/c b/a b/c", "x b/x", "café", "日本\t語", " lead", "trail ", "%41", "é"];
    git(dir, "config", "core.quotePath", quote);
    put(dir, { seed: "", ...Object.fromEntries(names.map((name) => [name, "old\n"])) });
    commit(dir);
    put(dir, Object.fromEntries(names.flatMap((name) => [[name, "new\n"], [`${name}2`, "fresh\n"]])));
    await openReal(dir);
    const listed = d().files.map((f) => f.file);
    expect(listed.length).toBe(names.length * 2);
    expect(await readsAll(dir, listed)).toEqual(Object.fromEntries(listed.map((name) => [name, name.endsWith("2") ? "+fresh" : "-old|+new"])));
  }, 20000);

  const MANY = { "2,500 empty files, with 240 tabs in each name": [2500, (i) => `${"\t".repeat(240)}${i}`, ""], "5,000 small files, with Japanese names": [5000, (i) => `日本語の書類ファイル${i}.md`, "a\n"] };
  test.each(Object.keys(MANY))("a file that replaced a folder of %s, in a merge that stopped: it's too large, as its headers are", async (what) => {
    const [count, name, text] = MANY[what], dir = repo(`many ${count}`);
    put(dir, { clash: "base\n", ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`p/${name(i)}`, text])) });
    commit(dir);
    git(dir, "switch", "-qc", "side");
    rmSync(join(dir, "p"), { recursive: true });
    put(dir, { p: "a file now\n", clash: "side\n" });
    commit(dir);
    git(dir, "switch", "-q", "main");
    put(dir, { clash: "main\n" });
    commit(dir);
    expect(run(dir, ["merge", "-q", "side"]).code).toBe(1);
    await openReal(dir);
    await pick("p");
    expect([picked().file, picked().say, picked().error]).toEqual(["p", "Too large to preview", null]);
  }, 60000);
});
