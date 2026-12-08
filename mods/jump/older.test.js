// ⌘E's c: older commits (older.js): one file of a repo's whole history, searched by fzf or grep, kept by whole words.
import { test, expect } from "bun:test";
import { mkdtempSync, readdirSync, statSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { READ } from "./git-read.js";
import { OLDER, CANDIDATES, FORMAT, findFzf, buildIndex, searchOlder, findById } from "./older.js";
import { fuzzyHit } from "./commits.js";

const US = "\x1f";
const ID = (n) => (typeof n === "string" ? n.padEnd(40, "0") : n.toString(16).padStart(40, "0")); // a string: an ID starting with it
const line = (n, subject, author = "ann") => [ID(n), author, "2026-12-01T10:00:00Z", subject].join(US);
const lower = (l) => `${l.split(US).slice(3).join(US).toLowerCase()}${US}${l}`; // the copy's line: the subject lowercased, then the line
// grep's pattern for a word, as older.js builds it: its letters inside one word, or the word, in the subject only
const SEP = "[[:space:][:punct:]]", IN = "[^[:space:][:punct:][:cntrl:]]*", OUT = `[^${US}]*`;
const pat = (w, lead) => `${lead}(${OUT}${SEP})?${[...w].join(IN)}|${lead}${OUT}${w}`;
const AFTER3 = `^(${OUT}${US}){3}`;

// A stand-in for exec, cwd and machine already bound: answers by a function of [cmd, args], keeps every call.
function fake(answer = () => ({ code: 0, stdout: "", stderr: "" })) {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, args]); return answer(cmd, args); };
  return { run, calls };
}
const script = (args) => args[1];

test("findFzf: the path when sh finds fzf; null when it doesn't, or sh can't start", async () => {
  expect(await findFzf(fake(() => ({ code: 0, stdout: "/opt/homebrew/bin/fzf\n" })).run)).toBe("/opt/homebrew/bin/fzf");
  expect(await findFzf(fake(() => ({ code: 1, stdout: "" })).run)).toBe(null);
  expect(await findFzf(async () => { throw new Error("no sh"); })).toBe(null);
  const { run, calls } = fake(() => ({ code: 0, stdout: "/x/fzf\n" }));
  await findFzf(run);
  expect(calls).toEqual([["sh", ["-c", "command -v fzf"]]]);
});

const refsThen = (build) => (cmd, args) => (cmd !== "git" ? build(args) : args.includes("--git-common-dir") ? { code: 0, stdout: ".git\n" } : { code: 0, stdout: `${ID(7)}\n${ID(8)}\n` });

test("buildIndex: one fixed sh script; READ, --no-replace-objects, FORMAT and the Git log's revisions go in as arguments", async () => {
  const { run, calls } = fake(refsThen(() => ({ code: 0, stdout: "/t/emergence-commits/a-b.log\n" })));
  const got = await buildIndex(run, { top: "/r/app", head: true, heads: [ID(9)], fzf: "/x/fzf" });
  expect(got).toEqual({ file: "/t/emergence-commits/a-b.log" });
  const [cmd, args] = calls.at(-1);
  expect([cmd, args[0], args[2]]).toEqual(["sh", "-c", "_"]);
  const [key, fp, low, ...git] = args.slice(3);
  expect([/^[0-9a-f]{8}$/.test(key), /^[0-9a-f]{8}$/.test(fp), low]).toEqual([true, true, "0"]);
  expect(git.slice(0, READ.length + 4)).toEqual(["git", ...READ, "--no-replace-objects", "log", "--topo-order"]);
  expect(git).toContain(`--format=${FORMAT}`);
  expect(git.slice(-7)).toEqual(["--branches", "--remotes", "--tags", "--end-of-options", "HEAD", ID(9), "--"]);
  const unborn = fake(refsThen(() => ({ code: 0, stdout: "/f\n" })));
  await buildIndex(unborn.run, { top: "/r/app", head: false, heads: [], fzf: null });
  const a = unborn.calls.at(-1)[1];
  expect([a[5], a.slice(-4)]).toEqual(["1", ["--remotes", "--tags", "--end-of-options", "--"]]);
  expect(script(a)).toBe(script(args)); // the same script, whatever the repo
});

test("buildIndex: the name follows the refs; Git's last word when it can't write the file", async () => {
  const fps = [];
  for (const refs of ["a\n", "a\n", "b\n"]) {
    const { run, calls } = fake((cmd, args) => (cmd !== "git" ? { code: 0, stdout: "/f\n" } : args.includes("--git-common-dir") ? { code: 0, stdout: ".git\n" } : { code: 0, stdout: refs }));
    await buildIndex(run, { top: "/r/app", head: true, heads: [], fzf: null });
    fps.push(calls.at(-1)[1][4]);
  }
  expect([fps[0] === fps[1], fps[0] === fps[2]]).toEqual([true, false]);
  const failed = fake(refsThen(() => ({ code: 128, stdout: "", stderr: "warning: x\nfatal: bad object HEAD\n" })));
  expect(await buildIndex(failed.run, { top: "/r/app", head: true, heads: [], fzf: null })).toEqual({ error: "fatal: bad object HEAD" });
});

test("searchOlder with fzf: fuzzy --filter of the words, ranked by fzf, the subject field, at most CANDIDATES lines", async () => {
  const { run, calls } = fake(() => ({ code: 0, stdout: `${line(1, "Fix flaky test")}\n` }));
  const got = await searchOlder(run, { file: "/f.log", fzf: "/x/fzf", typed: "Flaky  TEST", recent: new Set() });
  expect(got.commits.map((c) => c.subject)).toEqual(["Fix flaky test"]);
  const [cmd, args] = calls[0];
  expect([cmd, args.slice(2)]).toEqual(["sh", ["_", "flaky test", "/f.log", US, String(CANDIDATES), "/x/fzf", pat("flaky", AFTER3), pat("test", AFTER3)]]);
  expect(["FZF_DEFAULT_OPTS= FZF_DEFAULT_OPTS_FILE=", "--filter", "-i", "--nth 4..", "/usr/bin/grep -E $i", "head -n"].every((s) => script(args).includes(s))).toBe(true);
  expect(["--exact", "--no-sort"].some((s) => script(args).includes(s))).toBe(false);
});

test("searchOlder without fzf: one /usr/bin/grep -E per word, LC_ALL=C, on the lowercased copy: the word, or its letters inside one word", async () => {
  const { run, calls } = fake(() => ({ code: 0, stdout: `${lower(line(1, "Fix Flaky test"))}\n` }));
  const got = await searchOlder(run, { file: "/f.log", fzf: null, typed: "flaky test", recent: new Set() });
  expect(got.commits.map((c) => [c.oid, c.subject])).toEqual([[ID(1), "Fix Flaky test"]]);
  const [cmd, args] = calls[0];
  expect([cmd, args.slice(2)]).toEqual(["sh", ["_", "/f.log", String(CANDIDATES), pat("flaky", "^"), pat("test", "^")]]);
  expect(["LC_ALL=C /usr/bin/grep -E", '"$f.lower"'].every((s) => script(args).includes(s))).toBe(true);
});

test("searchOlder ranks by the fuzzy rule, then newest; drops loose matches and recent IDs; stops at OLDER", async () => {
  const at = (n, subject, date) => [ID(n), "ann", date, subject].join(US);
  const out = [at(1, "Fix syntax", "2026-01-03T00:00:00Z"), at(2, "Try a fix", "2026-01-09T00:00:00Z"), at(3, "Round tax once", "2026-01-01T00:00:00Z"),
    at(4, "Recent tax", "2026-01-08T00:00:00Z"), at(5, "taxes", "2026-01-02T00:00:00Z"), at(6, "Old tax", "2025-06-01T00:00:00+02:00")].join("\n");
  const got = await searchOlder(fake(() => ({ code: 0, stdout: `${out}\n` })).run, { file: "/f", fzf: "/x/fzf", typed: "tax", recent: new Set([ID(4)]) });
  expect(got.commits.map((c) => c.subject)).toEqual(["Round tax once", "Old tax", "taxes", "Fix syntax"]); // never "Try a fix": t, a, x in three words
  expect(got.commits[0]).toEqual({ oid: ID(3), author: "ann", at: "2026-01-01T00:00:00Z", subject: "Round tax once", refs: [], lit: fuzzyHit("Round tax once", "tax").lit });
  const many = Array.from({ length: 300 }, (_, i) => lower(line(100 + i, `tax ${i}`))).join("\n");
  expect((await searchOlder(fake(() => ({ code: 0, stdout: `${many}\n` })).run, { file: "/f", fzf: null, typed: "tax", recent: new Set() })).commits.length).toBe(OLDER);
});

test("searchOlder: a subject holding the separator is read whole, from fzf and from the lowercased copy", async () => {
  const odd = line(5, `tax${US}split`);
  for (const [fzf, stdout] of [["/x/fzf", odd], [null, lower(odd)]]) {
    const got = await searchOlder(fake(() => ({ code: 0, stdout: `${stdout}\n` })).run, { file: "/f", fzf, typed: "tax", recent: new Set() });
    expect(got.commits.map((c) => c.subject)).toEqual([`tax${US}split`]);
  }
});

test("searchOlder: text with shell or fzf syntax reaches neither as code; no words asks nothing", async () => {
  const { run, calls } = fake();
  await searchOlder(run, { file: "/f", fzf: "/x/fzf", typed: `'tax $(touch x) !^-q`, recent: new Set() });
  await searchOlder(run, { file: "/f", fzf: null, typed: `'tax $(touch x) !^-q`, recent: new Set() });
  expect(calls[0][1][3]).toBe("tax touch x q");
  const words = ["tax", "touch", "x", "q"];
  expect([calls[0][1].slice(8), calls[1][1].slice(5)]).toEqual([words.map((w) => pat(w, AFTER3)), words.map((w) => pat(w, "^"))]); // only letters reach a pattern
  const none = fake();
  expect(await searchOlder(none.run, { file: "/f", fzf: null, typed: " -- ", recent: new Set() })).toEqual({ commits: [], more: false });
  expect(none.calls).toEqual([]);
});

test("searchOlder: nothing found is no error; a failure says what went wrong", async () => {
  expect(await searchOlder(fake(() => ({ code: 1, stdout: "", stderr: "" })).run, { file: "/f", fzf: null, typed: "tax", recent: new Set() })).toEqual({ commits: [], more: false });
  expect(await searchOlder(fake(() => ({ code: 0, stdout: "", stderr: "fzf: unknown option: --exact\n" })).run, { file: "/f", fzf: "/x/fzf", typed: "tax", recent: new Set() }))
    .toEqual({ error: "fzf: unknown option: --exact" });
  expect(await searchOlder(fake(() => ({ code: 2, stdout: "", stderr: "" })).run, { file: "/f", fzf: null, typed: "tax", recent: new Set() }))
    .toEqual({ error: "Couldn't search older commits" });
});

test("findById: 4+ hex looks it up after --end-of-options; anything else asks nothing", async () => {
  const none = fake();
  for (const t of ["abc", "fix", "abc1 x", "-abc1"]) expect(await findById(none.run, t)).toBe(null);
  expect(none.calls).toEqual([]);
  const { run, calls } = fake((cmd, args) => (args.includes("rev-parse") ? { code: 0, stdout: `${ID("abc1")}\n` } : { code: 0, stdout: `${line("abc1", "Old one")}\n` }));
  const got = await findById(run, " ABC1 ");
  expect([got.oid, got.subject, got.lit]).toEqual([ID("abc1"), "Old one", []]);
  expect(calls[0][1]).toEqual([...READ, "rev-parse", "--verify", "-q", "--end-of-options", "abc1^{commit}"]);
  expect(calls[1][1].slice(-3)).toEqual([`--format=${FORMAT}`, "--end-of-options", ID("abc1")]);
  expect(await findById(fake(() => ({ code: 1, stdout: "" })).run, "abc1")).toBe(null);
  // a branch or tag named like hex ("face") names a commit whose ID doesn't start with it: not an ID match
  const named = fake((cmd, args) => (args.includes("rev-parse") ? { code: 0, stdout: `${ID(0xbeef)}\n` } : { code: 0, stdout: `${line(0xbeef, "On face")}\n` }));
  expect(await findById(named.run, "face")).toBe(null);
});

// ---- real Git, grep and fzf ----

// Without git's own GIT_* variables: a pre-push hook sets GIT_DIR, which would point these repos at this one.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const sh = (cmd, args, cwd, env) => {
  const p = Bun.spawnSync([cmd, ...args], { cwd, env: { ...clean, ...env } });
  return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
};
const WORDS = ["Round tax once", "Fix syntax error", "TAX table", "cuda graph capture", "Add tests", "tax: cuda graph"];
function bigRepo(n, { subject = (i) => `${WORDS[i % WORDS.length]} ${i}`, who = "T" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "older-")), repo = join(dir, "repo"), tmp = join(dir, "tmp");
  sh("git", ["init", "-q", "-b", "main", repo], dir); // fast-import fills main: HEAD must be on it whatever init.defaultBranch says
  sh("mkdir", [tmp], dir);
  let input = "";
  for (let i = 0; i < n; i++) {
    const msg = subject(i);
    input += `commit refs/heads/main\nmark :${i + 1}\ncommitter ${who} <t@example.invalid> ${1700000000 + i} +0000\ndata ${Buffer.byteLength(msg)}\n${msg}\n${i ? `from :${i}\n` : ""}\n`;
  }
  Bun.spawnSync(["git", "fast-import", "--quiet"], { cwd: repo, env: clean, stdin: Buffer.from(input) });
  return { repo, tmp };
}
const fzfPath = sh("sh", ["-c", "command -v fzf"]).stdout.trim() || null;

test(`real Git: grep${fzfPath ? " and fzf" : " (fzf isn't installed, so only grep)"} find the same older commits, in the same order, by the fuzzy rule`, async () => {
  const { repo, tmp } = bigRepo(1050);
  // a user's own fzf defaults (--exact, --tac) must change nothing
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp, FZF_DEFAULT_OPTS: "--exact --tac" });
  const lists = [];
  for (const fzf of [null, fzfPath].filter((f, i) => i === 0 || f)) {
    const { file, error } = await buildIndex(run, { top: repo, head: true, heads: [], fzf });
    expect(error).toBeUndefined();
    for (const typed of ["tax", "cuda graph", "TAX table", "grph", "tst"]) {
      const got = await searchOlder(run, { file, fzf, typed, recent: new Set() });
      lists.push([fzf ? "fzf" : "grep", typed, got.commits.map((c) => c.oid)]);
    }
  }
  const grep = lists.filter(([e]) => e === "grep");
  expect(grep.every(([, , ids]) => ids.length > 0)).toBe(true);
  expect(grep.find(([, t]) => t === "tax")[2].length).toBe(OLDER); // "tax" in 4 of 6 subjects of 1,050 ("syntax" ranks last)
  for (const [, typed, ids] of lists.filter(([e]) => e === "fzf")) expect(ids).toEqual(grep.find(([, t]) => t === typed)[2]);
});

test("real Git: the file is reused while the refs stay, and replaced (the old one gone) when they move", async () => {
  const { repo, tmp } = bigRepo(20);
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp });
  const a = await buildIndex(run, { top: repo, head: true, heads: [], fzf: null });
  const made = statSync(a.file).mtimeMs;
  const again = await buildIndex(run, { top: repo, head: true, heads: [], fzf: null });
  expect([again.file, statSync(again.file).mtimeMs]).toEqual([a.file, made]);
  expect(readFileSync(a.file, "utf8").split("\n").filter(Boolean).length).toBe(20);
  sh("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "One more"], repo);
  const moved = await buildIndex(run, { top: repo, head: true, heads: [], fzf: null });
  const dir = join(tmp, `emergence-commits-${process.getuid()}`);
  expect(moved.file === a.file).toBe(false);
  expect(readdirSync(dir).sort()).toEqual([moved.file.split("/").pop(), `${moved.file.split("/").pop()}.lower`].sort());
});

// 6,100 commits by "Mergebot", 6,097 of them "Add tests"; the 3 oldest say "mergebot rules".
const botRepo = () => bigRepo(6100, { subject: (i) => (i < 3 ? `mergebot rules ${i}` : `Add tests ${i}`), who: "Mergebot" });
const engines = [null, fzfPath].filter((f, i) => i === 0 || f);

test("real Git: only the subject is searched, so an author on every commit doesn't crowd out the 3 that say it", async () => {
  const { repo, tmp } = botRepo();
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp });
  for (const fzf of engines) {
    const { file } = await buildIndex(run, { top: repo, head: true, heads: [], fzf });
    const got = await searchOlder(run, { file, fzf, typed: "mergebot", recent: new Set() });
    expect([fzf ? "fzf" : "grep", got.commits.map((c) => c.subject)]).toEqual([fzf ? "fzf" : "grep", ["mergebot rules 2", "mergebot rules 1", "mergebot rules 0"]]);
    expect(got.more).toBe(false);
  }
});

test("real Git: past CANDIDATES lines, the answer says more may match", async () => {
  const { repo, tmp } = botRepo();
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp });
  for (const fzf of engines) {
    const { file } = await buildIndex(run, { top: repo, head: true, heads: [], fzf });
    const got = await searchOlder(run, { file, fzf, typed: "tests", recent: new Set() });
    expect([got.commits.length, got.more]).toEqual([OLDER, true]);
  }
});

test("real Git: two builds of the same file at once both finish, and leave it whole", async () => {
  const { repo, tmp } = botRepo();
  const run = async (cmd, args) => {
    const p = Bun.spawn([cmd, ...args], { cwd: repo, env: { ...clean, TMPDIR: tmp }, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { code, stdout, stderr };
  };
  const both = await Promise.all([0, 1].map(() => buildIndex(run, { top: repo, head: true, heads: [], fzf: null })));
  expect(both.map((b) => b.error)).toEqual([undefined, undefined]);
  const lines = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean);
  expect([lines(both[0].file).length, lines(`${both[0].file}.lower`).length]).toEqual([6100, 6100]);
  expect(readFileSync(`${both[0].file}.lower`, "latin1").includes("\0")).toBe(false);
  const got = await searchOlder(run, { file: both[0].file, fzf: null, typed: "mergebot", recent: new Set() });
  expect(got.commits.length).toBe(3);
});

test("real Git: the folder is the user's own (700, files 600), and a link planted at its name is refused", async () => {
  const { repo, tmp } = bigRepo(20);
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp });
  const { file } = await buildIndex(run, { top: repo, head: true, heads: [], fzf: null });
  const dir = join(tmp, `emergence-commits-${process.getuid()}`);
  expect([file.startsWith(`${dir}/`), statSync(dir).mode & 0o777, statSync(file).mode & 0o777, statSync(`${file}.lower`).mode & 0o777]).toEqual([true, 0o700, 0o600, 0o600]);
  const other = mkdtempSync(join(tmpdir(), "older-link-")), elsewhere = mkdtempSync(join(tmpdir(), "older-else-"));
  symlinkSync(elsewhere, join(other, `emergence-commits-${process.getuid()}`));
  const planted = await buildIndex(async (cmd, args) => sh(cmd, args, repo, { TMPDIR: other }), { top: repo, head: true, heads: [], fzf: null });
  expect([typeof planted.error, readdirSync(elsewhere)]).toEqual(["string", []]);
});

test("real Git: a worktree of the repo uses the same file as its main checkout", async () => {
  const { repo, tmp } = bigRepo(20);
  const wt = `${repo}-wt`;
  sh("git", ["worktree", "add", "-q", "--detach", wt], repo);
  const at = (dir) => async (cmd, args) => sh(cmd, args, dir, { TMPDIR: tmp });
  const main = await buildIndex(at(repo), { top: repo, head: true, heads: [], fzf: null });
  const other = await buildIndex(at(wt), { top: wt, head: true, heads: [], fzf: null });
  expect([main.error, other.file]).toEqual([undefined, main.file]);
});

test(`real Git: a capital non-ASCII letter matches either case, with grep${fzfPath ? " and fzf" : ""}`, async () => {
  const { repo, tmp } = bigRepo(1050, { subject: (i) => (i < 2 ? `Ärger mit Café ${i}` : `${WORDS[i % WORDS.length]} ${i}`) });
  const run = async (cmd, args) => sh(cmd, args, repo, { TMPDIR: tmp });
  for (const fzf of [null, fzfPath].filter((f, i) => i === 0 || f)) {
    const { file } = await buildIndex(run, { top: repo, head: true, heads: [], fzf });
    for (const typed of ["ärger", "ÄRGER", "café"]) {
      const got = await searchOlder(run, { file, fzf, typed, recent: new Set() });
      expect([fzf ? "fzf" : "grep", typed, got.commits.map((c) => c.subject)]).toEqual([fzf ? "fzf" : "grep", typed, ["Ärger mit Café 1", "Ärger mit Café 0"]]);
    }
  }
});

test("real Git: refs only one worktree has (a bisect) don't split the file: both name the same one", async () => {
  const { repo, tmp } = bigRepo(20);
  const wt = `${repo}-wt`;
  sh("git", ["worktree", "add", "-q", "--detach", wt], repo);
  sh("git", ["update-ref", "refs/bisect/bad", "HEAD"], wt);
  const at = (dir) => async (cmd, args) => sh(cmd, args, dir, { TMPDIR: tmp });
  const main = await buildIndex(at(repo), { top: repo, head: true, heads: [], fzf: null });
  const other = await buildIndex(at(wt), { top: wt, head: true, heads: [], fzf: null });
  expect(other.file).toBe(main.file);
});

test("buildIndex: a Git too old for --path-format (it echoes the flag) names the file after the work tree, as one that fails does", async () => {
  const key = async (common) => {
    const { run, calls } = fake((cmd, args) => (cmd !== "git" ? { code: 0, stdout: "/f\n" } : args.includes("--git-common-dir") ? common : { code: 0, stdout: `${ID(7)}\n` }));
    await buildIndex(run, { top: "/r/app", head: true, heads: [], fzf: null });
    return calls.at(-1)[1][3];
  };
  const fallback = await key({ code: 128, stdout: "" });
  expect(await key({ code: 0, stdout: "--path-format=absolute\n.git\n" })).toBe(fallback);
  expect(await key({ code: 0, stdout: "/r/app/.git\n" }) === fallback).toBe(false);
});
