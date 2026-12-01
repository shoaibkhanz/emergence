import { test, expect } from "bun:test";
import { parseWorktrees, parseTrack, mergedBranches, addWorktrees, nearest, actionTarget, reopened, cursorOf, changeCount, forceWarn, sweepItems, sweepReport, onlyHereArgs, keptNote, headOf, removes } from "./lib.js";

const PORCELAIN = ["worktree /r", "HEAD a", "branch refs/heads/main", "",
  "worktree /w/feat", "HEAD b", "branch refs/heads/feat/x", "",
  "worktree /w/det", "HEAD c", "detached", "",
  "worktree /w/gone", "HEAD d", "branch refs/heads/old", "prunable gitdir file points to non-existent location", ""].join("\n");

test("parseWorktrees: main, linked, detached, bare, prunable", () => {
  expect(parseWorktrees(PORCELAIN)).toEqual([
    { path: "/r", branch: "main", bare: false, prunable: false },
    { path: "/w/feat", branch: "feat/x", bare: false, prunable: false },
    { path: "/w/det", branch: null, bare: false, prunable: false },
    { path: "/w/gone", branch: "old", bare: false, prunable: true }]);
  expect(parseWorktrees("worktree /b.git\nbare\n")[0].bare).toBe(true);
  expect(parseWorktrees("")).toEqual([]);
});

test("parseTrack: ahead, behind, both, gone, none", () => {
  expect(parseTrack("a [ahead 2]\nb [behind 3]\nc [ahead 1, behind 4]\nd [gone]\ne \n")).toEqual({
    a: { ahead: 2, behind: 0 }, b: { ahead: 0, behind: 3 }, c: { ahead: 1, behind: 4 }, d: { ahead: 0, behind: 0 }, e: { ahead: 0, behind: 0 } });
});

// Main space T at /r on main (repo R), open linked space F at /w/feat on feat/x, other space D (no repo).
const R = JSON.stringify([null, "/r/.git"]);
const space = (id, g, tree = null) => ({ w: { id }, i: 0, g, tree });
const fixture = (fTop = "/w/feat") => [
  space("T", { repo: R, branch: "main", linked: false, top: "/r" }),
  space("F", { repo: R, branch: "feat/x", linked: true, top: fTop }, "└─"),
  space("D", null),
];
const TREES = { [R]: { list: parseWorktrees(PORCELAIN), track: parseTrack("main \nfeat/x [ahead 1]\nold [gone]\n") } };

test("addWorktrees: open worktree once, greyed after nested, main not repeated, prunable and bare skipped", () => {
  const out = addWorktrees(fixture(), TREES, new Set(), {}, new Set(["T"]));
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:F", "o:T", 'p:[null,"/w/det"]', "c:T", "s:D"]);
  const [T, F, , det, , D] = out;
  expect([T.kind, T.kids, T.parent]).toEqual(["space", 2, null]);
  expect([F.kind, F.parent]).toEqual(["space", "s:T"]);
  expect(det).toEqual({ kind: "wt", key: 'p:[null,"/w/det"]', parent: "s:T", on: null, path: "/w/det", label: "det", branch: null, ahead: 0, behind: 0 }); // detached: no branch
  expect([D.kids, D.parent]).toEqual([0, null]);
});

test("addWorktrees: path differs but branch matches an open space -> not greyed", () => {
  const out = addWorktrees(fixture("/private/w/feat"), TREES, new Set(), {}, new Set(["T"]));
  expect(out.filter((r) => r.kind === "wt").map((r) => r.path)).toEqual(["/w/det"]);
});

test("addWorktrees: greyed rows carry their branch's ahead/behind", () => {
  const trees = { [R]: { list: parseWorktrees("worktree /r\nbranch refs/heads/main\n\nworktree /w/fix\nbranch refs/heads/fix/y\n"), track: parseTrack("fix/y [ahead 2, behind 1]\n") } };
  const wt = addWorktrees(fixture(), trees, new Set(), {}, new Set(["T"])).find((r) => r.kind === "wt");
  expect([wt.label, wt.ahead, wt.behind]).toEqual(["fix/y", 2, 1]);
});

test("addWorktrees: folded space keeps kids count, drops child rows", () => {
  const out = addWorktrees(fixture(), TREES, new Set(["T"]));
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:D"]);
  expect(out[0].kids).toBe(2);
});

test("addWorktrees: linked space without its main stays top-level, no greyed rows", () => {
  const out = addWorktrees([space("F", { repo: R, branch: "feat/x", linked: true, top: "/w/feat" })], TREES, new Set());
  expect(out.map((r) => [r.key, r.kids, r.parent])).toEqual([["s:F", 0, null]]);
});

test("addWorktrees: a second space at the main checkout gets no rows of its own", () => {
  const rows = [...fixture(), space("T2", { repo: R, branch: "main", linked: false, top: "/r" })];
  const out = addWorktrees(rows, TREES, new Set(), {}, new Set(["T"]));
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:F", "o:T", 'p:[null,"/w/det"]', "c:T", "s:D", "s:T2"]);
  expect(out.at(-1).kids).toBe(0);
});

test("addWorktrees: remote repo rows carry on, no tree yet -> nested spaces only", () => {
  const RB = JSON.stringify(["box", "/r/.git"]);
  const rows = [space("T", { repo: RB, branch: "main", linked: false, top: "/r" }), space("F", { repo: RB, branch: "feat/x", linked: true, top: "/w/feat" }, "└─")];
  expect(addWorktrees(rows, { [RB]: TREES[R] }, new Set(), {}, new Set(["T"])).find((r) => r.kind === "wt").key).toBe('p:["box","/w/det"]');
  expect(addWorktrees(rows, {}, new Set()).map((r) => [r.key, r.kids])).toEqual([["s:T", 1], ["s:F", 0]]);
});

test("nearest: kept, removed -> previous, all gone -> first, empty -> null", () => {
  expect(nearest(["a", "b", "c"], ["a", "b", "c"], "b")).toBe("b");
  expect(nearest(["a", "c"], ["a", "b", "c"], "b")).toBe("a");
  expect(nearest(["c"], ["a", "b", "c"], "a")).toBe("c");
  expect(nearest([], ["a"], "a")).toBe(null);
  expect(nearest(["x"], [], null)).toBe("x");
});

test("addWorktrees: bare repo (no main checkout) -> its first space shows the worktrees with no space", () => {
  const B = JSON.stringify([null, "/b.git"]);
  const rows = [space("F1", { repo: B, branch: "feat/a", linked: true, top: "/w/a" }), space("F2", { repo: B, branch: "feat/c", linked: true, top: "/w/c" })];
  const trees = { [B]: { list: parseWorktrees("worktree /b.git\nbare\n\nworktree /w/a\nbranch refs/heads/feat/a\n\nworktree /w/b\nbranch refs/heads/feat/b\n\nworktree /w/c\nbranch refs/heads/feat/c\n"), track: {} } };
  const out = addWorktrees(rows, trees, new Set(), {}, new Set(["F1"]));
  expect(out.map((r) => [r.key, r.kids, r.parent])).toEqual([["s:F1", 1, null], ["o:F1", undefined, "s:F1"], ['p:[null,"/w/b"]', undefined, "s:F1"], ["c:F1", undefined, "s:F1"], ["s:F2", 0, null]]);
});

test("addWorktrees: an archived worktree isn't listed", () => {
  const out = addWorktrees(fixture(), TREES, new Set(), { [JSON.stringify([null, "/w/det"])]: null });
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:F", "s:D"]);
  expect(out[0].kids).toBe(1);
});

test("addWorktrees: greyed worktrees fold into one Others row by default", () => {
  const out = addWorktrees(fixture(), TREES, new Set());
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:F", "o:T", "s:D"]);
  expect(out[2]).toEqual({ kind: "others", key: "o:T", parent: "s:T", on: null, id: "T", n: 1, open: false });
  expect(out[0].kids).toBe(2);
});

test("addWorktrees: Others open lists the greyed rows, then Clean up", () => {
  const out = addWorktrees(fixture(), TREES, new Set(), {}, new Set(["T"]));
  expect(out.filter((r) => r.parent === "s:T").map((r) => r.kind)).toEqual(["space", "others", "wt", "clean"]);
  expect(out.find((r) => r.kind === "others").open).toBe(true);
});

test("addWorktrees: Clean up ticks only merged worktrees", () => {
  const list = parseWorktrees("worktree /r\nbranch refs/heads/main\n\nworktree /w/a\nbranch refs/heads/a\n\nworktree /w/b\nbranch refs/heads/b\n");
  const clean = (merged) => addWorktrees(fixture(), { [R]: { list, track: {}, merged } }, new Set(), {}, new Set(["T"])).find((r) => r.kind === "clean");
  expect(clean(new Set(["a"]))).toEqual({ kind: "clean", key: "c:T", parent: "s:T", on: null, ticks: [JSON.stringify([null, "/w/a"])] });
  expect(clean(undefined).ticks).toEqual([]);
});

test("addWorktrees: no greyed worktrees, no Others row", () => {
  const trees = { [R]: { list: parseWorktrees("worktree /r\nbranch refs/heads/main\n\nworktree /w/feat\nbranch refs/heads/feat/x\n"), track: {} } };
  const out = addWorktrees(fixture(), trees, new Set(), {}, new Set(["T"]));
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:F", "s:D"]);
});

test("addWorktrees: archived worktrees aren't counted in Others", () => {
  const out = addWorktrees(fixture(), TREES, new Set(), { [JSON.stringify([null, "/w/det"])]: null }, new Set(["T"]));
  expect(out.some((r) => r.kind === "others" || r.kind === "clean")).toBe(false);
});

test("addWorktrees: folded repo hides Others, keeps the full count", () => {
  const out = addWorktrees(fixture(), TREES, new Set(["T"]), {}, new Set(["T"]));
  expect(out.map((r) => r.key)).toEqual(["s:T", "s:D"]);
  expect(out[0].kids).toBe(2);
});

test("cursorOf: Others and Clean up rows ring nothing", () => {
  expect(cursorOf({ kind: "others", key: "o:T", id: "T" })).toBe(null);
  expect(cursorOf({ kind: "clean", key: "c:T", ticks: [] })).toBe(null);
});

test("nearest: a folded Others takes the cursor of its rows", () => {
  expect(nearest(["s:T", "o:T"], ["s:T", "o:T", "p:x", "c:T"], "p:x")).toBe("o:T");
});

test("mergedBranches: merged into HEAD, but not ones still at HEAD (new, untouched)", () => {
  const out = "main aaa\nfeat/done bbb\nfresh aaa\n\n";
  expect([...mergedBranches(out, "aaa\n")]).toEqual(["feat/done"]);
  expect([...mergedBranches("", "aaa")]).toEqual([]);
});

test("actionTarget: greyed worktree and open linked space; not the main checkout or a plain folder", () => {
  const [T, F, , det, , D] = addWorktrees(fixture(), TREES, new Set(), {}, new Set(["T"]));
  expect(actionTarget(det)).toEqual({ on: null, path: "/w/det", label: "det", branch: null, space: null });
  expect(actionTarget(F)).toEqual({ on: null, path: "/w/feat", label: "feat/x", branch: "feat/x", space: "F" });
  expect(actionTarget(T)).toBe(null);
  expect(actionTarget(D)).toBe(null);
});

test("reopened: archived keys whose worktree is open again in a new space", () => {
  const k = JSON.stringify([null, "/w/feat"]);
  expect(reopened({ [k]: "F" }, fixture())).toEqual([]); // the space being closed by the archive itself
  expect(reopened({ [k]: "old" }, fixture())).toEqual([k]);
  expect(reopened({ [k]: null }, fixture())).toEqual([k]);
});

test("cursorOf: a space row is its space, an unopened worktree its machine and path, nothing else a cursor", () => {
  expect(cursorOf({ kind: "space", key: "s:s1", w: { id: "s1" } })).toEqual({ kind: "space", id: "s1" });
  expect(cursorOf({ kind: "wt", on: null, path: "/w/feat" })).toEqual({ kind: "worktree", on: null, path: "/w/feat" });
  expect(cursorOf(undefined)).toBe(null);
});

test("changeCount: files git status --porcelain lists (null: couldn't tell)", () => {
  expect(changeCount({ code: 0, stdout: " M a.js\n?? b/\n" })).toBe(2);
  expect(changeCount({ code: 0, stdout: "" })).toBe(0);
  expect(changeCount({ code: 128, stdout: "" })).toBe(null);
});

test("forceWarn: what Delete permanently loses", () => {
  expect(forceWarn(2)).toBe("Delete permanently loses its 2 uncommitted changes. Can't be undone.");
  expect(forceWarn(1)).toBe("Delete permanently loses its 1 uncommitted change. Can't be undone.");
  expect(forceWarn(0)).toBe("Delete permanently removes the folder now. Can't be undone.");
  expect(forceWarn(null)).toBe("Delete permanently loses any uncommitted changes. Can't be undone.");
});

test("sweepItems: every linked worktree, never a main, bare or prunable one; archived ones too, with the space to close", () => {
  const trees = {
    [JSON.stringify([null, "/r/.git"])]: { list: parseWorktrees(PORCELAIN) },
    [JSON.stringify(["box", "/b.git"])]: { list: [{ path: "/b.git", branch: null, bare: true, prunable: false }, { path: "/b/x", branch: "x", bare: false, prunable: false }] },
  };
  const opens = [{ repo: JSON.stringify([null, "/r/.git"]), top: "/private/w/feat", branch: "feat/x", id: "s9" }];
  const archived = { [JSON.stringify([null, "/w/det"])]: null };
  expect(sweepItems(trees, opens, archived)).toEqual([
    { key: JSON.stringify([null, "/w/feat"]), on: null, path: "/w/feat", label: "feat/x", branch: "feat/x", repo: "r", space: "s9", archived: false },
    { key: JSON.stringify([null, "/w/det"]), on: null, path: "/w/det", label: "det", branch: null, repo: "r", space: null, archived: true },
    { key: JSON.stringify(["box", "/b/x"]), on: "box", path: "/b/x", label: "x", branch: "x", repo: "b", space: null, archived: false }]);
});

test("sweepReport: what went, what was skipped because it could lose work, what git refused", () => {
  expect(sweepReport(["a", "b"], [], [])).toEqual({ title: "Deleted 2 worktrees", body: "", level: "success" }); // nothing about branches: none was just read
  expect(sweepReport(["a"], ["c", "d"], [])).toEqual({ title: "Deleted 1 worktree", body: "Skipped 2 that could lose work: c, d.", level: "warning" });
  expect(sweepReport([], ["c"], [])).toEqual({ title: "No worktrees deleted", body: "Skipped 1 that could lose work: c.", level: "warning" });
  expect(sweepReport([], [], [["e", "fatal: locked"]])).toEqual({ title: "No worktrees deleted", body: "Couldn't delete e: fatal: locked.", level: "error" });
});

test("onlyHereArgs: commits on HEAD that no remote and no other local branch has (git's --exclude takes the bare name)", () => {
  expect(onlyHereArgs("feat/x")).toEqual(["rev-list", "--count", "HEAD", "--not", "--remotes", "--exclude=feat/x", "--branches"]);
  expect(onlyHereArgs(null)).toEqual(["rev-list", "--count", "HEAD", "--not", "--remotes", "--branches"]);
});

test("keptNote: the amber line saying where a clean worktree's unshared commits stay", () => {
  expect(keptNote(0, "feat/x")).toBeNull();
  for (const branch of ["feat/x", null]) expect(keptNote(null, branch)).toBe("Couldn't check for commits that are only here."); // unknown isn't none
  expect(keptNote(1, "feat/x")).toBe("1 commit is only on feat/x: not pushed or merged. The branch keeps it.");
  expect(keptNote(3, "feat/x")).toBe("3 commits are only on feat/x: not pushed or merged. The branch keeps them.");
  expect(keptNote(1, null)).toBe("1 commit here is on no branch or remote: deleting leaves it behind.");
  expect(keptNote(2, null)).toBe("2 commits here are on no branch or remote: deleting leaves them behind.");
});

test("headOf: git symbolic-ref's answer is a branch, detached or unknown; removes says only what's known", () => {
  const is = (code, stdout = "", stderr = "") => headOf({ code, stdout, stderr }), unknown = { known: false, branch: null };
  for (const b of ["main", "feat/x/y", "(detached)", "x-(detached)", "refs/heads/x", "café x"]) expect(is(0, `refs/heads/${b}\n`)).toEqual({ known: true, branch: b });
  expect(is(1)).toEqual({ known: true, branch: null });
  for (const out of ["", "\n", "main\n", "refs/heads/\n", "refs/heads/a\nb\n", "refs/heads/a\n\n", " refs/heads/a\n", "refs/heads/a b\n", "refs/heads/a\r\n",
    "refs/remotes/origin/a\n", "refs/foo/a\n"]) expect([out, is(0, out)]).toEqual([out, unknown]);
  for (const r of [is(1, "x"), is(1, "\n"), is(1, "", "x"), is(128, "", "fatal"), is(128), is(null), is(129, "refs/heads/a\n"),
    headOf({ code: 0 }), headOf({ code: 1 }), headOf({ code: null })]) expect(r).toEqual(unknown); // a result with no output at all isn't "nothing printed"
  const on = is(0, "refs/heads/a\n"), only = "Removes this folder from disk.";
  for (const n of [0, 1, 12]) expect(removes(on, n)).toBe(`${only} Its branch stays.`);
  for (const n of [null, undefined]) expect(removes(on, n)).toBe(only); // its commits weren't checked: the branch may not exist
  for (const n of [0, 1, null]) expect([removes(is(1), n), removes(unknown, n)]).toEqual([`${only} It isn't on a branch.`, only]);
});

import { hintOf } from "./lib.js";
test("hintOf: what the arrows and ↵ do on each kind of row, as main.js key() does", () => {
  const linked = { linked: true, repo: JSON.stringify([null, "/r/.git"]), top: "/r/wt", branch: "feat/x" };
  expect(hintOf({ kind: "wt", path: "/r/wt", label: "feat/x" }, false)).toBe("← delete  → archive");
  expect(hintOf({ kind: "space", w: { id: "s1" }, g: linked, kids: 2 }, false)).toBe("← delete  → archive"); // key() asks before it folds
  expect(hintOf({ kind: "space", w: { id: "s1" }, g: { linked: false }, kids: 2 }, false)).toBe("← fold");
  expect(hintOf({ kind: "space", w: { id: "s1" }, g: { linked: false }, kids: 2 }, true)).toBe("→ unfold");
  expect(hintOf({ kind: "others", open: false }, false)).toBe("→ show");
  expect(hintOf({ kind: "others", open: true }, false)).toBe("← hide");
  expect(hintOf({ kind: "clean" }, false)).toBe("↵ choose");
  expect(hintOf({ kind: "space", w: { id: "s1" }, g: null, kids: 0 }, false)).toBe("↵ open");
  expect(hintOf(undefined, false)).toBe("");
});
