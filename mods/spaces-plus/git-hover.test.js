import { test, expect } from "bun:test";
import { cardParts, unreadParts, readHover, readArgs } from "./git-hover.js";
import { READ, isMergeCheck } from "./git-read.js";

const Z = (...rows) => rows.join("\0") + "\0";
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // the empty tree, in a SHA-1 repo
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const never = new Promise(() => {});

const base = { branch: "feat/x", base: "main", isBase: false, push: 0, pull: 0, behind: 0, status: { changed: 0, fresh: 0, conflicts: 0 }, conflict: null, agent: null, last: { at: 0, subject: "Draft" } };
const now = 5 * 3600e3;
const clean = { changed: 0, fresh: 0, conflicts: 0 };

test("cardParts: a branch that would conflict, with a commit to push", () => {
  expect(cardParts({ ...base, push: 1, behind: 3, conflict: { files: 2 } }, now)).toEqual({ branch: "feat/x", push: 1, pull: 0,
    files: { text: "Nothing to commit", kind: "quiet" }, main: { text: "Would conflict with main: 2 files", kind: "problem" },
    latest: { text: "Draft, 5h ago", kind: "commit" } });
});
test("cardParts: conflicts to fix come before a possible one", () => {
  const p = cardParts({ ...base, behind: 4, status: { changed: 3, fresh: 0, conflicts: 2 }, conflict: { files: 2 } }, now);
  expect([p.files, p.main]).toEqual([{ text: "2 conflicts to fix", kind: "problem" }, { text: "4 behind main", kind: "quiet" }]);
});
test("cardParts: uncommitted work and a working agent's task", () => {
  const p = cardParts({ ...base, status: { changed: 2, fresh: 1, conflicts: 0 }, agent: { name: "Claude Code", task: "Add address validation" } }, now);
  expect([p.files, p.latest]).toEqual([{ text: "Not committed: 2 changed, 1 new", kind: "todo" }, { text: "Add address validation", kind: "task" }]);
});
test("cardParts: says \"or push\" only when it knows, and nothing about files it couldn't read", () => {
  expect(cardParts(base, now).files.text).toBe("Nothing to commit or push");
  expect(cardParts({ ...base, push: null }, now).files.text).toBe("Nothing to commit");
  expect(cardParts({ ...base, status: null }, now).files).toBeNull();
});

test("cardParts: branch is its name, or detached", () => {
  expect(cardParts(base, now).branch).toBe("feat/x");
  expect(cardParts({ ...base, branch: null }, now).branch).toBe("detached");
});

test("cardParts: push is a count, 0 for null or 0; pull only on the default branch", () => {
  const push = (v) => cardParts({ ...base, push: v }, now).push;
  expect([push(null), push(0), push(1), push(3)]).toEqual([0, 0, 1, 3]);
  const main = { ...base, branch: "main", isBase: true };
  const pull = (f, v) => cardParts({ ...f, pull: v }, now).pull;
  expect([pull(main, null), pull(main, 0), pull(main, 1), pull(main, 4)]).toEqual([0, 0, 1, 4]);
  expect([pull(base, null), pull(base, 1), pull(base, 4)]).toEqual([0, 0, 0]);
});

test("cardParts: files words and counts, leaving out a part that is 0", () => {
  const files = (status, extra = {}) => cardParts({ ...base, status, ...extra }, now).files;
  expect(files({ changed: 0, fresh: 0, conflicts: 1 })).toEqual({ text: "1 conflict to fix", kind: "problem" });
  expect(files({ changed: 5, fresh: 5, conflicts: 2 }).text).toBe("2 conflicts to fix");
  expect(files({ changed: 1, fresh: 0, conflicts: 0 })).toEqual({ text: "Not committed: 1 changed", kind: "todo" });
  expect(files({ changed: 0, fresh: 1, conflicts: 0 })).toEqual({ text: "Not committed: 1 new", kind: "todo" });
  expect(files({ changed: 1, fresh: 1, conflicts: 0 }).text).toBe("Not committed: 1 changed, 1 new");
  expect(files(clean, { push: 2 })).toEqual({ text: "Nothing to commit", kind: "quiet" });
  expect(files(clean, { push: 0 })).toEqual({ text: "Nothing to commit or push", kind: "quiet" });
  expect(files(clean, { push: null })).toEqual({ text: "Nothing to commit", kind: "quiet" });
});

test("cardParts: main is null on the default branch (any name) and with no base", () => {
  const busy = { behind: 3, conflict: { files: 2 } };
  expect(cardParts({ ...base, ...busy, branch: "main", isBase: true }, now).main).toBeNull();
  expect(cardParts({ ...base, ...busy, branch: "trunk", base: "trunk", isBase: true }, now).main).toBeNull();
  expect(cardParts({ ...base, ...busy, base: null }, now).main).toBeNull();
});

test("cardParts: main words, using the real default branch's name", () => {
  const main = (extra, name = "main") => cardParts({ ...base, base: name, ...extra }, now).main;
  expect(main({ conflict: { files: 0 } })).toEqual({ text: "Would conflict with main", kind: "problem" });
  expect(main({ conflict: { files: 1 } }).text).toBe("Would conflict with main: 1 file");
  expect(main({ conflict: { files: 2 } }, "develop").text).toBe("Would conflict with develop: 2 files");
  expect(main({ behind: 3 }, "develop")).toEqual({ text: "3 behind develop", kind: "quiet" });
  expect(main({ behind: 1 }).text).toBe("1 behind main");
  expect(main({ behind: 0 })).toBeNull();
  expect(main({ behind: null })).toBeNull();
  expect(main({ behind: 3, conflict: { files: 2 }, status: null }).text).toBe("Would conflict with main: 2 files"); // status unknown: still shown
  expect(main({ behind: 3, conflict: { files: 2 }, status: { ...clean, conflicts: 1 } }).text).toBe("3 behind main");
  expect(main({ conflict: { files: 2 }, status: { ...clean, conflicts: 1 } })).toBeNull();
});

test("cardParts: latest is the task, else the commit with its age, else null", () => {
  expect(cardParts({ ...base, agent: { name: "Claude Code", task: "Go" } }, now).latest).toEqual({ text: "Go", kind: "task" });
  expect(cardParts({ ...base, agent: { name: "Claude Code", task: "  \n " } }, now).latest).toEqual({ text: "Draft, 5h ago", kind: "commit" });
  expect(cardParts({ ...base, agent: { name: "Claude Code", task: "" }, last: null }, now).latest).toBeNull();
  expect(cardParts({ ...base, last: { at: 0, subject: " \n " } }, now).latest).toBeNull();
  expect(cardParts({ ...base, last: null }, now).latest).toBeNull();
  expect(cardParts({ ...base, agent: { name: "Claude Code", task: "Go", status: "working" } }, now).latest).toEqual({ text: "Go", kind: "task" });
});

test("cardParts: a slow status leaves files out even when a conflict is known", () => {
  const p = cardParts({ ...base, behind: 2, status: null, conflict: { files: 2 } }, 0);
  expect([p.files, p.main.text, p.latest.text]).toEqual([null, "Would conflict with main: 2 files", "Draft, just now"]);
});

test("cardParts: does not change its input", () => {
  const facts = { ...base, push: 1, behind: 3, conflict: { files: 2 }, agent: { name: "A", task: "t" }, status: { changed: 1, fresh: 1, conflicts: 1 } };
  const frozen = Object.freeze({ ...facts, status: Object.freeze({ ...facts.status }), agent: Object.freeze({ ...facts.agent }),
    conflict: Object.freeze({ ...facts.conflict }), last: Object.freeze({ ...facts.last }) });
  const before = JSON.stringify(frozen);
  const a = cardParts(frozen, now);
  expect(JSON.stringify(frozen)).toBe(before);
  expect(cardParts(frozen, now)).toEqual(a);
});

test("cardParts: ages", () => {
  const age = (ms) => cardParts({ ...base, last: { at: 0, subject: "s" } }, ms).latest.text;
  expect(age(59e3)).toBe("s, just now");
  expect(age(-5e3)).toBe("s, just now"); // dated in the future
  expect(age(9 * 60e3)).toBe("s, 9m ago");
  expect(age(5 * 3600e3)).toBe("s, 5h ago");
  expect(age(3 * 86400e3)).toBe("s, 3d ago");
});

test("cardParts: tasks and subjects collapse whitespace and stop at 72 characters, whole emoji only", () => {
  const line = (subject) => cardParts({ ...base, last: { at: 0, subject } }, 0).latest.text.replace(/, just now$/, "");
  expect(line("fix:\n  the   thing\t\n")).toBe("fix: the thing");
  expect(line("a".repeat(72))).toBe("a".repeat(72));
  expect(line("a".repeat(73))).toBe("a".repeat(71) + "…");
  expect(line("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦 tail")).toBe("a".repeat(70) + "👨\u{200D}👩\u{200D}👧\u{200D}👦…"); // the family is one character, kept whole
  expect(line("a".repeat(71) + "😀😀")).toBe("a".repeat(71) + "…");
  const task = (t) => cardParts({ ...base, agent: { name: "Claude Code", task: t } }, 0).latest.text;
  expect(task("t".repeat(100))).toBe("t".repeat(71) + "…");
  expect(task("go\n  on")).toBe("go on");
});

test("cardParts: the age is never cut off, even after a subject that was cut", () => {
  expect(cardParts({ ...base, last: { at: 0, subject: "a".repeat(100) } }, now).latest.text).toBe("a".repeat(71) + "…, 5h ago");
});

const WHOLE = { family: "👨\u{200D}👩\u{200D}👧\u{200D}👦", flag: "🇯🇵", "skin tone": "👍🏽", keycap: "1️⃣", "heart on fire": "❤️\u{200D}🔥", emoji: "😀" };
const subjectLine = (subject) => cardParts({ ...base, last: { at: 0, subject } }, 0).latest.text.replace(/, just now$/, "");

for (const [name, c] of Object.entries(WHOLE)) {
  test(`cardParts: a ${name} at the cut-off is kept whole or left out whole`, () => {
    expect(subjectLine("a".repeat(70) + c + "bb")).toBe("a".repeat(70) + c + "…"); // the 71st character still fits
    expect(subjectLine("a".repeat(71) + c + "b")).toBe("a".repeat(71) + "…"); // the 72nd is the ellipsis's place
    expect(subjectLine("a".repeat(71) + c)).toBe("a".repeat(71) + c); // exactly 72: not cut
  });
}

test("cardParts: works where Intl does not exist (QuickJS), and puts it back", () => {
  const saved = globalThis.Intl;
  try {
    delete globalThis.Intl;
    expect(typeof Intl).toBe("undefined");
    expect(subjectLine("a".repeat(70) + WHOLE.family + "bb")).toBe("a".repeat(70) + WHOLE.family + "…");
    expect(cardParts({ ...base, agent: { name: "Claude Code", task: "go" } }, 0).latest.text).toBe("go");
  } finally { globalThis.Intl = saved; }
});

// A fake Git: the first matching row answers; unlisted commands fail with 128, like a repo that can't say.
const fake = (over = []) => {
  const calls = [];
  const rows = [...over,
    [/^symbolic-ref -q HEAD$/, { code: 0, stdout: "refs/heads/feat/x\n" }],
    [/^symbolic-ref -q refs\/remotes\/origin\/HEAD$/, { code: 0, stdout: "refs/remotes/origin/main\n" }],
    [/^rev-parse --verify --quiet HEAD\^\{commit\}$/, { code: 0, stdout: "hhh\n" }],
    [/^rev-parse --verify --quiet --end-of-options refs\/remotes\/origin\/main\^\{commit\}$/, { code: 0, stdout: "bbb\n" }],
    [/^rev-list --left-right --count HEAD\.\.\.@\{upstream\}$/, { code: 0, stdout: "1\t0\n" }],
    [/^rev-list --count hhh\.\.bbb$/, { code: 0, stdout: "4\n" }],
    [/^log -1 /, { code: 0, stdout: "1000 Fix the thing\n" }],
    [/^status /, { code: 0, stdout: Z("# branch.oid hhh", "# branch.head feat/x", "1 .M N... 100644 100644 100644 a a a f.js", "? n.js") }],
    [/^hash-object -t tree --no-filters \/dev\/null$/, { code: 0, stdout: `${EMPTY}\n` }],
    [/^--attr-source=\S+ merge-tree .*--quiet/, { code: 1, stdout: "" }],
    [/^--attr-source=\S+ merge-tree /, { code: 1, stdout: "tree\0a.js\0" }]];
  const git = async (args) => {
    calls.push(args);
    const hit = rows.find(([re]) => re.test(args.join(" ")))?.[1] ?? { code: 128, stdout: "" };
    return typeof hit === "function" ? hit() : hit;
  };
  return { git, calls };
};
const opts = (extra = {}) => ({ cache: new Map(), timeout: 200, sleep: wait, ...extra });
const run = (cmd) => (calls) => calls.filter((a) => a[0] === cmd);
const merges = (calls) => calls.filter(isMergeCheck);
const checking = (calls) => calls.filter((a) => isMergeCheck(a) || a[0] === "hash-object"); // any part of a conflict check

test("readHover: reads everything, and nothing else", async () => {
  const { git, calls } = fake();
  expect(await readHover(git, opts())).toEqual({
    branch: "feat/x", base: "main", isBase: false, push: 1, pull: 0, behind: 4,
    status: { oid: "hhh", branch: "feat/x", ahead: 0, behind: 0, changed: 1, fresh: 1, conflicts: 0 },
    conflict: { files: 1 }, last: { at: 1000000, subject: "Fix the thing" },
  });
  expect(calls.map((a) => a.join(" ")).sort()).toEqual([
    `--attr-source=${EMPTY} merge-tree --write-tree --name-only --no-messages -z bbb hhh`,
    `--attr-source=${EMPTY} merge-tree --write-tree --quiet bbb hhh`,
    "hash-object -t tree --no-filters /dev/null",
    "log -1 --no-show-signature --format=%ct %s",
    "rev-list --count hhh..bbb",
    "rev-list --left-right --count HEAD...@{upstream}",
    "rev-parse --verify --quiet --end-of-options refs/remotes/origin/main^{commit}",
    "rev-parse --verify --quiet HEAD^{commit}",
    "status --porcelain=v2 --branch -z --untracked-files=all",
    "symbolic-ref -q HEAD",
    "symbolic-ref -q refs/remotes/origin/HEAD",
  ]);
});

test("readHover: on the default branch, with no upstream, there is no push, pull, behind or conflict check", async () => {
  const { git, calls } = fake([[/^symbolic-ref -q HEAD$/, { code: 0, stdout: "refs/heads/main\n" }], [/^rev-list --left-right/, { code: 128, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: "main", isBase: true, push: null, pull: null, behind: 0, conflict: null });
  expect(checking(calls)).toEqual([]);
  expect(cardParts({ ...facts }, 5000).branch).toBe("main");
});

test("readHover: detached has no branch, and still counts behind and checks for conflicts", async () => {
  const { git } = fake([[/^symbolic-ref -q HEAD$/, { code: 1, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: null, isBase: false, behind: 4, conflict: { files: 1 } });
  expect(cardParts(facts, 5000)).toMatchObject({ branch: "detached", push: 1, main: { text: "Would conflict with main: 1 file" } });
});

test("readHover: a branch read that rejects, or exits with anything but 0 or 1, rejects (and leaves nothing unhandled)", async () => {
  const lost = fake([[/^symbolic-ref -q HEAD$/, () => { throw new Error("lost"); }], [/^status /, () => { throw new Error("also lost"); }]]);
  await expect(readHover(lost.git, opts())).rejects.toThrow("lost");
  const bad = fake([[/^symbolic-ref -q HEAD$/, { code: 128, stdout: "" }]]);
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
  expect(checking(calls)).toEqual([]);
  expect(calls.filter((a) => a[0] === "rev-list").map((a) => a[1])).toEqual(["--left-right"]);
});

test("readHover: no default branch means behind 0 and no mention of one", async () => {
  const { git, calls } = fake([[/^rev-parse --verify --quiet --end-of-options/, { code: 1, stdout: "" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ base: null, isBase: false, behind: 0, conflict: null });
  expect(checking(calls)).toEqual([]);
});

test("readHover: a status slower than the timeout is null, and the rest is still there", async () => {
  const { git } = fake([[/^status /, () => never]]);
  const facts = await readHover(git, opts({ timeout: 5 }));
  expect(facts).toMatchObject({ status: null, branch: "feat/x", last: { subject: "Fix the thing" } });
  expect(cardParts(facts, 1000000 + 9 * 60e3)).toMatchObject({ branch: "feat/x", push: 1, files: null, main: { text: "Would conflict with main: 1 file" }, latest: { text: "Fix the thing, 9m ago", kind: "commit" } });
});

test("readHover: a slow conflict check is left out now and ready on the next call", async () => {
  let n = 0;
  const { git, calls } = fake([[/^--attr-source=\S+ merge-tree .*--quiet/, async () => { n++; await wait(30); return { code: 1, stdout: "" }; }]]);
  const cache = new Map();
  expect((await readHover(git, opts({ cache, timeout: 5 }))).conflict).toBeNull();
  await wait(60);
  expect((await readHover(git, opts({ cache, timeout: 5 }))).conflict).toEqual({ files: 1 });
  expect(n).toBe(1);
  expect(merges(calls).length).toBe(2);
});

test("readHover: two hovers at once share one conflict check", async () => {
  const { git, calls } = fake();
  const cache = new Map();
  await Promise.all([readHover(git, opts({ cache })), readHover(git, opts({ cache }))]);
  expect(merges(calls).length).toBe(2);
});

test("readHover: a conflict check whose Git rejects is tried again on the next hover", async () => {
  let fail = true;
  const { git, calls } = fake([[/^--attr-source=\S+ merge-tree/, () => { if (fail) throw new Error("lost"); return { code: 1, stdout: "t\0a\0" }; }]]);
  const cache = new Map();
  expect((await readHover(git, opts({ cache }))).conflict).toBeNull();
  fail = false;
  expect((await readHover(git, opts({ cache }))).conflict).toEqual({ files: 1 });
  expect(merges(calls).length).toBe(3);
});

test("readHover: a check against a branch that is level with the default branch is skipped", async () => {
  const { git, calls } = fake([[/^rev-list --count/, { code: 0, stdout: "0\n" }]]);
  expect((await readHover(git, opts())).conflict).toBeNull();
  expect(checking(calls)).toEqual([]);
});

test("readHover: a branch or default branch called -x never becomes an option", async () => {
  const { git, calls } = fake([
    [/^symbolic-ref -q HEAD$/, { code: 0, stdout: "refs/heads/-x\n" }],
    [/^symbolic-ref -q refs\/remotes\/origin\/HEAD$/, { code: 0, stdout: "refs/remotes/origin/-y\n" }],
    [/^rev-parse --verify --quiet --end-of-options refs\/remotes\/origin\/-y\^\{commit\}$/, { code: 0, stdout: "bbb\n" }]]);
  const facts = await readHover(git, opts());
  expect(facts).toMatchObject({ branch: "-x", base: "-y", behind: 4, conflict: { files: 1 } });
  for (const a of calls.filter((c) => c.at(-1).includes("-y"))) expect(a.at(-2)).toBe("--end-of-options"); // only rev-parse sees the name
  expect(calls.flat().filter((a) => a.includes("-x"))).toEqual([]); // the current branch is never passed on
  for (const a of run("rev-list")(calls).concat(merges(calls))) expect(a.join(" ")).not.toMatch(/-[xy]/);
});

test("readHover: the sleep that loses the race can't cause an unhandled rejection", async () => {
  const { git } = fake();
  const facts = await readHover(git, opts({ sleep: () => Promise.reject(new Error("no timer")) }));
  expect(facts.branch).toBe("feat/x");
  await wait(5);
});

test("readArgs: READ first, and --no-lazy-fetch only for a conflict check's merge-tree, before its --attr-source", () => {
  const check = [`--attr-source=${EMPTY}`, "merge-tree", "--write-tree", "--quiet", "B", "H"], tree = ["hash-object", "-t", "tree", "--no-filters", "/dev/null"];
  expect(readArgs(check)).toEqual([...READ, "--no-lazy-fetch", ...check]);
  for (const other of [tree, ["merge-tree", "--write-tree", "B", "H"], ["status"]]) expect(readArgs(other)).toEqual([...READ, ...other]);
});

test("a card that can't be read calls a worktree on no branch \"detached\", as the read one does", () => {
  expect(["(detached)", null, "feat/x"].map((name) => unreadParts(name).branch)).toEqual(["detached", "detached", "feat/x"]);
});
