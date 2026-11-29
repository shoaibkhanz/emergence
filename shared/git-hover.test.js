import { test, expect } from "bun:test";
import { hoverLines, readHover } from "./git-hover.js";

const Z = (...rows) => rows.join("\0") + "\0";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const never = new Promise(() => {});

const base = { branch: "feat/checkout", base: "main", isBase: false, push: 0, pull: 0, behind: 2, conflict: null, agent: null, last: null };
const clean = { changed: 0, fresh: 0, conflicts: 0 };

test("hoverLines: at most three short lines", () => {
  expect(hoverLines({ ...base, status: { changed: 2, fresh: 1, conflicts: 0 }, agent: { name: "Claude Code", task: "Add address validation" } }, 0))
    .toEqual(["feat/checkout, 2 behind main", "2 changed, 1 new", "Claude Code is working: Add address validation"]);
  expect(hoverLines({ ...base, push: 1, behind: 3, status: clean, conflict: { files: 2 }, last: { at: 0, subject: "Draft" } }, 5 * 3600e3))
    .toEqual(["feat/checkout, 1 to push, 3 behind main", "Would conflict with main: 2 files", "Last commit 5h ago: Draft"]);
  expect(hoverLines({ ...base, status: { changed: 1, fresh: 0, conflicts: 1 }, conflict: { files: 0 } }, 0)[1])
    .toBe("1 conflict, 1 changed, would conflict with main");
  expect(hoverLines({ ...base, branch: "main", isBase: true, behind: 0, status: clean }, 0)).toEqual(["main, up to date", "No uncommitted changes"]);
  expect(hoverLines({ ...base, branch: "main", isBase: true, behind: 0, pull: 3, status: clean }, 0)[0]).toBe("main, 3 to pull");
  expect(hoverLines({ ...base, base: null, behind: 0, status: null }, 0)).toEqual(["feat/checkout"]); // slow, and no default branch
});

test("hoverLines: counts and words", () => {
  const f = { ...base, status: { changed: 1, fresh: 0, conflicts: 2 }, conflict: { files: 1 } };
  expect(hoverLines(f, 0)[1]).toBe("2 conflicts, 1 changed, would conflict with main: 1 file");
  expect(hoverLines({ ...base, status: clean, conflict: { files: 0 } }, 0)[1]).toBe("Would conflict with main");
});

test("hoverLines: no upstream says nothing, and the default branch may still have something to push", () => {
  const main = { ...base, branch: "main", isBase: true, behind: 0, status: null };
  expect(hoverLines({ ...main, push: null, pull: null }, 0)).toEqual(["main"]);
  expect(hoverLines({ ...main, push: 2, pull: 0 }, 0)).toEqual(["main, 2 to push"]);
  expect(hoverLines({ ...main, push: 2, pull: 1 }, 0)).toEqual(["main, 2 to push, 1 to pull"]);
  expect(hoverLines({ ...base, push: null, pull: null, behind: 0, status: null }, 0)).toEqual(["feat/checkout"]);
});

test("hoverLines: detached", () => {
  expect(hoverLines({ ...base, branch: null, behind: 0, status: null }, 0)).toEqual(["detached"]);
});

test("hoverLines: a slow status leaves line 2 out even when a conflict is known", () => {
  expect(hoverLines({ ...base, status: null, conflict: { files: 2 }, last: { at: 0, subject: "x" } }, 0))
    .toEqual(["feat/checkout, 2 behind main", "Last commit just now: x"]);
});

test("hoverLines: ages", () => {
  const age = (ms) => hoverLines({ ...base, status: null, last: { at: 0, subject: "s" } }, ms)[1];
  expect(age(59e3)).toBe("Last commit just now: s");
  expect(age(-5e3)).toBe("Last commit just now: s"); // dated in the future
  expect(age(9 * 60e3)).toBe("Last commit 9m ago: s");
  expect(age(5 * 3600e3)).toBe("Last commit 5h ago: s");
  expect(age(3 * 86400e3)).toBe("Last commit 3d ago: s");
});

test("hoverLines: tasks and subjects collapse whitespace and stop at 72 characters, whole emoji only", () => {
  const line = (subject) => hoverLines({ ...base, status: null, last: { at: 0, subject } }, 0)[1].replace("Last commit just now: ", "");
  expect(line("fix:\n  the   thing\t\n")).toBe("fix: the thing");
  expect(line("a".repeat(72))).toBe("a".repeat(72));
  expect(line("a".repeat(73))).toBe("a".repeat(71) + "…");
  expect(line("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦 tail")).toBe("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦…"); // the family is one character, kept whole
  expect(line("a".repeat(71) + "😀😀")).toBe("a".repeat(71) + "…");
  const task = "t".repeat(100);
  expect(line("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦 tail")).toBe("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦…");
  expect(hoverLines({ ...base, status: null, agent: { name: "Claude Code", task } }, 0)[1]).toBe(`Claude Code is working: ${"t".repeat(71)}…`);
});

const WHOLE = { family: "👨\u{200D}👩\u{200D}👧\u{200D}👦", flag: "🇯🇵", "skin tone": "👍🏽", keycap: "1️⃣", "heart on fire": "❤️\u{200D}🔥", emoji: "😀" };
const subjectLine = (subject) => hoverLines({ ...base, status: null, last: { at: 0, subject } }, 0)[1].replace("Last commit just now: ", "");

for (const [name, c] of Object.entries(WHOLE)) {
  test(`hoverLines: a ${name} at the cut-off is kept whole or left out whole`, () => {
    expect(subjectLine("a".repeat(70) + c + "bb")).toBe("a".repeat(70) + c + "…"); // the 71st character still fits
    expect(subjectLine("a".repeat(71) + c + "b")).toBe("a".repeat(71) + "…"); // the 72nd is the ellipsis's place
    expect(subjectLine("a".repeat(71) + c)).toBe("a".repeat(71) + c); // exactly 72: not cut
  });
}

test("hoverLines: works where Intl does not exist (QuickJS), and puts it back", () => {
  const saved = globalThis.Intl;
  try {
    delete globalThis.Intl;
    expect(typeof Intl).toBe("undefined");
    expect(subjectLine("a".repeat(70) + WHOLE.family + "bb")).toBe("a".repeat(70) + WHOLE.family + "…");
    expect(hoverLines({ ...base, status: null, agent: { name: "Claude Code", task: "go" } }, 0)[1]).toBe("Claude Code is working: go");
  } finally { globalThis.Intl = saved; }
});

// A fake Git: the first matching row answers; unlisted commands fail with 128, like a repo that can't say.
const fake = (over = []) => {
  const calls = [];
  const rows = [...over,
    [/^symbolic-ref --short -q HEAD$/, { code: 0, stdout: "feat/x\n" }],
    [/^symbolic-ref --short -q refs\/remotes\/origin\/HEAD$/, { code: 0, stdout: "origin/main\n" }],
    [/^rev-parse --verify --quiet HEAD\^\{commit\}$/, { code: 0, stdout: "hhh\n" }],
    [/^rev-parse --verify --quiet --end-of-options origin\/main\^\{commit\}$/, { code: 0, stdout: "bbb\n" }],
    [/^rev-list --left-right --count HEAD\.\.\.@\{upstream\}$/, { code: 0, stdout: "1\t0\n" }],
    [/^rev-list --count hhh\.\.bbb$/, { code: 0, stdout: "4\n" }],
    [/^log -1 /, { code: 0, stdout: "1000 Fix the thing\n" }],
    [/^status /, { code: 0, stdout: Z("# branch.oid hhh", "# branch.head feat/x", "1 .M N... 100644 100644 100644 a a a f.js", "? n.js") }],
    [/^merge-tree .*--quiet/, { code: 1, stdout: "" }],
    [/^merge-tree /, { code: 1, stdout: "tree\0a.js\0" }]];
  const git = async (args) => {
    calls.push(args);
    const hit = rows.find(([re]) => re.test(args.join(" ")))?.[1] ?? { code: 128, stdout: "" };
    return typeof hit === "function" ? hit() : hit;
  };
  return { git, calls };
};
const opts = (extra = {}) => ({ now: 5000, cache: new Map(), timeout: 200, sleep: wait, ...extra });
const run = (cmd) => (calls) => calls.filter((a) => a[0] === cmd);

test("readHover: reads everything, and nothing else", async () => {
  const { git, calls } = fake();
  expect(await readHover(git, opts())).toEqual({
    branch: "feat/x", base: "main", isBase: false, push: 1, pull: 0, behind: 4, agent: null,
    status: { oid: "hhh", branch: "feat/x", ahead: 0, behind: 0, changed: 1, fresh: 1, conflicts: 0 },
    conflict: { files: 1 }, last: { at: 1000000, subject: "Fix the thing" },
  });
  expect(calls.map((a) => a.join(" ")).sort()).toEqual([
    "log -1 --format=%ct %s",
    "merge-tree --write-tree --name-only --no-messages -z bbb hhh",
    "merge-tree --write-tree --quiet bbb hhh",
    "rev-list --count hhh..bbb",
    "rev-list --left-right --count HEAD...@{upstream}",
    "rev-parse --verify --quiet --end-of-options origin/main^{commit}",
    "rev-parse --verify --quiet HEAD^{commit}",
    "status --porcelain=v2 --branch -z --untracked-files=all",
    "symbolic-ref --short -q HEAD",
    "symbolic-ref --short -q refs/remotes/origin/HEAD",
  ]);
});

test("readHover: on the default branch, with no upstream, there is no push, pull, behind or conflict check", async () => {
  const { git, calls } = fake([[/^symbolic-ref --short -q HEAD$/, { code: 0, stdout: "main\n" }], [/^rev-list --left-right/, { code: 128, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: "main", isBase: true, push: null, pull: null, behind: 0, conflict: null });
  expect(run("merge-tree")(calls)).toEqual([]);
  expect(hoverLines({ ...facts }, 5000)[0]).toBe("main");
});

test("readHover: detached has no branch, and still counts behind and checks for conflicts", async () => {
  const { git } = fake([[/^symbolic-ref --short -q HEAD$/, { code: 1, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: null, isBase: false, behind: 4, conflict: { files: 1 } });
  expect(hoverLines(facts, 5000)[0]).toBe("detached, 1 to push, 4 behind main");
});

test("readHover: a branch read that rejects, or exits with anything but 0 or 1, rejects (and leaves nothing unhandled)", async () => {
  const lost = fake([[/^symbolic-ref --short -q HEAD$/, () => { throw new Error("lost"); }], [/^status /, () => { throw new Error("also lost"); }]]);
  await expect(readHover(lost.git, opts())).rejects.toThrow("lost");
  const bad = fake([[/^symbolic-ref --short -q HEAD$/, { code: 128, stdout: "" }]]);
  await expect(readHover(bad.git, opts())).rejects.toThrow();
  await wait(5);
});

test("readHover: any other read that rejects only leaves its own fact out", async () => {
  const boom = () => { throw new Error("lost"); };
  const { git } = fake([[/^log /, boom], [/^rev-list --left-right/, boom], [/^status /, boom]]);
  expect(await readHover(git, opts())).toMatchObject({ branch: "feat/x", push: null, pull: null, last: null, status: null, behind: 4 });
});

test("readHover: a repo with no commits has no last commit, behind or conflict check", async () => {
  const none = { code: 128, stdout: "" };
  const { git, calls } = fake([[/^rev-parse --verify --quiet HEAD/, { code: 1, stdout: "" }], [/^log /, none], [/^rev-list/, none],
    [/^status /, { code: 0, stdout: Z("# branch.oid (initial)", "# branch.head feat/x", "? n.js") }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: "feat/x", last: null, behind: 0, conflict: null, push: null, pull: null, status: { fresh: 1 } });
  expect(run("merge-tree")(calls)).toEqual([]);
  expect(calls.filter((a) => a[0] === "rev-list").map((a) => a[1])).toEqual(["--left-right"]);
});

test("readHover: no default branch means behind 0 and no mention of one", async () => {
  const { git, calls } = fake([[/^rev-parse --verify --quiet --end-of-options/, { code: 1, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ base: null, isBase: false, behind: 0, conflict: null });
  expect(run("merge-tree")(calls)).toEqual([]);
});

test("readHover: a status slower than the timeout is null, and the rest is still there", async () => {
  const { git } = fake([[/^status /, () => never]]);
  const facts = await readHover(git, opts({ timeout: 5 }));
  expect(facts).toMatchObject({ status: null, branch: "feat/x", last: { subject: "Fix the thing" } });
  expect(hoverLines(facts, 1000000 + 9 * 60e3)).toEqual(["feat/x, 1 to push, 4 behind main", "Last commit 9m ago: Fix the thing"]);
});

test("readHover: a slow conflict check is left out now and ready on the next call", async () => {
  let n = 0;
  const { git, calls } = fake([[/^merge-tree .*--quiet/, async () => { n++; await wait(30); return { code: 1, stdout: "" }; }]]);
  const cache = new Map();
  expect((await readHover(git, opts({ cache, timeout: 5 }))).conflict).toBeNull();
  await wait(60);
  expect((await readHover(git, opts({ cache, timeout: 5 }))).conflict).toEqual({ files: 1 });
  expect(n).toBe(1);
  expect(run("merge-tree")(calls).length).toBe(2);
});

test("readHover: two hovers at once share one conflict check", async () => {
  const { git, calls } = fake();
  const cache = new Map();
  await Promise.all([readHover(git, opts({ cache })), readHover(git, opts({ cache }))]);
  expect(run("merge-tree")(calls).length).toBe(2);
});

test("readHover: a conflict check whose Git rejects is tried again on the next hover", async () => {
  let fail = true;
  const { git, calls } = fake([[/^merge-tree/, () => { if (fail) throw new Error("lost"); return { code: 1, stdout: "t\0a\0" }; }]]);
  const cache = new Map();
  expect((await readHover(git, opts({ cache }))).conflict).toBeNull();
  fail = false;
  expect((await readHover(git, opts({ cache }))).conflict).toEqual({ files: 1 });
  expect(run("merge-tree")(calls).length).toBe(3);
});

test("readHover: a check against a branch that is level with the default branch is skipped", async () => {
  const { git, calls } = fake([[/^rev-list --count/, { code: 0, stdout: "0\n" }]]);
  expect((await readHover(git, opts())).conflict).toBeNull();
  expect(run("merge-tree")(calls)).toEqual([]);
});

test("readHover: a branch or default branch called -x never becomes an option", async () => {
  const { git, calls } = fake([
    [/^symbolic-ref --short -q HEAD$/, { code: 0, stdout: "-x\n" }],
    [/^symbolic-ref --short -q refs\/remotes\/origin\/HEAD$/, { code: 0, stdout: "origin/-y\n" }],
    [/^rev-parse --verify --quiet --end-of-options origin\/-y\^\{commit\}$/, { code: 0, stdout: "bbb\n" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: "-x", base: "-y", behind: 4, conflict: { files: 1 } });
  for (const a of calls.filter((c) => c.at(-1).includes("-y"))) expect(a.at(-2)).toBe("--end-of-options"); // only rev-parse sees the name
  expect(calls.flat().filter((a) => a.includes("-x"))).toEqual([]); // the current branch is never passed on
  for (const a of run("rev-list")(calls).concat(run("merge-tree")(calls))) expect(a.join(" ")).not.toMatch(/-[xy]/);
});

test("readHover: the sleep that loses the race can't cause an unhandled rejection", async () => {
  const { git } = fake();
  const facts = await readHover(git, opts({ sleep: () => Promise.reject(new Error("no timer")) }));
  expect(facts.branch).toBe("feat/x");
  await wait(5);
});
