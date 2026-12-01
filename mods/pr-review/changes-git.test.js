// A picked file's diff in Changes, read by real Git in throwaway repos (changes-setup.js says how, and how the rest works).
import { describe, test, expect, beforeEach, afterEach, afterAll } from "bun:test";
import { chmodSync, mkdirSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { w, view, cx, kindOf, settle, draw, open, c, d, picked, click, pick, says, rowsOf, realGit, everything, begin, end } from "./changes-setup.js";
import { words } from "../sidebar-setup.js";

const real = realGit(), { home, run, git, put, config, repo, commit } = real;
beforeEach(begin);
afterEach(end);
afterAll(real.remove);

async function openReal(dir) {
  const before = everything(dir);
  await open({ cwd: dir, exec: async (args, { cwd }) => run(cwd, args) });
  expect(everything(dir)).toEqual(before); // its first reads wrote nothing: a plain status would rewrite the index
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
  });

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
    expect(rowsOf()).toEqual([["U", "Conflict", "f"], ["U", "Conflict", "kept"]]);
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
});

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
    config();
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
});
