import { test, expect } from "bun:test";
import { NO_COUNT, count } from "../mods/stand-ins.js";
import { READ, SAFE, parseStatus, defaultBase, conflictsWith, isMergeCheck, headOf, onlyHereArgs, onlyHereCount } from "./git-read.js";

const Z = (...rows) => rows.join("\0") + "\0";
// The empty tree's ID, as hash-object gives it in a SHA-1 repo and in a SHA-256 one.
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904", EMPTY_256 = "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321";
const HASH = "hash-object -t tree --no-filters /dev/null";
// A fake Git that also answers the empty tree's ID (`tree`'s answer), and leaves every other command to `git`.
const withTree = (git, tree = { code: 0, stdout: `${EMPTY}\n` }) => async (args) => (args.join(" ") === HASH ? tree : git(args));

test("READ: the four options, for the caller to put first, the last one stopping a folder that committed files made a repo", () => {
  expect(READ).toEqual(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", "-c", "safe.bareRepository=explicit"]);
  expect(SAFE).toEqual(["-c", "safe.bareRepository=explicit"]);
});

test("parseStatus: changed, new and conflicted files, whatever their names", () => {
  expect(parseStatus(Z("# branch.oid abc", "# branch.head feat/x", "# branch.upstream origin/feat/x", "# branch.ab +1 -2",
    "1 .M N... 100644 100644 100644 a a a file.js", "2 R. N... 100644 100644 100644 a a R100 new name.js", "? old.js",
    "u UU N... 100644 100644 100644 100644 a a a clash.js", "? fresh.js")))
    .toEqual({ oid: "abc", branch: "feat/x", ahead: 1, behind: 2, changed: 2, fresh: 1, conflicts: 1 }); // "? old.js" is the rename's old path
  expect(parseStatus(Z("# branch.oid (initial)", "# branch.head (detached)"))).toMatchObject({ oid: null, branch: null, changed: 0 });
});

test("conflictsWith: asks once for each pair, lists files only after a conflict, and reads nothing into other codes", async () => {
  const answers = { quiet: 1, names: "tree\0a.js\0b.js\0" }, calls = [], cache = new Map();
  const git = withTree(async (args) => { calls.push(args); return args.includes("--quiet") ? { code: answers.quiet, stdout: "" } : { code: 1, stdout: answers.names }; });
  expect(await conflictsWith(git, "B", "H", cache)).toEqual({ files: 2 });
  expect(await conflictsWith(git, "B", "H", cache)).toEqual({ files: 2 });
  expect(calls.length).toBe(2);
  answers.names = "tree\0";
  expect(await conflictsWith(git, "B", "H2", cache)).toEqual({ files: 0 }); // a conflict that lists no file
  answers.quiet = 0; expect(await conflictsWith(git, "B", "H3", cache)).toBeNull();
  answers.quiet = 129; expect(await conflictsWith(git, "B", "H4", cache)).toBeNull(); // this Git can't
  expect(await conflictsWith(git, "B", "B", cache)).toBeNull();
});

test("conflictsWith: the exact commands, both merge-tree calls ignoring the repo's own attributes, and a failed file list still shows the conflict", async () => {
  for (const tree of [EMPTY, EMPTY_256]) {
    const calls = [];
    const git = async (args) => {
      calls.push(args);
      if (args[0] === "hash-object") return { code: 0, stdout: `${tree}\n` };
      if (args.includes("--quiet")) return { code: 1, stdout: "" };
      throw new Error("lost");
    };
    expect(await conflictsWith(git, "B", "H", new Map())).toEqual({ files: 0 });
    expect(calls).toEqual([
      ["hash-object", "-t", "tree", "--no-filters", "/dev/null"],
      [`--attr-source=${tree}`, "merge-tree", "--write-tree", "--quiet", "B", "H"],
      [`--attr-source=${tree}`, "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "B", "H"],
    ]);
    expect(calls.map(isMergeCheck)).toEqual([false, true, true]);
  }
});

test("conflictsWith: no empty tree's ID is no verdict, kept like 129, and no merge-tree runs", async () => {
  const answers = [[0, ""], [0, "abc\n"], [0, `${EMPTY.toUpperCase()}\n`], [0, `${EMPTY}0\n`], [0, `${EMPTY.slice(1)}\n`], [0, `${EMPTY} x\n`],
    [0, `${EMPTY}\n${EMPTY}\n`], [0, `${EMPTY_256}0\n`], [128, `${EMPTY}\n`], [129, ""], [1, ""]];
  for (const [code, stdout] of answers) {
    const calls = [], cache = new Map();
    const git = async (args) => { calls.push(args[0]); return args[0] === "hash-object" ? { code, stdout } : { code: 1, stdout: "t\0a\0" }; };
    const got = [await conflictsWith(git, "B", "H", cache), await conflictsWith(git, "B", "H", cache)];
    expect([code, stdout, got, calls]).toEqual([code, stdout, [null, null], ["hash-object"]]);
  }
});

test("conflictsWith: a hash-object that rejects is forgotten, like any rejected command, so the next read asks again", async () => {
  let fail = true;
  const calls = [], cache = new Map();
  const git = async (args) => {
    if (args[0] !== "hash-object") { calls.push(args); return { code: 1, stdout: "t\0a\0" }; }
    if (fail) throw new Error("timed out");
    return { code: 0, stdout: `${EMPTY}\n` };
  };
  expect(await conflictsWith(git, "B", "H", cache)).toBeNull();
  expect([cache.size, calls.length]).toEqual([0, 0]);
  fail = false;
  expect(await conflictsWith(git, "B", "H", cache)).toEqual({ files: 1 });
  expect(calls.length).toBe(2);
});

test("isMergeCheck: only merge-tree after an --attr-source with a full ID", () => {
  expect([[`--attr-source=${EMPTY}`, "merge-tree", "--write-tree"], [`--attr-source=${EMPTY_256}`, "merge-tree"]].map(isMergeCheck)).toEqual([true, true]);
  const not = [["merge-tree", "--write-tree"], [`--attr-source=${EMPTY}`, "log"], ["--attr-source=", "merge-tree"], ["--attr-source=HEAD", "merge-tree"],
    [`--attr-source=${EMPTY.toUpperCase()}`, "merge-tree"], [`--attr-source=${EMPTY}0`, "merge-tree"], ["hash-object", "-t", "tree"], []];
  expect(not.map(isMergeCheck)).toEqual(Array(not.length).fill(false));
});

test("conflictsWith: two callers share one check", async () => {
  let calls = 0;
  const git = withTree(async () => { calls++; return { code: 0, stdout: "" }; });
  const cache = new Map();
  await Promise.all([conflictsWith(git, "B", "H", cache), conflictsWith(git, "B", "H", cache)]);
  expect(calls).toBe(1);
});

test("conflictsWith: a rejected check is forgotten, so the next hover tries again", async () => {
  let fail = true, calls = 0;
  const git = withTree(async () => { calls++; if (fail) throw new Error("lost"); return { code: 1, stdout: "t\0a\0" }; });
  const cache = new Map();
  expect(await conflictsWith(git, "B", "H", cache)).toBeNull();
  expect(cache.size).toBe(0);
  fail = false;
  expect(await conflictsWith(git, "B", "H", cache)).toEqual({ files: 1 });
  expect(calls).toBe(3);
});

test("conflictsWith: only a first call that ends with 128 is forgotten, so the next read asks again; any other code is kept, and any from the second", async () => {
  for (const [first, second, asked] of [[128, 0, 2], [0, 0, 1], [129, 0, 1], [2, 0, 1], [255, 0, 1], [1, 1, 1], [1, 128, 1]]) {
    let n = 0;
    const cache = new Map(), expected = first === 1 ? { files: second === 1 ? 1 : 0 } : null;
    const git = withTree(async (args) => (args.includes("--quiet") ? (n++, { code: first, stdout: "" }) : { code: second, stdout: "tree\0a.js\0" }));
    const answers = [await conflictsWith(git, "B", "H", cache), await conflictsWith(git, "B", "H", cache)];
    expect([first, second, n, answers]).toEqual([first, second, asked, [expected, expected]]);
  }
});

test("conflictsWith: keeps 200 pairs, the oldest out first", async () => {
  let calls = 0;
  const git = withTree(async () => { calls++; return { code: 0, stdout: "" }; });
  const cache = new Map();
  for (let i = 0; i < 201; i++) await conflictsWith(git, "B", `H${i}`, cache);
  expect(cache.size).toBe(200);
  await conflictsWith(git, "B", "H200", cache); // newest: still known
  expect(calls).toBe(201);
  await conflictsWith(git, "B", "H0", cache); // oldest: gone
  expect(calls).toBe(202);
});

const route = (table) => {
  const seen = [];
  const git = async (args) => { seen.push(args); const hit = table.find(([re]) => re.test(args.join(" "))); return hit ? hit[1] : { code: 1, stdout: "" }; };
  return { git, seen };
};

test("defaultBase: origin/HEAD's target first, by its full name, with its short name", async () => {
  const { git, seen } = route([[/symbolic-ref/, { code: 0, stdout: "refs/remotes/origin/trunk\n" }], [/rev-parse/, { code: 0, stdout: "abc\n" }]]);
  expect(await defaultBase(git)).toEqual({ ref: "refs/remotes/origin/trunk", name: "trunk", oid: "abc" });
  expect(seen).toEqual([["symbolic-ref", "-q", "refs/remotes/origin/HEAD"], ["rev-parse", "--verify", "--quiet", "--end-of-options", "refs/remotes/origin/trunk^{commit}"]]);
});

test("defaultBase: an origin/HEAD target that isn't a branch's full name is unknown, never looked up or replaced by another name", async () => {
  for (const target of ["main", "origin/main", "refs/main", "refs/tags/main"]) {
    const { git, seen } = route([[/symbolic-ref/, { code: 0, stdout: `${target}\n` }], [/rev-parse/, { code: 0, stdout: "abc\n" }]]);
    expect([target, await defaultBase(git), seen.length]).toEqual([target, null, 1]);
  }
});

test("defaultBase: without origin/HEAD, the first of origin/main, origin/master, main, master that exists, by full names only", async () => {
  const { git, seen } = route([[/symbolic-ref/, { code: 1, stdout: "" }], [/ refs\/heads\/master\^/, { code: 0, stdout: "m1\n" }]]);
  expect(await defaultBase(git)).toEqual({ ref: "refs/heads/master", name: "master", oid: "m1" });
  expect(seen.slice(1).map((a) => a.at(-1))).toEqual(["refs/remotes/origin/main^{commit}", "refs/remotes/origin/master^{commit}", "refs/heads/main^{commit}", "refs/heads/master^{commit}"]);
  const { git: git2 } = route([[/ refs\/remotes\/origin\/main\^/, { code: 0, stdout: "o1\n" }], [/ refs\/heads\/main\^/, { code: 0, stdout: "m2\n" }]]);
  expect(await defaultBase(git2)).toEqual({ ref: "refs/remotes/origin/main", name: "main", oid: "o1" });
});

test("defaultBase: nothing found, or every read rejecting, is null", async () => {
  expect(await defaultBase(route([]).git)).toBeNull();
  expect(await defaultBase(async () => { throw new Error("lost"); })).toBeNull();
});

test("defaultBase: a rejected read is unknown, never a reason to pick another name", async () => {
  const answers = (reject) => async (args) => {
    const line = args.join(" ");
    if (reject.test(line)) throw new Error("lost");
    if (args[0] === "symbolic-ref") return { code: 0, stdout: "refs/remotes/origin/trunk\n" };
    return / refs\/remotes\/origin\/(trunk|main|master)\^/.test(line) ? { code: 1, stdout: "" } : { code: 0, stdout: "later\n" }; // main would resolve
  };
  expect(await defaultBase(answers(/nothing/))).toEqual({ ref: "refs/heads/main", name: "main", oid: "later" }); // the control
  expect(await defaultBase(answers(/symbolic-ref/))).toBeNull(); // the origin/HEAD read
  expect(await defaultBase(answers(/ refs\/remotes\/origin\/trunk\^/))).toBeNull(); // its target
  expect(await defaultBase(answers(/ refs\/remotes\/origin\/master\^/))).toBeNull(); // a fixed name
});

test("defaultBase: a non-zero exit still tries the next name", async () => {
  const { git } = route([[/symbolic-ref/, { code: 128, stdout: "" }], [/ refs\/remotes\/origin\/main\^/, { code: 128, stdout: "" }], [/ refs\/heads\/main\^/, { code: 0, stdout: "m\n" }]]);
  expect(await defaultBase(git)).toEqual({ ref: "refs/heads/main", name: "main", oid: "m" });
});

test("a branch named like an option never becomes one", async () => {
  const seen = []; await defaultBase(async (args) => { seen.push(args); return { code: 0, stdout: args[0] === "symbolic-ref" ? "refs/remotes/origin/-x\n" : "abc\n" }; });
  expect(seen.map((a) => a.at(-1))).toEqual(["refs/remotes/origin/HEAD", "refs/remotes/origin/-x^{commit}"]);
  for (const args of seen.filter((a) => a[0] === "rev-parse")) expect(args.indexOf("--end-of-options")).toBe(args.length - 2);
});

test("headOf: git symbolic-ref's answer is a branch, detached or unknown", () => {
  const is = (code, stdout = "", stderr = "") => headOf({ code, stdout, stderr }), unknown = { known: false, branch: null };
  for (const b of ["main", "feat/x/y", "(detached)", "x-(detached)", "refs/heads/x", "café x"]) expect(is(0, `refs/heads/${b}\n`)).toEqual({ known: true, branch: b });
  expect(is(0, "refs/heads/a")).toEqual({ known: true, branch: "a" });
  expect(is(1)).toEqual({ known: true, branch: null });
  for (const out of ["", "\n", "main\n", "refs/heads/\n", "refs/heads/a\nb\n", "refs/heads/a\n\n", " refs/heads/a\n", "refs/heads/a b\n", "refs/heads/a\r\n", "refs/heads/a\0\n",
    "refs/remotes/origin/a\n", "refs/foo/a\n"]) expect([out, is(0, out)]).toEqual([out, unknown]);
  for (const r of [is(1, "x"), is(1, "\n"), is(1, "refs/heads/a\n"), is(1, "", "x"), is(128, "", "fatal"), is(128), is(null), is(null, "refs/heads/a\n"), is(129, "refs/heads/a\n"),
    headOf({ code: 0 }), headOf({ code: 1 }), headOf({ code: null })]) expect(r).toEqual(unknown); // a result with no output at all isn't "nothing printed"
});

test("onlyHereArgs: commits on HEAD that no remote and no other local branch has (git's --exclude takes the bare name)", () => {
  expect(onlyHereArgs("feat/x")).toEqual(["rev-list", "--count", "HEAD", "--not", "--remotes", "--exclude=feat/x", "--branches"]);
  expect(onlyHereArgs(null)).toEqual(["rev-list", "--count", "HEAD", "--not", "--remotes", "--branches"]);
});

test("onlyHereCount: a whole number, else null, never 0", () => {
  for (const n of [0, 1, 12]) expect(onlyHereCount(count(n))).toBe(n);
  for (const r of NO_COUNT) expect([r, onlyHereCount(r)]).toEqual([r, null]);
});
