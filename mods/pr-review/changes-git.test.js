// A picked file's diff in Changes, read by real Git in throwaway repos (changes-setup.js says how the rest works). They're
// in this file's own temporary folder, with their own HOME and Git config, and none of the GIT_* variables set outside.
import { describe, test, expect, beforeEach, afterEach, afterAll } from "bun:test";
import { mkdtempSync, mkdirSync, realpathSync, readdirSync, readFileSync, lstatSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { w, view, cx, kindOf, settle, draw, open, c, d, picked, click, pick, says, rowsOf, begin, end } from "./changes-setup.js";
import { words } from "../sidebar-setup.js";

beforeEach(begin);
afterEach(end);

describe("a picked file's diff, read by real Git", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "changes-view-")));
  afterAll(() => rmSync(home, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CEILING_DIRECTORIES: home, LC_ALL: "C",
    ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((who) => [[`GIT_${who}_NAME`, "t"], [`GIT_${who}_EMAIL`, "t@example.invalid"]])) };
  const run = (cwd, args) => { const r = Bun.spawnSync(["git", ...args], { cwd, env, stdin: "ignore" }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; };
  const git = (cwd, ...args) => { const r = run(cwd, args); if (r.code) throw new Error(`git ${args.join(" ")}: ${r.stderr}`); return r.stdout; };
  // Every file and link in a folder, .git's too, with what's in it.
  const everything = (dir) => readdirSync(dir, { recursive: true }).sort().map((name) => {
    const at = join(dir, name), s = lstatSync(at);
    return [name, s.isSymbolicLink() ? readlinkSync(at) : s.isFile() ? Bun.hash(readFileSync(at)).toString() : "folder"];
  });
  const repo = (name) => { const dir = join(home, name); mkdirSync(dir); git(dir, "init", "-q", "-b", "main"); return dir; };
  const put = (dir, files) => { for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text); };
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

  test("every kind of file, each showing exactly itself, and nothing is ever written", async () => {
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
    const got = {};
    for (const path of Object.keys(wants)) got[path] = await reads(dir, path);
    expect(got).toEqual(wants);
    expect(d().files.map((f) => f.file).sort()).toEqual(Object.keys(wants).sort()); // "touched" isn't listed: nothing changed in it
    expect(words(draw())).not.toContain("SECRET");
  });

  test("a conflict shows its diff with HEAD, and says so in words", async () => {
    const dir = repo("conflict");
    const commit = (files, message) => { put(dir, files); git(dir, "add", "-A"); git(dir, "commit", "-qm", message); };
    commit({ f: "base\n", kept: "base\n" }, "base");
    git(dir, "switch", "-qc", "side");
    git(dir, "rm", "-q", "kept");
    commit({ f: "side\n" }, "side");
    git(dir, "switch", "-q", "main");
    commit({ f: "main\n", kept: "main\n" }, "main");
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
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "first");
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
