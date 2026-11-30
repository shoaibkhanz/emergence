import { afterAll, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, sep } from "node:path";
import { LOG_FORMAT, parseLog, withUncommitted, lanes } from "./log-lib.js";

// ---- Git, only ever inside this file's own temporary folder ----

const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "log-lib-")));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

// Nothing is passed on from outside but PATH, to find Git. The ceiling stops Git from looking for a repo above ROOT.
const gitEnv = (author) => ({
  PATH: process.env.PATH, HOME: join(ROOT, "home"), GIT_CONFIG_GLOBAL: join(ROOT, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: ROOT,
  GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: "t@example.com", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "t@example.com", GIT_COMMITTER_DATE: "2026-01-02T00:00:00Z",
});
// The only way these tests run Git. The refusal test passes its own `run`, so it can't start a process.
function git(dir, args, author = "Test", run = spawnSync) {
  let real;
  try { real = realpathSync(dir); } catch { throw new Error(`refused: ${dir} doesn't exist`); }
  if (!real.startsWith(ROOT + sep)) throw new Error(`refused: ${real} isn't inside ${ROOT}`);
  const out = run("git", ["-C", real, "-c", "commit.gpgsign=false", ...args], { env: gitEnv(author), encoding: "utf8" });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr || out.error}`);
  return out.stdout;
}

test("git helper: refuses this worktree and every folder outside its own, without running Git", () => {
  const calls = [];
  const run = (...call) => { calls.push(call); return { status: 0, stdout: "" }; };
  mkdirSync(join(ROOT, "inside"));
  symlinkSync(import.meta.dir, join(ROOT, "link-out"));
  const outside = [import.meta.dir, join(import.meta.dir, "../.."), process.cwd(), homedir(), tmpdir(), "/", ROOT, join(ROOT, ".."), join(ROOT, "inside/../.."), join(ROOT, "link-out"), join(ROOT, "not-there")];
  for (const dir of outside) expect(() => git(dir, ["status"], "Test", run)).toThrow("refused");
  expect(calls).toEqual([]);
  git(join(ROOT, "inside"), ["status"], "Test", run);
  const [[command, args, { env }]] = calls;
  expect([command, ...args]).toEqual(["git", "-C", join(ROOT, "inside"), "-c", "commit.gpgsign=false", "status"]);
  expect(env).toEqual(gitEnv("Test"));
  expect([env.HOME, env.GIT_CONFIG_GLOBAL].every((path) => path.startsWith(ROOT + sep))).toBe(true);
  expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
});

// ---- parseLog ----

const record = ({ oid = "a1", parents = "", author = "Ana", refs = "", trailers = "", subject = "s" } = {}) =>
  `\x1e${[oid, parents, author, "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", refs, trailers, subject].join("\x1f")}\n`;

test("LOG_FORMAT: the fields parseLog reads, in order", () => {
  expect(LOG_FORMAT).toBe("%x1e%H%x1f%P%x1f%an%x1f%aI%x1f%cI%x1f%D%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x1d)%x1f%s");
});

test("parseLog: every field, the whole subject, and only Git's own line ending dropped", () => {
  const out = record({ parents: "p1 p2", author: "A | B", subject: "  two \x1f separators\x1f, and spaces  " }) + record({ oid: "b2", subject: "" });
  expect(parseLog(out)).toEqual([
    { oid: "a1", parents: ["p1", "p2"], author: "A | B", at: "2026-01-01T00:00:00Z", committed: "2026-01-02T00:00:00Z", refs: [], agents: [], subject: "  two \x1f separators\x1f, and spaces  " },
    { oid: "b2", parents: [], author: "Ana", at: "2026-01-01T00:00:00Z", committed: "2026-01-02T00:00:00Z", refs: [], agents: [], subject: "" },
  ]);
  expect(parseLog(record().trimEnd())[0].subject).toBe("s"); // the last record, with its line ending already trimmed
});

test("parseLog: empty records and ones with too few fields are skipped, and nothing throws", () => {
  expect(parseLog(`\x1e\n\x1ea\x1fb\x1fc\n${record({ oid: "" })}${record({ oid: "ok" })}\x1e`).map((r) => r.oid)).toEqual(["ok"]);
  for (const nothing of ["", "\n", undefined, null]) expect(parseLog(nothing)).toEqual([]);
});

test("parseLog: branches, remotes, tags and a HEAD on its own; every remote's HEAD and other refs are left out", () => {
  const refs = (text) => parseLog(record({ refs: text }))[0].refs.map(({ kind, name }) => `${kind} ${name}`);
  expect(refs("HEAD -> refs/heads/main, tag: refs/tags/v1, refs/remotes/origin/main, refs/remotes/origin/HEAD, refs/heads/feat/x/y, refs/stash"))
    .toEqual(["branch main", "tag v1", "remote origin/main", "branch feat/x/y"]);
  expect(refs("HEAD, refs/remotes/up/HEAD, refs/remotes/me/fork/HEAD, refs/remotes/me/fork/x")).toEqual(["head HEAD", "remote me/fork/x"]);
  expect(refs("grafted, refs/notes/commits, refs/heads/HEAD-fix")).toEqual(["branch HEAD-fix"]);
});

const agents = (...trailers) => parseLog(record({ trailers: trailers.join("\x1d") }))[0].agents;

test("parseLog: an agent is a whole word at the start of the co-author's name, each listed once, in order", () => {
  expect(agents("Claude Opus 5.5 <noreply@anthropic.com>")).toEqual(["Claude"]);
  expect(agents("claude <x@y>", "Claude Sonnet <x@y>")).toEqual(["Claude"]);
  expect(agents("OpenCode <x@y>", "gemini-cli <x@y>", "CODEX <x@y>", "pi <x@y>", "omp <x@y>", "Claude <x@y>", "opencode <x@y>"))
    .toEqual(["OpenCode", "Gemini", "Codex", "pi", "omp", "Claude"]);
  expect(agents("Copilot <x@y>", "Cursor Agent <x@y>", "Amp <x@y>", "devin-ai-integration[bot] <x@y>")).toEqual(["Copilot", "Cursor", "Amp", "Devin"]);
  for (const name of ["Claudette Smith", "Claudée", "Claude_2", "Jean Claude", "Pierre", "Ampere", ""]) expect(agents(`${name} <x@y>`)).toEqual([]);
});

test("parseLog: an agent is never taken from the email", () => {
  expect(agents("Ana <claude@anthropic.com>", "<codex@openai.com>", "claude@anthropic.com", "\n", "")).toEqual([]);
});

test("parseLog: pi is the whole name, ignoring case and the spaces around it", () => {
  for (const name of ["pi", "Pi", " PI  "]) expect(agents(`${name} <x@y>`)).toEqual(["pi"]);
  for (const name of ["Pi Jones", "pi-agent", "pi 2"]) expect(agents(`${name} <pi@x>`)).toEqual([]);
});

test("parseLog: real Git output, and lanes drawn from it", () => {
  const repo = join(ROOT, "repo");
  mkdirSync(repo);
  const run = (...args) => git(repo, args);
  const commit = (subject, body = "", author = "Test") => {
    git(repo, ["commit", "-q", "--allow-empty", "-m", subject, ...(body ? ["-m", body] : [])], author);
    return run("rev-parse", "HEAD").trim();
  };
  const read = () => parseLog(run("log", "--all", "--topo-order", "--decorate=full", `--format=${LOG_FORMAT}`));
  run("init", "-q", "-b", "main");
  const root = commit("🎉\tfirst \x1f one", "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nCo-authored-by: Codex <codex@openai.com>", "A | B");
  const second = commit("second", "Co-authored-by: Claudette Smith <claude@example.com>");
  run("switch", "-q", "-c", "feat/x/y");
  const side = commit("on the branch");
  run("switch", "-q", "main");
  const tagged = commit("on main");
  run("tag", "v1");
  run("merge", "-q", "--no-ff", "-m", "merge it", "feat/x/y");
  const merge = run("rev-parse", "HEAD").trim();
  run("update-ref", "refs/remotes/origin/main", merge);
  run("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");

  const rows = read();
  const of = (oid) => rows.find((r) => r.oid === oid);
  const names = (row) => row.refs.map(({ kind, name }) => `${kind} ${name}`).sort();
  expect(rows.length).toBe(5);
  expect(of(root)).toEqual({ oid: root, parents: [], author: "A | B", at: expect.stringMatching(/^2026-01-01T00:00:00/), committed: expect.stringMatching(/^2026-01-02T00:00:00/), refs: [], agents: ["Claude", "Codex"], subject: "🎉\tfirst \x1f one" });
  expect(of(second)).toMatchObject({ parents: [root], author: "Test", agents: [], subject: "second" });
  expect(of(merge).parents).toEqual([tagged, side]);
  expect(names(of(merge))).toEqual(["branch main", "remote origin/main"]);
  expect(names(of(tagged))).toEqual(["tag v1"]);
  expect(names(of(side))).toEqual(["branch feat/x/y"]);
  expect(check(rows, lanes(rows, merge), merge)).toEqual([]);

  run("switch", "-q", "--detach");
  expect(names(read()[0])).toEqual(["branch main", "head HEAD", "remote origin/main"]);
});

// ---- withUncommitted ----

const c = (oid, ...parents) => ({ oid, parents });

test("withUncommitted: one row for each dirty worktree, next to its own HEAD", () => {
  const rows = withUncommitted([c("a", "b"), c("b")], [{ path: "/1", head: "b", files: 3 }, { path: "/2", head: "a", files: 1 }, { path: "/3", head: "a", files: 0 }, { path: "/4", head: "gone", files: 2 }]);
  expect(rows.map((r) => r.oid)).toEqual(["wip:/4", "wip:/2", "a", "wip:/1", "b"]);
});

test("withUncommitted: what a row holds, ties in order, and a HEAD that's missing, short or not loaded goes first", () => {
  const head = "a".repeat(40);
  const commits = Object.freeze([Object.freeze(c("new", head)), Object.freeze(c(head))]);
  const worktrees = Object.freeze([
    { path: "/x", head, files: 1 }, { path: "/none", head: null, files: 1 }, { path: "/y", head, files: 5 },
    { path: "/short", head: head.slice(0, 10), files: 1 }, { path: "/unset", files: 2 },
  ].map(Object.freeze));
  const rows = withUncommitted(commits, worktrees);
  expect(rows).toEqual([
    { uncommitted: true, oid: "wip:/none", parents: [], path: "/none", files: 1 },
    { uncommitted: true, oid: "wip:/short", parents: [head.slice(0, 10)], path: "/short", files: 1 },
    { uncommitted: true, oid: "wip:/unset", parents: [], path: "/unset", files: 2 },
    commits[0],
    { uncommitted: true, oid: "wip:/x", parents: [head], path: "/x", files: 1 },
    { uncommitted: true, oid: "wip:/y", parents: [head], path: "/y", files: 5 },
    commits[1],
  ]);
  expect(withUncommitted([], [])).toEqual([]);
});

test("withUncommitted: two rows on the same HEAD each have their own line to it", () => {
  const rows = withUncommitted([c("M")], [{ path: "/1", head: "M", files: 1 }, { path: "/2", head: "M", files: 1 }]);
  expect(lanes(rows, "M")).toEqual([
    { at: 1, pieces: [["bottom", 1, 1]] },
    { at: 2, pieces: [["all", 1, 1], ["bottom", 2, 2]] },
    { at: 0, pieces: [["top", 1, 0], ["top", 2, 0]] },
  ]);
});

// ---- lanes: the plan's tests ----

const joins = (rows) => rows.slice(1).every((row, i) => {
  const out = new Set(rows[i].pieces.filter(([h]) => h !== "top").map(([, , to]) => to));
  const into = new Set(row.pieces.filter(([h]) => h !== "bottom").map(([, from]) => from));
  return out.size === into.size && [...out].every((x) => into.has(x));
});
test("lanes: the default branch stays first, even when a newer branch waits for the same commit", () => {
  // The design's first attempt let main drift to lane 3 here.
  const rows = [c("f", "m1"), c("M", "m1", "d"), c("d", "m0"), c("m1", "m0"), c("m0")];
  const drawn = lanes(rows, "M");
  expect(drawn.map((r) => r.at)).toEqual([1, 0, 2, 0, 0]);
  expect(joins(drawn)).toBe(true);
});
test("lanes: a branch keeps its lane until the commit it joins, and a free lane is used again", () => {
  const drawn = lanes([c("a", "x"), c("M", "x"), c("x", "y"), c("b", "y"), c("y")], "M");
  expect(drawn.map((r) => r.at)).toEqual([1, 0, 0, 1, 0]);
  expect(joins(drawn)).toBe(true);
});
test("lanes: merges of three, several roots, and parents that aren't loaded", () => {
  for (const rows of [[c("o", "a", "b", "d"), c("a", "r"), c("b", "r"), c("d", "r"), c("r")], [c("a"), c("b"), c("M", "p"), c("p")], [c("M", "missing")]]) {
    expect(joins(lanes(rows, "M"))).toBe(true);
  }
  expect(lanes([c("M", "missing")], "M")[0].pieces).toEqual([["bottom", 0, 0]]);
});
test("lanes: a branch that merged main's newest commit goes into main's lane, and down to it", () => {
  const drawn = lanes([c("X", "f", "M"), c("f", "r"), c("M", "r"), c("r")], "M");
  expect(drawn.map((r) => r.at)).toEqual([1, 1, 0, 0]);
  expect(drawn[0].pieces).toEqual([["bottom", 1, 1], ["bottom", 1, 0]]);
  expect(drawn[1].pieces).toContainEqual(["all", 0, 0]);
  expect(joins(drawn)).toBe(true);
});
test("lanes: a missing parent ends with a short line, and the next row can use its lane", () => {
  expect(lanes([c("a", "missing"), c("b")], null)).toEqual([{ at: 0, pieces: [["bottom", 0, 0]] }, { at: 0, pieces: [] }]);
});
test("lanes: no default branch leaves lane 0 to the first row, and filtered rows are dots", () => {
  expect(lanes([c("a", "b"), c("b")], null).map((r) => r.at)).toEqual([0, 0]);
  expect(lanes([c("a", "z"), c("q")], "a", { lines: false })).toEqual([{ at: 0, pieces: [] }, { at: 0, pieces: [] }]);
});
test("lanes: 10,000 commits over 200 branches take under 500 ms", () => {
  const rows = Array.from({ length: 10000 }, (_, i) => c(`n${i}`, ...(i + 200 < 10000 ? [`n${i + 200}`] : [])));
  const start = performance.now(); lanes(rows, "n0");
  expect(performance.now() - start).toBeLessThan(500);
});

// ---- lanes: whole drawings, worked out by hand ----

const draw = (rows, mainTip) => lanes(rows, mainTip).map(({ at, pieces }) => `${at}: ${pieces.map(([part, from, to]) => `${part} ${from}${to}`).join(", ")}`);

test("lanes: every piece of the first example", () => {
  expect(draw([c("f", "m1"), c("M", "m1", "d"), c("d", "m0"), c("m1", "m0"), c("m0")], "M")).toEqual([
    "1: bottom 11",
    "0: all 11, bottom 00, bottom 02",
    "2: all 00, all 11, top 22, bottom 22",
    "0: top 00, top 10, all 22, bottom 00",
    "0: top 00, top 20",
  ]);
});
test("lanes: a second merge of main's newest commit joins the line already in lane 0", () => {
  expect(draw([c("X", "f", "M"), c("Y", "g", "M"), c("f", "r"), c("g", "r"), c("M", "r"), c("r")], "M")).toEqual([
    "1: bottom 11, bottom 10",
    "2: all 00, all 11, bottom 22, bottom 20",
    "1: all 00, top 11, all 22, bottom 11",
    "2: all 00, all 11, top 22, bottom 22",
    "0: top 00, all 11, all 22, bottom 00",
    "0: top 00, top 10, top 20",
  ]);
});
test("lanes: a branch on top of main's newest commit keeps its lane, and lane 0 isn't drawn until a line goes into it", () => {
  expect(draw([c("f", "M"), c("M", "r"), c("r")], "M")).toEqual(["1: bottom 11", "0: top 10, bottom 00", "0: top 00"]);
  expect(draw([c("f", "M"), c("X", "g", "M"), c("g", "M"), c("M")], "M")).toEqual([
    "1: bottom 11",
    "2: all 11, bottom 22, bottom 20",
    "2: all 00, all 11, top 22, bottom 22",
    "0: top 00, top 10, top 20",
  ]);
});
test("lanes: two missing parents each get a short line of their own, beside lanes still in use", () => {
  expect(draw([c("a", "z"), c("X", "gone1", "gone2"), c("b", "y"), c("z"), c("y")], null)).toEqual([
    "0: bottom 00",
    "1: all 00, bottom 11, bottom 12",
    "1: all 00, bottom 11",
    "0: top 00, all 11",
    "1: top 11",
  ]);
  expect(draw([c("a", "z"), c("X", "gone1", "gone2"), c("M", "z"), c("z")], "M")).toEqual([
    "1: bottom 11",
    "2: all 11, bottom 22, bottom 23",
    "0: all 11, bottom 00",
    "0: top 00, top 10",
  ]);
});
test("lanes: in one merge, missing parents and loaded ones never share a lane", () => {
  expect(draw([c("X", "gone1", "p", "gone2", "q"), c("p"), c("q")], null)).toEqual([
    "0: bottom 00, bottom 01, bottom 02, bottom 03",
    "1: top 11, all 33",
    "3: top 33",
  ]);
  expect(draw([c("a", "gone"), c("b", "gone"), c("d")], null)).toEqual(["0: bottom 00", "0: bottom 00", "0: "]);
});
test("lanes: lane 0 is ordinary with no mainTip, and only main's with one, even after main's line ends", () => {
  const rows = (first) => [c(first, "x"), c("b", "y"), c("x"), c("y", "p", "q"), c("p"), c("q")];
  expect(draw(rows("a"), null)).toEqual(["0: bottom 00", "1: all 00, bottom 11", "0: top 00, all 11", "1: top 11, bottom 11, bottom 10", "1: all 00, top 11", "0: top 00"]);
  expect(draw(rows("M"), "M")).toEqual(["0: bottom 00", "1: all 00, bottom 11", "0: top 00, all 11", "1: top 11, bottom 11, bottom 12", "1: top 11, all 22", "2: top 22"]);
  expect(draw([c("M", "gone"), c("b", "p", "q"), c("p"), c("q")], "M")).toEqual(["0: bottom 00", "1: bottom 11, bottom 12", "1: top 11, all 22", "2: top 22"]);
});
test("lanes: a mainTip that isn't in these rows counts as none, even when it's a parent", () => {
  const rows = [c("a", "f", "M"), c("f"), c("b")];
  expect(lanes(rows, "M")).toEqual(lanes(rows, null));
  expect(draw(rows, "M")).toEqual(["0: bottom 00, bottom 01", "0: top 00", "0: "]);
});
test("lanes: nothing else uses lane 0 while it waits for a tip many rows down", () => {
  const rows = [..."abcde"].map((oid) => c(oid, "r", `${oid}2`));
  expect(draw([...rows, c("M", "r"), c("r")], "M").map((row) => row[0])).toEqual(["1", "2", "3", "4", "5", "0", "0"]);
  const far = [c("a", "a1", "a2"), c("a1"), c("a2"), c("b", "b1", "b2"), c("b1"), c("b2"), c("M", "r"), c("r")];
  expect(draw(far, "M")).toEqual([
    "1: bottom 11, bottom 12", "1: top 11, all 22", "2: top 22",
    "1: bottom 11, bottom 12", "1: top 11, all 22", "2: top 22",
    "0: bottom 00", "0: top 00",
  ]);
});
test("lanes: criss-cross merges, with a first parent in its own lane and the other in the lane waiting for it", () => {
  expect(draw([c("m1", "a", "b"), c("m2", "b", "a"), c("a", "r"), c("b", "r"), c("r")], null)).toEqual([
    "0: bottom 00, bottom 01",
    "2: all 00, all 11, bottom 22, bottom 20",
    "0: top 00, all 11, all 22, bottom 00",
    "1: all 00, top 11, top 21, bottom 11",
    "0: top 00, top 10",
  ]);
});
test("lanes: a branch merged twice, and a merge of three whose other parents already have lanes", () => {
  expect(draw([c("M2", "M1", "f2"), c("f2", "f1"), c("M1", "r", "f1"), c("f1", "r"), c("r")], "M2")).toEqual([
    "0: bottom 00, bottom 01",
    "1: all 00, top 11, bottom 11",
    "0: top 00, all 11, bottom 00, bottom 01",
    "1: all 00, top 11, bottom 11",
    "0: top 00, top 10",
  ]);
  expect(draw([c("a", "x"), c("b", "y"), c("d", "x"), c("M", "p", "y", "x"), c("p"), c("x"), c("y")], "M")).toEqual([
    "1: bottom 11",
    "2: all 11, bottom 22",
    "3: all 11, all 22, bottom 33",
    "0: all 11, all 22, all 33, bottom 00, bottom 02, bottom 01",
    "0: top 00, all 11, all 22, all 33",
    "1: top 11, all 22, top 31",
    "2: top 22",
  ]);
});
test("lanes: a duplicate parent counts once, a freed lane is used by the next row, and one row or none works", () => {
  expect(draw([c("a", "b", "b", "d", "d"), c("b"), c("d")], null)).toEqual(["0: bottom 00, bottom 01", "0: top 00, all 11", "1: top 11"]);
  expect(draw([c("a", "x"), c("x"), c("b", "y"), c("y")], null)).toEqual(["0: bottom 00", "0: top 00", "0: bottom 00", "0: top 00"]);
  expect(draw([c("a"), c("b"), c("M", "p"), c("p")], "M")).toEqual(["1: ", "1: ", "0: bottom 00", "0: top 00"]);
  expect([lanes([], "M"), lanes([], null)]).toEqual([[], []]);
  expect([draw([c("M")], "M"), draw([c("a")], null)]).toEqual([["0: "], ["0: "]]);
});
test("lanes: filtered rows are dots whatever their shape, and the rows passed in aren't changed", () => {
  const rows = Object.freeze([c("a", "b", "d"), c("b", "gone"), c("d")].map((row) => Object.freeze({ ...row, parents: Object.freeze(row.parents) })));
  expect(lanes(rows, "a", { lines: false })).toEqual(rows.map(() => ({ at: 0, pieces: [] })));
  expect(lanes(rows, "a", {})).toEqual(lanes(rows, "a"));
});

// ---- lanes: a separate check of small made-up histories ----
// It knows only the parent links and what each piece means. It follows the drawn lines down the rows, as an eye would.

// Where the line leaving row `i` in `lane` goes: the commit it reaches, or null if it ends in row `i`. It also adds
// every piece the line uses to `used`. A line that breaks further down throws.
function follow(rows, drawn, i, lane, used) {
  for (let r = i + 1; r < rows.length; r++) {
    const next = drawn[r].pieces.find(([part, from]) => part !== "bottom" && from === lane);
    if (!next && r === i + 1) return null;
    if (!next) throw new Error(`row ${i}'s line in lane ${lane} breaks at row ${r}`);
    used.add(next);
    if (next[0] === "top") return rows[r].oid;
  }
  if (i < rows.length - 1) throw new Error(`row ${i}'s line in lane ${lane} runs off the end`);
  return null;
}

function checkRow({ at, pieces }, i) {
  const errors = [];
  const fail = (bad, why) => { if (bad) errors.push(`row ${i}: ${why}`); };
  const into = pieces.filter(([part]) => part !== "bottom").map(([, from]) => from);
  fail(new Set(pieces.map(String)).size !== pieces.length, "the same piece twice");
  fail(new Set(into).size !== into.length, "two lines come in on one lane");
  fail(pieces.some(([part, from]) => part === "bottom" && from !== at), "a line starts away from its commit");
  fail(pieces.some(([part, , to]) => part === "top" && to !== at), "a line ends away from its commit");
  fail(pieces.some(([part, from, to]) => part === "all" && (from !== to || from === at)), "a passing line bends or crosses a commit");
  return errors;
}

// Lane 0, from the parent links alone. Before main's newest commit, it's drawn only below the first row that merged
// that commit in. After it, it holds main's first parents and nothing else.
function checkMain(rows, drawn, tip) {
  const errors = [];
  const main = new Set();
  for (let row = rows[tip]; row; row = rows.find((r) => r.oid === row.parents[0])) main.add(row.oid);
  const merges = rows.map(({ parents }, i) => i < tip && parents.indexOf(rows[tip].oid) > 0);
  const first = merges.indexOf(true);
  drawn.forEach(({ at, pieces }, i) => {
    const fail = (bad, why) => { if (bad) errors.push(`row ${i}: ${why}`); };
    const into = pieces.some(([part, from]) => part !== "bottom" && from === 0);
    const out = pieces.some(([part, , to]) => part !== "top" && to === 0);
    fail((at === 0) !== main.has(rows[i].oid), "lane 0 must hold main's first parents, and only those");
    if (i > tip) return;
    fail(into !== (first >= 0 && i > first), "lane 0 starts in the wrong row, or stops");
    if (i < tip) fail(out !== (first >= 0 && i >= first), "lane 0 is left in the wrong row");
    fail(merges[i] && !pieces.some((p) => String(p) === `bottom,${at},0`), "a merge of main's newest commit isn't in lane 0");
  });
  return errors;
}

function check(rows, drawn, mainTip) {
  const loaded = new Set(rows.map((row) => row.oid));
  const errors = drawn.flatMap(checkRow);
  const used = new Set();
  const targets = new Map(); // the lanes out of each row, and where each goes
  rows.forEach(({ parents }, i) => {
    const { at, pieces } = drawn[i];
    const wanted = [...new Set(parents)];
    const missing = wanted.filter((oid) => !loaded.has(oid));
    try {
      const starts = pieces.filter(([part]) => part === "bottom").map(([, , lane]) => [lane, follow(rows, drawn, i, lane, used)]);
      const reached = starts.map(([, oid]) => oid).filter((oid) => oid !== null);
      if (String([...reached].sort()) !== String(wanted.filter((oid) => loaded.has(oid)).sort())) errors.push(`row ${i}: leads to ${reached}, not its loaded parents`);
      if (starts.length - reached.length !== missing.length) errors.push(`row ${i}: its short lines aren't its missing parents`);
      const own = starts.find(([lane]) => lane === at);
      if (wanted.length && (!own || own[1] !== (loaded.has(wanted[0]) ? wanted[0] : null))) errors.push(`row ${i}: its first parent isn't in its own lane`);
      const passing = new Map(pieces.filter(([part]) => part === "all").map(([, lane]) => [lane, follow(rows, drawn, i, lane, new Set())]));
      for (const [lane, oid] of starts) {
        if (passing.has(lane) && (oid === null || passing.get(lane) !== oid)) errors.push(`row ${i}: unrelated lines share lane ${lane}`);
        const same = [...passing].filter(([, other]) => other !== null && other === oid).map(([other]) => other);
        const lowest = oid === mainTip && oid !== null ? 0 : Math.min(...same);
        if (lane !== at && oid !== null && Number.isFinite(lowest) && lane !== lowest) errors.push(`row ${i}: a second line to ${oid}`);
      }
      targets.set(i, starts);
    } catch (error) { errors.push(error.message); }
  });
  drawn.forEach(({ pieces }, i) => {
    if (pieces.some((piece) => piece[0] !== "bottom" && !used.has(piece))) errors.push(`row ${i}: a line comes from nowhere`);
  });
  const tip = rows.findIndex((row) => row.oid === mainTip);
  return tip < 0 ? errors : [...errors, ...checkMain(rows, drawn, tip)];
}

function random(seed) {
  let state = seed;
  return (n) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * n); };
}

// Up to 10 rows, children first. A parent is any later row, the tip (one time in four, when it's later) or missing.
function history(pick) {
  const size = 1 + pick(10);
  const tip = pick(10) < 3 ? null : pick(size);
  const parentOf = (i) => {
    if (i === size - 1 || pick(6) === 0) return `gone${pick(4)}`;
    return tip > i && pick(4) === 0 ? `n${tip}` : `n${i + 1 + pick(size - i - 1)}`;
  };
  const rows = Array.from({ length: size }, (_, i) => c(`n${i}`, ...Array.from({ length: [0, 1, 1, 1, 2, 2, 3, 4][pick(8)] }, () => parentOf(i))));
  return { rows, mainTip: tip === null ? [null, "gone0"][pick(2)] : `n${tip}` };
}

// Which of the shapes that are easy to get wrong this history has.
function shapes({ rows, mainTip }) {
  const loaded = new Set(rows.map((row) => row.oid));
  const gone = (row) => new Set(row.parents.filter((oid) => !loaded.has(oid))).size;
  const tip = rows.findIndex((row) => row.oid === mainTip);
  const merged = rows.filter((row) => tip >= 0 && row.parents.indexOf(mainTip) > 0).length;
  const open = (i) => rows.slice(0, i).some((row) => row.parents.some((oid) => rows.findIndex((r) => r.oid === oid) > i));
  return {
    "tip as a first parent": tip >= 0 && rows.some((row) => row.parents[0] === mainTip),
    "tip as another parent": merged > 0,
    "tip merged by two rows": merged > 1,
    "missing tip that's also a parent": mainTip !== null && tip < 0 && rows.some((row) => row.parents.includes(mainTip)),
    "no tip": mainTip === null,
    "missing first parent above other rows": rows.slice(0, -1).some((row) => row.parents.length > 0 && !loaded.has(row.parents[0])),
    "missing other parent above other rows": rows.slice(0, -1).some((row) => row.parents.slice(1).some((oid) => !loaded.has(oid) && oid !== row.parents[0])),
    "two missing parents beside an open line": rows.some((row, i) => gone(row) > 1 && open(i)),
    "main ends above other rows": tip >= 0 && tip < rows.length - 1 && !loaded.has(rows[tip].parents[0]),
    "duplicate parent": rows.some((row) => new Set(row.parents).size < row.parents.length),
  };
}

test("lanes: 4,000 small made-up histories have every parent link and no other line", () => {
  const pick = random(20261130);
  const seen = {};
  for (let n = 0; n < 4000; n++) {
    const made = history(pick);
    const errors = check(made.rows, lanes(made.rows, made.mainTip), made.mainTip);
    if (errors.length) throw new Error(`${JSON.stringify(made)}: ${errors.join("; ")}`);
    for (const [shape, has] of Object.entries(shapes(made))) seen[shape] = (seen[shape] ?? 0) + Number(has);
  }
  expect(Object.entries(seen).filter(([, count]) => count < 50)).toEqual([]);
});

test("lanes: that check finds wrong drawings", () => {
  const errors = (rows, mainTip, ...drawn) => check(rows, drawn.map(([at, ...pieces]) => ({ at, pieces })), mainTip).join("; ");
  const pair = [c("a", "b"), c("b")];
  expect(errors(pair, null, [0, ["bottom", 0, 0]], [0, ["top", 0, 0]])).toBe("");
  expect(errors(pair, null, [0, ["bottom", 0, 0]], [0])).toContain("not its loaded parents");
  expect(errors(pair, null, [0], [0, ["top", 0, 0]])).toContain("comes from nowhere");
  const gone = [c("a", "gone1", "gone2"), c("b")];
  expect(errors(gone, null, [0, ["bottom", 0, 0], ["bottom", 0, 1]], [0])).toBe("");
  expect(errors(gone, null, [0, ["bottom", 0, 0]], [0])).toContain("aren't its missing parents");
  expect(errors(gone, null, [0, ["bottom", 0, 0], ["bottom", 0, 1]], [1, ["all", 0, 0]])).toContain("runs off the end");
  const beside = [c("a", "z"), c("b", "gone"), c("z")];
  expect(errors(beside, null, [0, ["bottom", 0, 0]], [1, ["all", 0, 0], ["bottom", 1, 0]], [0, ["top", 0, 0]])).toContain("not its loaded parents");
  const merge = [c("X", "f", "M"), c("f"), c("M")];
  expect(errors(merge, "M", [1, ["bottom", 1, 1], ["bottom", 1, 0]], [1, ["all", 0, 0], ["top", 1, 1]], [0, ["top", 0, 0]])).toBe("");
  expect(errors(merge, "M", [1, ["bottom", 1, 1], ["bottom", 1, 2]], [1, ["top", 1, 1], ["all", 2, 2]], [0, ["top", 2, 0]])).toContain("a second line to M");
  expect(errors([c("a"), c("M")], "M", [1, ["all", 0, 0]], [0, ["top", 0, 0]])).toContain("lane 0 starts in the wrong row");
});
