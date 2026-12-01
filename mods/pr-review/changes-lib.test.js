import { describe, test, expect } from "bun:test";
import { agentIn } from "../spaces-plus/lib.js";
import { parseChanges, keepTicks, gitState, agentsIn, complete, diffOf, drawnDiff } from "./changes-lib.js";

const Z = (...rows) => rows.join("\0") + "\0";
const flat = (out) => parseChanges(out).files.map((f) => [f.letter, f.path, f.untracked]);
const one = (xy, path) => `1 ${xy} N... 100644 100644 100644 a a ${path}`;
const uu = (path) => `u UU N... 100644 100644 100644 100644 a a a ${path}`;

test("parseChanges: letters, conflicts first, and names kept exactly", () => {
  const out = Z("# branch.oid abc", "# branch.head main", "1 .M N... 100644 100644 100644 a a b.js", "1 A. N... 000000 100644 100644 a a a.js",
    "1 .D N... 100644 100644 000000 a a gone.js", "? *.js", "? line\nbreak", "u UU N... 100644 100644 100644 100644 a a a z.js");
  expect(parseChanges(out).files.map((f) => [f.letter, f.path, f.untracked])).toEqual([["U", "z.js", false], ["A", "*.js", true],
    ["A", "a.js", false], ["M", "b.js", false], ["D", "gone.js", false], ["A", "line\nbreak", true]]);
});
test("parseChanges: stops at 1,000 files and says so", () => {
  const many = parseChanges(Z(...Array.from({ length: 1001 }, (_, i) => `? f${i}`)));
  expect([many.files.length, many.limited]).toEqual([1000, true]);
});
test("ticks: none at first, kept while listed, and new files stay unticked", () => {
  const files = (...paths) => paths.map((path) => ({ path }));
  expect([...keepTicks(new Set(), files("a"))]).toEqual([]);
  expect([...keepTicks(new Set(["a", "gone"]), files("a", "new"))]).toEqual(["a"]);
});
test("gitState: a rebase comes before the cherry-pick it runs", () => {
  expect(gitState({ merge: true, rebase: true })).toBe("rebase");
  expect([gitState({}), gitState({ merge: true }), gitState({ rebase: true, pick: true }), gitState({ pick: true }), gitState({ revert: true })])
    .toEqual([null, "merge", "rebase", "cherry-pick", "revert"]);
});

test("parseChanges: paths are kept exactly, whatever is in them", () => {
  const paths = ["a b.js", " lead", "trail ", "tab\there", "new\nline", "-dash", "--force", "it's \"q\"", "héllo wörld/日本語.txt", "? x", "1 .M N... 100644 100644 100644 a a y", "# branch.head evil", "  "];
  const out = Z(...paths.map((p) => one(".M", p)), ...paths.map((p) => `? ${p}`));
  expect(parseChanges(out).files.map((f) => f.path).sort()).toEqual([...paths].sort());
  for (const f of parseChanges(Z(...paths.map((p) => one(".M", p)))).files) expect(f.untracked).toBe(false);
  expect(parseChanges(Z(uu("sp ace  x"))).files[0].path).toBe("sp ace  x");
});

test("parseChanges: header, initial, detached, empty and nothing changed", () => {
  expect(parseChanges(Z("# branch.oid abc", "# branch.head main"))).toEqual({ oid: "abc", branch: "main", files: [], limited: false });
  expect(parseChanges(Z("# branch.oid (initial)", "# branch.head (detached)"))).toEqual({ oid: null, branch: null, files: [], limited: false });
  expect(parseChanges("")).toEqual({ oid: null, branch: null, files: [], limited: false });
  expect(parseChanges(Z(one(".M", "a")))).toMatchObject({ oid: null, branch: null });
});

test("parseChanges: letters from the two status characters", () => {
  const cases = { ".M": "M", "M.": "M", MM: "M", ".T": "M", "T.": "M", "D.": "D", ".D": "D", MD: "D", AD: "D", "A.": "A", ".A": "A", AM: "A", AA: "A" };
  for (const [xy, letter] of Object.entries(cases)) expect([xy, flat(Z(one(xy, "f")))[0][0]]).toEqual([xy, letter]);
  // submodule columns and a type change keep the path and the M letter
  expect(flat(Z("1 .M S.M. 160000 160000 160000 a a sub mod"))).toEqual([["M", "sub mod", false]]);
  expect(flat(Z("1 T. N... 100644 120000 120000 a a link"))).toEqual([["M", "link", false]]);
});

test("parseChanges: one entry for each path", () => {
  // git rm --cached: deleted in the index, still on disk
  expect(flat(Z(one("D.", "f"), "? f"))).toEqual([["M", "f", true]]);
  expect(flat(Z("? f", one("D.", "f")))).toEqual([["M", "f", true]]);
  expect(flat(Z(one("AD", "f")))).toEqual([["D", "f", false]]);
  expect(flat(Z(one(".A", "f")))).toEqual([["A", "f", false]]);
  expect(flat(Z(one("AM", "f"), "? f"))).toEqual([["M", "f", true]]);
  // a conflict is tracked, whichever comes first
  expect(flat(Z(uu("f"), "? f"))).toEqual([["U", "f", false]]);
  expect(flat(Z("? f", uu("f")))).toEqual([["U", "f", false]]);
  expect(flat(Z(uu("f"), one(".M", "f")))).toEqual([["U", "f", false]]);
  expect(flat(Z("? f", "? f"))).toEqual([["A", "f", true]]);
});

test("parseChanges: renames are not expected, but never list the old path", () => {
  const out = Z("2 R. N... 100644 100644 100644 a a R100 new name.js", "old name.js", "? other");
  expect(flat(out)).toEqual([["M", "new name.js", false], ["A", "other", true]]);
  expect(flat(Z("2 R. N... 100644 100644 100644 a a R100 n", "? o", "? p"))).toEqual([["M", "n", false], ["A", "p", true]]);
});

test("parseChanges: ignored, unknown and malformed records are skipped, and it never throws", () => {
  const bad = ["! ignored.log", "x what", "1", "1 .M", "1 .M N... 100644 100644 100644 a a", "1 .M N... 100644 100644 100644 a a ", "1 M N... 100644 100644 100644 a a p",
    "u UU N... 100644 100644 100644 100644 a a a", "u UU N... 100644 100644 100644 100644 a a a ", "?", "? ", "", "# branch.ab +1 -2", "# other"];
  expect(flat(Z(...bad, one(".M", "ok")))).toEqual([["M", "ok", false]]);
  expect(flat("1 .M N... 100644 100644 100644 a a cut")).toEqual([["M", "cut", false]]); // no trailing NUL
  expect(flat(Z("u UU N... 100644 100644 100644 100644 a a"))).toEqual([]); // cut-off u record
  expect(flat(Z("1 .M N... 100644 100644"))).toEqual([]);
});

test("parseChanges: conflicts first, then by code unit, never by locale", () => {
  const out = Z("? b", "? B", "? a", "? é", "? z", "? Z", uu("zz"), uu("aa"), one(".M", "m"));
  expect(flat(out).map((f) => f[1])).toEqual(["aa", "zz", "B", "Z", "a", "b", "m", "z", "é"]);
});

test("parseChanges: the limit is on distinct paths, after sorting", () => {
  const n = (k) => Array.from({ length: k }, (_, i) => `? f${String(i).padStart(4, "0")}`);
  expect(parseChanges(Z(...n(1000)))).toMatchObject({ limited: false, files: { length: 1000 } });
  expect(parseChanges(Z(...n(1001)))).toMatchObject({ limited: true, files: { length: 1000 } });
  // a duplicate at the limit: 1000 distinct paths with one repeated is not limited
  expect(parseChanges(Z(...n(1000), one(".M", "f0000")))).toMatchObject({ limited: false, files: { length: 1000 } });
  expect(parseChanges(Z(...n(999), one(".M", "f0000"), one(".M", "f0000")))).toMatchObject({ limited: false, files: { length: 999 } });
  // the cut comes after the sort: the last paths are the ones dropped
  const cut = parseChanges(Z(...n(1001).reverse()));
  expect([cut.files[0].path, cut.files[999].path]).toEqual(["f0000", "f0999"]);
  // conflicts survive the cut
  const late = parseChanges(Z(...n(1001), uu("zzz")));
  expect([late.files.length, late.limited, late.files[0].path, late.files[0].letter]).toEqual([1000, true, "zzz", "U"]);
  const many = parseChanges(Z(...Array.from({ length: 1001 }, (_, i) => uu(`c${i}`))));
  expect([many.files.length, many.limited, many.files.every((f) => f.letter === "U")]).toEqual([1000, true, true]);
});

test("parseChanges: gives fresh objects and leaves its input alone", () => {
  const out = Z("# branch.oid a", one(".M", "f"));
  const copy = String(out);
  const a = parseChanges(out), b = parseChanges(out);
  expect(out).toBe(copy);
  expect(a.files).not.toBe(b.files);
  expect(a.files[0]).not.toBe(b.files[0]);
});

test("keepTicks: only paths still listed, a new Set, input untouched, odd files count as empty", () => {
  const ticked = new Set(["a", "gone", "b"]);
  const kept = keepTicks(ticked, [{ path: "a" }, { path: "b" }, { path: "new" }]);
  expect([...kept]).toEqual(["a", "b"]);
  expect(kept).not.toBe(ticked);
  expect([...ticked]).toEqual(["a", "gone", "b"]);
  for (const files of [undefined, null, "a", 5, {}, []]) expect([...keepTicks(new Set(["a"]), files)]).toEqual([]);
  expect([...keepTicks(new Set(["a"]), [null, undefined, {}, { path: "a" }])]).toEqual(["a"]);
  expect(keepTicks(ticked, [{ path: "a" }])).not.toBe(ticked);
});

test("gitState: rebase, merge, cherry-pick, revert, in that order, truthy only", () => {
  expect(gitState({ merge: true, rebase: true, pick: true, revert: true })).toBe("rebase");
  expect(gitState({ merge: true, pick: true, revert: true })).toBe("merge");
  expect(gitState({ pick: true, revert: true })).toBe("cherry-pick");
  expect(gitState({ revert: true })).toBe("revert");
  expect([gitState(), gitState(null), gitState(undefined), gitState({ rebase: 0, merge: "", pick: null, revert: false })]).toEqual([null, null, null, null]);
  expect(gitState({ rebase: 1 })).toBe("rebase");
  expect(gitState({ merge: "x" })).toBe("merge");
});

test("parseChanges: files called __proto__ and constructor are files like any other", () => {
  expect(flat(Z(one(".M", "__proto__"), one(".D", "constructor"), "? toString", uu("hasOwnProperty"))))
    .toEqual([["U", "hasOwnProperty", false], ["M", "__proto__", false], ["D", "constructor", false], ["A", "toString", true]]);
  expect(flat(Z("_ x", "constructor x"))).toEqual([]); // not a kind of record
});

describe("agentsIn", () => {
  const at = (cwd, more, i = 0) => ({ agent: { address: `t${i}`, pane: `p${i}`, status: "working", ...more }, pane: { pane: `p${i}`, cwd } });
  const found = (root, machine, list, worktrees) => {
    const all = list.map(([cwd, more], i) => at(cwd, more, i));
    return agentsIn(root, machine, all.map((x) => x.agent), all.map((x) => x.pane), worktrees).map((a) => a.pane);
  };
  test("those whose folder is root or inside it, by whole names", () => {
    expect(found("/r/shop", null, [["/r/shop"], ["/r/shop/"], ["/r/shop/sub/deep"], ["/r/shop-2"], ["/r/shop-2/sub"], ["/r"], ["/"], ["shop"]])).toEqual(["p0", "p1", "p2"]);
    expect(found("/r/shop/", null, [["/r/shop"], ["/r/shop-2"]])).toEqual(["p0"]);
    expect(found("/", null, [["/x"]])).toEqual(["p0"]);
  });
  test("on that machine only", () => {
    const both = [["/r/shop", { address: "t1" }], ["/r/shop", { address: "box/t2" }], ["/r/shop", { address: "box-2/t3" }]];
    expect(found("/r/shop", null, both)).toEqual(["p0"]);
    expect(found("/r/shop", undefined, both)).toEqual(["p0"]);
    expect(found("/r/shop", "box", both)).toEqual(["p1"]);
  });
  test("in any state, and nowhere when its folder isn't known", () => {
    expect(found("/r", null, [["/r", { status: "blocked" }], ["/r", { status: "idle" }], [null], [""], [7], ["/r", { pane: "gone" }]])).toEqual(["p0", "p1"]);
  });
  test("an agent in a worktree inside this one is only there, as in the sidebar", () => {
    const list = [["/r/shop"], ["/r/shop/.claude/worktrees/x/src"], ["/r/shop/.claude/worktrees/x-2"]], tops = ["/r/shop", "/r/shop/.claude/worktrees/x", "/r"];
    expect(found("/r/shop", null, list, tops)).toEqual(["p0", "p2"]);
    expect(found("/r/shop/.claude/worktrees/x", null, list, tops)).toEqual(["p1"]);
  });
  // spaces-plus' agentIn gives the first working one, and finds its machine by its space
  test("it agrees with the sidebar's agentIn", () => {
    const tops = ["/a/b", "/a/b/.claude/worktrees/x", "/a/bc"], spaces = [{ id: "s", machine: null }, { id: "r", machine: "box" }];
    for (const cwd of ["/a/b", "/a/b/", "/a/b/src", "/a/bc", "/a", "", null, "/a/b/.claude/worktrees/x", "/a/b/.claude/worktrees/xy"]) for (const machine of [null, "box"]) {
      const agent = { address: machine ? "box/t" : "t", pane: "p", space: machine ? "r" : "s", status: "working" }, panes = [{ pane: "p", cwd }];
      for (const top of tops) for (const on of [null, "box"])
        expect([cwd, machine, top, on, agentsIn(top, on, [agent], panes, tops)[0] ?? null])
          .toEqual([cwd, machine, top, on, agentIn(JSON.stringify([on, top]), tops.map((x) => [on, x]), { agents: [agent], panes, spaces })]);
    }
  });
});

describe("a file's diff", () => {
  const file = (path, letter = "M", untracked = false) => ({ path, letter, untracked });
  test("what's read, or what's said with nothing read", () => {
    expect(diffOf(file("-n"), "abc")).toEqual({ noIndex: false, args: ["--literal-pathspecs", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "HEAD", "--", "-n"] });
    expect(diffOf(file("gone", "D"), "abc").args.slice(-3)).toEqual(["HEAD", "--", "gone"]);
    expect(diffOf(file("clash", "U"), "abc").args.slice(-3)).toEqual(["HEAD", "--", "clash"]);
    const fresh = { noIndex: true, args: ["--literal-pathspecs", "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--", "/dev/null", "./-"] };
    expect(diffOf(file("-", "A", true), "abc")).toEqual(fresh);
    expect(diffOf(file("-", "M"), null)).toEqual(fresh); // no commits
    expect(diffOf(file("gone", "D"), null)).toEqual({ say: "Deleted before its first commit" });
    expect(diffOf(file("inner/", "A", true), null)).toEqual({ say: "A separate Git repo" });
  });
  const diff = (header, ...rows) => [`diff --git ${header}`, ...rows].join("\n");
  const answer = (code, stdout = "", stderr = "") => ({ code, stdout, stderr });
  const NEW = diff("a/./n b/./n", "new file mode 100644", "--- /dev/null", "+++ b/./n", "@@ -0,0 +1 @@", "+hi\n");
  test("--no-index: 1 is a difference, but only when it printed one", () => {
    const fresh = diffOf(file("n", "A", true), "abc");
    for (const code of [0, 1]) expect(drawnDiff(file("n"), fresh, answer(code, NEW))).toMatchObject({ status: "added", additions: 1, rows: [{ kind: "hunk" }, { text: "hi" }] });
    expect(() => drawnDiff(file("n"), fresh, answer(1, "", "\nerror: Could not access './n'\nmore"))).toThrow(/^error: Could not access '\.\/n'$/);
    expect(() => drawnDiff(file("n"), fresh, answer(128, NEW, "fatal: no"))).toThrow(/^fatal: no$/);
    expect(() => drawnDiff(file("n"), diffOf(file("n"), "abc"), answer(1, NEW, ""))).toThrow("Git stopped with code 1"); // a tracked file's
  });
  test("a folder, or a link to one: never what's inside it", () => {
    const plan = diffOf(file("link", "A", true), "abc"), say = "A folder, or a link to one";
    expect(drawnDiff(file("link"), plan, answer(1, "", "error: Could not access './link/null'\n"))).toEqual({ say });
    expect(drawnDiff(file("link"), plan, answer(1, NEW.replaceAll("./n", "./link/null")))).toEqual({ say });
    expect(drawnDiff(file("null"), diffOf(file("null", "A", true), "abc"), answer(1, NEW.replaceAll("./n", "./null")))).toMatchObject({ additions: 1 }); // a file called null
  });
  test("complete: under 8 MiB even at 3 bytes a character, and with nul, ending in NUL", () => {
    const most = "x".repeat(2796202);
    expect([complete(""), complete(most), complete(`${most}x`), complete("", { nul: true }), complete("a\0", { nul: true }), complete("a\0b", { nul: true }),
      complete(`${most}\0`, { nul: true })]).toEqual([true, true, false, true, true, false, false]);
  });
  test("a diff that may be cut off says only that, but a failed read still says why", () => {
    const fresh = diffOf(file("link", "A", true), "abc"), long = NEW.padEnd(2796203, "x"), say = "Too large to preview";
    expect(drawnDiff(file("link"), fresh, answer(1, long, "error: Could not access './link/null'\n"))).toEqual({ say });
    expect(drawnDiff(file("link"), fresh, answer(1, long.replaceAll("./n", "./link/null")))).toEqual({ say });
    expect(() => drawnDiff(file("n"), diffOf(file("n"), "abc"), answer(128, long, "fatal: no"))).toThrow(/^fatal: no$/);
  });
  test("what's said in place of a diff that can't be drawn", () => {
    const tracked = diffOf(file("f"), "abc"), fresh = diffOf(file("f", "A", true), "abc");
    expect(drawnDiff(file("f"), tracked, answer(0))).toEqual({ say: "Same as the last commit" });
    expect(drawnDiff(file("f", "D"), tracked, answer(0))).toEqual({ say: "Deleted before its first commit" });
    expect(drawnDiff(file("f"), fresh, answer(1, diff("a/./f b/./f", "new file mode 100644", "")))).toEqual({ say: "Empty file" });
    expect(drawnDiff(file("f"), tracked, answer(0, diff("a/f b/f", "new file mode 100644", "")))).toEqual({ say: "Empty file" });
    expect(drawnDiff(file("f"), tracked, answer(0, "Submodule f 1..2:\n"))).toEqual({ say: "No preview" });
    expect(drawnDiff(file("f"), tracked, answer(0, NEW.padEnd(400001, "x")))).toEqual({ say: "Too large to preview" });
    expect(drawnDiff(file("f"), tracked, answer(0, NEW.padEnd(400000, "x")))).toMatchObject({ additions: 1 });
    expect(drawnDiff(file("f"), tracked, answer(0, diff("a/f b/f", "Binary files a/f and b/f differ", "")))).toMatchObject({ binary: true, rows: [] });
    expect(drawnDiff(file("f"), tracked, answer(0, diff("a/f b/f", "old mode 100644", "new mode 100755", "")))).toMatchObject({ status: "modified", rows: [] });
  });
});
