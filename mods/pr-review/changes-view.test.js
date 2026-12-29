// Changes: what it reads and when, what it draws, its keys, and that PR review is left alone (changes-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { stand, textBox } from "../stand-ins.js";
import { READ } from "./git-read.js";
import { w, view, cx, STATUS, WORKTREES, FILES, ok, failed, listed, patch, ran, kindOf, start, settle, draw, open, c, d, picked, click, pick, key, wake,
  changed, later, says, rowsOf, rowOf, hold, begin, end } from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";

beforeEach(begin);
afterEach(end);

describe("what's read, and when", () => {
  test("each command, in the worktree's top folder, for at most 10 s; no file's diff until it's picked", async () => {
    await open({ cwd: "/r/shop/lib" });
    const at = (cwd) => ({ cwd, on: null, timeout: 10000 });
    expect(w.runs).toEqual([{ args: [...READ, "rev-parse", "--show-toplevel"], ...at("/r/shop/lib") }, { args: STATUS, ...at("/r/shop") }, { args: WORKTREES, ...at("/r/shop") },
      ...["/r/shop/.claude/worktrees/tax", "/r/shop-2"].map((path) => ({ args: [...READ, "status", "--porcelain=v2", "-z", "--untracked-files=all"], ...at(path) }))]);
    for (let i = 0; i < 3; i++) draw();
    await later(10000);
    expect(ran("diff")).toEqual([]);
    expect(says()).toContain("Pick a file to see its changes.");
    await pick("lib/b.js");
    const plain = ["--no-color", "--no-ext-diff", "--no-textconv", "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/"];
    expect(ran("diff")).toEqual([{ args: [...READ, "-c", "diff.suppressBlankEmpty=false", "--literal-pathspecs", "diff", ...plain, "--no-renames", "HEAD", "--", "lib/b.js"], ...at("/r/shop") }]);
    await pick("new.js");
    expect(ran("diff").at(-1).args).toEqual([...READ, "-c", "diff.suppressBlankEmpty=false", "--literal-pathspecs", "diff", "--no-index", ...plain, "--", "/dev/null", "./new.js"]);
    for (const { args } of w.runs) expect(args.slice(0, READ.length)).toEqual(READ);
  });

  // As in Herdr, a test's copy is closed when the test ends: what it still had running never answers (changes-setup.js).
  test("a test that ends with a read running (this one) ...", async () => {
    await open();
    await pick("a.js");
    view.showChanges(false, cx);
    view.showChanges(true, cx);
    draw(); // shown again: its folder is checked, and it's still being checked when the test ends
    expect(picked().file).toBe("a.js");
  });
  test("... adds nothing to the next one's commands", async () => {
    await open();
    expect(w.runs.map((r) => kindOf(r.args))).toEqual(["rev-parse", "status", "worktree", "count", "count"]);
    await settle();
    expect(w.runs.map((r) => kindOf(r.args))).toEqual(["rev-parse", "status", "worktree", "count", "count"]);
  });

  const HIDE = {
    "the panel is hidden": () => { w.hidden = true; return () => { w.hidden = false; }; },
    "another panel shows": () => { w.body = "files"; return () => { w.body = "prs"; }; },
    "the window shows it on top": () => { w.saved["pr-review.window"] = "o2"; return () => { w.saved["pr-review.window"] = null; }; },
    "Herdr's window is out of sight": () => { w.visible = false; return () => { w.visible = true; }; },
    "another tab shows": () => { view.showChanges(false, cx); return () => view.showChanges(true, cx); },
  };
  test("hidden, and the pane moves to another repo: shown again, nothing else is read or watched until its folder is checked", async () => {
    await open();
    const slow = hold(), runs = w.runs.length, watches = w.watches.length;
    const since = () => [w.runs.slice(runs).map((r) => [kindOf(r.args), r.cwd]).filter(([kind]) => kind !== "count"), w.watches.slice(watches).map((x) => x.path)];
    w.hidden = true;
    cx.every(1000);
    w.git["rev-parse"] = () => slow;
    Object.assign(w, { hidden: false, cwd: "/r/other" });
    draw();
    await settle();
    expect(since()).toEqual([[["rev-parse", "/r/other"]], []]);
    slow.answer(ok("/r/other\n"));
    await settle();
    expect([since(), c().cur.name]).toEqual([[[["rev-parse", "/r/other"], ["status", "/r/other"], ["worktree", "/r/other"]], ["/r/other"]], "other"]);
  });

  test.each(Object.keys(HIDE))("when %s, nothing runs; shown again, it reads once", async (why) => {
    await open();
    await pick("a.js");
    const slow = hold();
    w.git.diff = () => slow;
    view.refreshChanges(cx); // a diff being read, and a change waiting its 150 ms
    await settle();
    await changed();
    const show = HIDE[why]();
    cx.every(1000);
    await settle();
    expect(w.watches.filter((x) => x.live)).toEqual([]);
    const n = w.runs.length, redraws = cx.notified;
    await wake(150);
    for (let i = 0; i < 3; i++) await later(10000);
    slow.answer(ok(patch("a.js", "old")));
    await settle();
    expect([w.runs.length, cx.notified, w.watches.some((x) => x.live)]).toEqual([n, redraws, false]);
    w.git.diff = ({ args }) => ok(patch(args.at(-1), "fresh"));
    show();
    draw();
    cx.every(1000);
    draw();
    await settle();
    expect(w.runs.slice(n).map((r) => kindOf(r.args)).sort()).toEqual(["diff", "rev-parse", "status", "worktree"]);
    expect([w.watches.filter((x) => x.live).length, picked().rows.at(-1).text]).toEqual([1, "fresh"]);
  });

  test("hidden during its read: the answer is dropped, and shown again it reads once more", async () => {
    const slow = hold();
    await open({ git: { status: () => slow } });
    view.showChanges(false, cx);
    view.showChanges(true, cx);
    draw();
    await settle();
    expect(ran("status").length).toBe(1); // the first is still running: one waits
    w.git.status = () => ok(listed([".M", "now.js"]));
    slow.answer(ok(listed([".M", "before.js"])));
    await settle();
    expect([ran("status").length, rowsOf()]).toEqual([2, [["now.js", "M"]]]);
  });

  test("ten changes within 150 ms: one read; changes during a read: exactly one more", async () => {
    await open();
    const n = () => ran("status").length;
    expect([n(), w.watches.map((x) => x.path)]).toEqual([1, ["/r/shop"]]);
    for (let i = 0; i < 10; i++) await changed();
    expect([n(), w.sleeps.map((s) => s.ms)]).toEqual([1, [150]]);
    const slow = hold();
    w.git.status = () => slow;
    await wake(150);
    expect(n()).toBe(2);
    for (let i = 0; i < 5; i++) { await changed(); await wake(150); }
    await later(10000);
    expect(n()).toBe(2); // one running, one waiting
    w.git.status = () => ok(listed(...FILES));
    slow.answer(ok(listed(...FILES)));
    await settle();
    expect(n()).toBe(3);
    await settle();
    expect(n()).toBe(3);
  });

  test("it reads every 10 s; a folder that can't be watched is still read then", async () => {
    await open();
    for (const [ms, n] of [[9000, 1], [1000, 2], [9999, 2], [1, 3]]) { await later(ms); expect([ms, ran("status").length]).toEqual([ms, n]); }
    await start();
    stand.herdr.watchFolder = () => Promise.reject(new Error("too many folders"));
    view.showChanges(true, cx);
    draw();
    await settle();
    await later(10000);
    expect(ran("status").length).toBe(2);
  });

  test("on another machine: every command runs there, and nothing is watched", async () => {
    await open({ space: "far" });
    await pick("a.js");
    await later(10000);
    expect([ran("status").length, w.watches.length, [...new Set(w.runs.map((r) => r.on))]]).toEqual([2, 0, ["box"]]);
  });

  test("the picked file is read again with the list, its scroll kept; if it's gone, the next one is picked", async () => {
    await open();
    await pick("a.js");
    const long = (t) => patch("a.js", ...Array.from({ length: 90 }, (_, i) => `${t} ${i}`));
    w.git.diff = () => ok(long("new"));
    await later(10000);
    draw();
    val(byId(draw(), "diff"), "on_scroll_wheel")({ modifiers: {}, delta: { x: 0, y: -300 } }, cx);
    w.git.diff = () => ok(long("newer"));
    await later(10000);
    expect([c().cur.scroll.changes, picked().rows[1].text]).toEqual([300, "newer 0"]);
    w.git.diff = ({ args }) => ok(patch(args.at(-1), "x"));
    w.git.status = () => ok(listed(...FILES.slice(1)));
    await later(10000);
    draw();
    await settle();
    expect([picked().file, c().cur.scroll.changes, ran("diff").at(-1).args.at(-1)]).toEqual(["lib/b.js", 0, "lib/b.js"]);
    w.git.status = () => ok(listed([".M", "0.js"]));
    await later(10000);
    expect(picked().file).toBe("0.js"); // none after it: the last
    w.git.status = () => ok(listed());
    await later(10000);
    expect([picked(), says().includes("Nothing to commit here.")]).toEqual([undefined, true]);
  });
});

describe("an old answer never shows", () => {
  test("a list that answers after you switched worktree, and back", async () => {
    const slow = { "/r/shop": hold(), "/r/shop-2": hold() };
    await open({ git: { status: ({ cwd }) => slow[cwd] } });
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    await settle();
    slow["/r/shop"].answer(ok(listed([".M", "shop-only.js"])));
    await settle();
    expect([c().cur.name, d().files]).toEqual(["shop-2", []]);
    slow["/r/shop-2"].answer(ok(listed([".M", "two-only.js"])));
    await settle();
    expect([rowsOf(), says().includes("shop-only.js")]).toEqual([[["two-only.js", "M"]], false]);
    slow["/r/shop"] = hold();
    view.openChanges(null, { root: "/r/shop", machine: null }, cx);
    await settle();
    expect(says()).not.toContain("two-only.js");
  });

  test("a diff that answers after another file, or another worktree, is picked", async () => {
    await open();
    const slow = { "a.js": hold(), "lib/b.js": hold() };
    w.git.diff = ({ args }) => slow[args.at(-1)] ?? ok(patch(args.at(-1), "x"));
    await pick("a.js");
    await pick("lib/b.js");
    slow["a.js"].answer(ok(patch("a.js", "OLD")));
    await settle();
    expect([picked().file, picked().rows, says().includes("OLD")]).toEqual(["lib/b.js", [], false]);
    expect(says()).toContain("Loading diff…");
    slow["a.js"] = hold();
    slow["lib/b.js"].answer(ok(patch("lib/b.js", "B")));
    await pick("a.js");
    const first = slow["a.js"], second = (slow["a.js"] = hold());
    await pick("lib/b.js");
    await pick("a.js"); // back, with its first read still running
    first.answer(ok(patch("a.js", "FIRST")));
    await settle();
    expect([says().includes("FIRST"), says().includes("Loading diff…")]).toEqual([false, true]);
    second.answer(ok(patch("a.js", "SECOND")));
    await settle();
    expect(picked().rows.at(-1).text).toBe("SECOND");
    slow["lib/b.js"] = hold();
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    await settle();
    await pick("lib/b.js"); // the same name there, still being read here
    slow["lib/b.js"].answer(ok(patch("lib/b.js", "OTHER WORKTREE")));
    await settle();
    view.openChanges(null, { root: "/r/shop", machine: null }, cx);
    draw();
    expect(says()).not.toContain("OLD");
  });
});

describe("errors", () => {
  test("a failed or lost read keeps the list, shows its first line, and Try again works", async () => {
    await open();
    await pick("a.js");
    for (const [answer, line] of [[failed("\nfatal: index file corrupt\nmore\n"), "fatal: index file corrupt"], [failed("", 3), "Git stopped with code 3"]]) {
      w.git.status = () => answer;
      await later(10000);
      expect([rowsOf().length, says().includes(line), says().includes("more"), says().includes("x")]).toEqual([3, true, false, true]);
    }
    w.git.status = () => { throw new Error("box can't be reached\nat exec"); };
    await later(10000);
    expect(says()).toEqual(expect.arrayContaining(["box can't be reached", "Try again"]));
    w.git.status = () => ok(listed([".M", "a.js"]));
    await click("changes-retry");
    expect([rowsOf().length, byId(draw(), "changes-retry")]).toEqual([1, undefined]);
  });

  test("a list whose first 1,000 names come to over 250,000 characters: none is worked out, and the last list is kept, until they don't", async () => {
    await open();
    const { replace } = String.prototype, names = (first) => Array.from({ length: 1001 }, (_, i) => ["?", String(i).padStart(4, "0").padEnd(i ? 250 : first, "\x01")]);
    let worked = 0;
    String.prototype.replace = function (by, ...more) { if (by instanceof RegExp && "\x00".search(by) === 0) worked++; return replace.call(this, by, ...more); };
    try {
      for (const [total, shows, works] of [[250001, 18, 0], [250000, 250000, 1000], [250001, 250000, 0], [249999, 249999, 1000]]) {
        w.git.status = () => ok(listed(...names(total - 999 * 250)));
        worked = 0;
        await later(10000);
        expect([total, worked, d().files.reduce((n, f) => n + f.file.length, 0), says().includes("These files' names are too long to show here.")]).toEqual([total, works, shows, !works]);
      }
    } finally { String.prototype.replace = replace; }
  });

  test("a failed diff keeps the last one, and one never read says why", async () => {
    await open();
    await pick("a.js");
    w.git.diff = () => failed("fatal: bad object");
    await later(10000);
    expect([picked().rows.at(-1).text, says().includes("fatal: bad object")]).toEqual(["x", true]);
    await pick("new.js");
    expect([picked().rows, says().includes("fatal: bad object"), says().includes("Loading diff…")]).toEqual([[], true, false]);
    w.git.diff = ({ args }) => ok(patch(args.at(-1), "fine"));
    await click("changes-retry");
    expect([picked().rows.at(-1).text, byId(draw(), "changes-retry")]).toEqual(["fine", undefined]);
  });

  test("the first read failing, a folder outside any repo, no folder, and one that can't be asked about", async () => {
    await open({ git: { status: () => failed("fatal: no") } });
    expect(says()).toEqual(expect.arrayContaining(["fatal: no", "Try again"]));
    w.git.status = () => ok(listed(...FILES));
    await click("changes-retry");
    expect(rowsOf().length).toBe(3);
    await open({ git: { "rev-parse": () => failed("fatal: not a git repository (or any of the parent directories): .git") } });
    expect(says()).toEqual(["This folder isn't a git repository."]); // as PR review says it: draw.test.js
    await open({ cwd: null });
    expect([says(), w.runs]).toEqual([["Focus a terminal in a git repository to see its changes."], []]);
    await open({ git: { "rev-parse": () => { throw new Error("box is asleep"); } } });
    expect(says()).toEqual(["box is asleep", "Try again"]);
    w.git["rev-parse"] = () => ok("/r/shop\n");
    await click("changes-retry");
    expect(rowsOf().length).toBe(3);
  });
});

describe("the heading", () => {
  const working = (...where) => {
    w.agents = where.map(([, more], i) => ({ address: `t${i}`, pane: `p${i}`, status: "working", program: { name: ["Claude Code", "Codex"][i % 2] }, ...more }));
    w.panes = where.map(([cwd], i) => ({ pane: `p${i}`, cwd }));
    return says().filter((x) => / here$/.test(x));
  };
  test("who's here, the most urgent: none, one or several, and never one in another worktree or on another machine", async () => {
    await open();
    expect(working()).toEqual([]);
    expect(working(["/r/shop-2"], ["/r/shop", { address: "box/t1" }], ["/r/shop", { status: "idle" }], ["/r/shop/.claude/worktrees/tax/lib"])).toEqual([]);
    expect(working(["/r/shop/sub"], ["/r/shop-2"])).toEqual(["Claude Code is working here"]);
    expect(working(["/r/shop"], ["/r/shop/sub"])).toEqual(["2 agents are working here"]);
    expect(working(["/r/shop"], ["/r/shop", { status: "blocked" }])).toEqual(["Codex is waiting for you here"]);
    expect(working(["/r/shop", { status: "done" }])).toEqual(["Claude Code finished here"]);
  });

  test("the worktree, its branch or why it has none, and how many files, with the conflicts", async () => {
    const heading = async (...rows) => {
      w.git.status = () => ok([...rows, ""].join("\0"));
      view.refreshChanges(cx);
      await settle();
      const root = draw(), list = byId(root, "files-list");
      return [words(byId(root, "changes-where")), list && words(list)[0]];
    };
    await open();
    expect([words(byId(draw(), "changes-where")), words(byId(draw(), "files-list"))[0]]).toEqual([["shop", "main"], "3 files"]);
    expect(await heading("# branch.oid abc", "# branch.head (detached)", "? f")).toEqual([["shop", "detached"], "1 file"]);
    expect(await heading("# branch.oid (initial)", "# branch.head main", "? f")).toEqual([["shop", "No commits yet"], "1 file"]);
    expect(await heading("# branch.oid abc", "# branch.head main", "u UU N... 1 1 1 1 a a a c", "? f")).toEqual([["shop", "main"], "2 files, 1 conflict"]);
    expect(await heading("# branch.oid abc", "# branch.head main", ...Array.from({ length: 1001 }, (_, i) => `? f${i}`))).toEqual([["shop", "main"], "1,000 files, more aren't shown"]);
    expect(rowsOf().length).toBe(1000);
    expect((await heading("# branch.oid abc", "# branch.head main"))[1]).toBe(undefined);
    expect(says()).toContain("Nothing to commit here.");
  });

  test("Changed branches says how many have work that isn't committed, once each is known; the picker lists those first", async () => {
    const counts = { "/r/shop-2": "? a\0? b\0", "/r/shop/.claude/worktrees/tax": "" }, button = () => words(byId(draw(), "changes-worktree"));
    await open({ git: { count: ({ cwd }) => ok(counts[cwd]) } });
    expect(button()).toEqual(["Changed branches", "2"]);
    await click("changes-worktree");
    expect(inside(byId(draw(), "changes-worktrees")).map((row) => words(row))).toEqual([["✓", "shop", "main", "3 files"], ["", "shop-2", "detached", "2 files"], ["", "tax", "feat/tax", "No changes"]]);
    await key("escape");
    w.git.count = ({ cwd }) => (cwd === "/r/shop-2" ? failed("fatal: gone") : ok(""));
    view.refreshChanges(cx);
    await settle();
    expect(button()).toEqual(["Changed branches"]); // one can't be read, so no number
    const before = ran("count").length;
    await later(10000);
    expect(ran("count").length).toBe(before); // the list is read again; the others wait their minute
    await later(60000);
    expect(ran("count").length).toBe(before + 2);
  });

  test("the list hidden: a button says how many files there are, and brings it back", async () => {
    await open({ saved: { "files.list": false } });
    expect([byId(draw(), "files-list"), words(byId(draw(), "files-show"))]).toEqual([undefined, ["3 files"]]);
    await click("files-show");
    await pick("a.js");
    expect(Boolean(byId(draw(), "files-list"))).toBe(true);
    await click("files-hide");
    expect(words(byId(byId(draw(), "file-head"), "files-show"))).toEqual(["3 files"]);
  });
});

describe("the worktree picker", () => {
  const rows = () => inside(byId(draw(), "changes-worktrees")).map((r) => words(r));
  const lit = () => inside(byId(draw(), "changes-worktrees")).filter((r) => calls(r, "bg").length).map((r) => words(r)); // the highlighted row
  test("each worktree's name, branch and most urgent agent, without bare and prunable ones; chosen by keys", async () => {
    await open();
    const put = (...list) => { w.agents = list.map(([, status], i) => ({ address: `t${i}`, pane: `p${i}`, status })); w.panes = list.map(([cwd], i) => ({ pane: `p${i}`, cwd })); };
    put(["/r/shop", "idle"], ["/r/shop/.claude/worktrees/tax", "done"], ["/r/shop/.claude/worktrees/tax", "working"], ["/r/shop-2", "done"], ["/r/shop-2", "working"], ["/r/shop-2/x", "blocked"]);
    await click("changes-worktree");
    expect(rows()).toEqual([["✓", "shop", "main", "3 files"], ["", "tax", "feat/tax", "Working", "No changes"], ["", "shop-2", "detached", "Needs you", "No changes"]]);
    put(["/r/shop", "done"]);
    expect(rows()[0]).toEqual(["✓", "shop", "main", "Finished", "3 files"]);
    expect([await key("up"), await key("enter")]).toEqual([true, true]); // up from the first: the last
    expect([c().cur.id, c().picking, ran("status").at(-1).cwd]).toEqual([{ repo: "/r/shop-2", machine: null }, false, "/r/shop-2"]);
    await click("changes-worktree");
    expect([await key("down"), await key("escape"), c().picking, c().cur.name]).toEqual([true, true, false, "shop-2"]);
    await click("changes-worktree");
    await click("changes-worktree-2"); // shop-2, the open one, has changes: it's first
    expect([c().cur.name, c().picking]).toEqual(["tax", false]);
  });

  test("at most 200 rows, the last saying how many more, and ↑ from the first goes to the last drawn; at most 1,000 worktrees kept, saying so", async () => {
    const trees = (n) => Array.from({ length: n }, (_, i) => (i ? `worktree /r/shop-${i}\ndetached` : "worktree /r/shop\nbranch refs/heads/main")).join("\n\n");
    await open({ git: { worktree: () => ok(trees(250)) } });
    await click("changes-worktree");
    expect([c().cur.worktrees.length, rows().length, rows()[199], rows()[200], says().some((x) => x.includes("worktrees"))]).toEqual([250, 201, ["", "shop-199", "detached"], ["50 more"], false]);
    expect([await key("up"), lit(), await key("enter"), c().cur.name]).toEqual([true, [["", "shop-199", "detached"]], true, "shop-199"]);
    w.git.worktree = () => ok(trees(1284));
    await click("changes-worktree");
    expect([c().cur.worktrees.length, rows().length, rows()[200], says().includes("Showing the first 1,000 worktrees")]).toEqual([1000, 201, ["1,084 more"], true]);
  });

  test.each([[1001, 1000, "801 more"], [80001, 80000, "79,801 more"]])("with %p worktrees and the open one at %p, past the 1,000 kept, it's kept, drawn with ✓ and kept by Enter; \"more\" counts them all", async (n, at, more) => {
    const trees = Array.from({ length: n }, (_, i) => (i ? `worktree /w${i}\ndetached` : "worktree /r/shop\nbranch refs/heads/main")).join("\n\n");
    await open({ git: { worktree: () => ok(trees), status: () => ok(listed()) } });
    view.openChanges(null, { root: `/w${at}`, machine: null }, cx);
    await settle();
    draw();
    await click("changes-worktree");
    const kept = c().cur.worktrees.map((x) => x.path);
    expect([kept.length, kept[998], kept[999], rows()[199], rows()[200], says().includes("Showing the first 1,000 worktrees")])
      .toEqual([1000, "/w998", `/w${at}`, ["✓", `w${at}`, "detached", "No changes"], [more], true]);
    expect([await key("enter"), c().cur.name]).toEqual([true, `w${at}`]);
  }, 60000);

  test("with the open worktree past row 200, it's still drawn and highlighted, and Enter picks it, or the next drawn row after ↓", async () => {
    const trees = Array.from({ length: 1000 }, (_, i) => (i ? `worktree /r/shop-${i}\ndetached` : "worktree /r/shop\nbranch refs/heads/main")).join("\n\n");
    await open({ git: { worktree: () => ok(trees), status: () => ok(listed()) } });
    view.openChanges(null, { root: "/r/shop-700", machine: null }, cx);
    await settle();
    draw();
    await click("changes-worktree");
    expect([rows().length, rows()[199], rows()[200], rows()[199].at(0)]).toEqual([201, ["✓", "shop-700", "detached", "No changes"], ["800 more"], "✓"]);
    expect(lit()).toEqual([["✓", "shop-700", "detached", "No changes"]]); // exactly one drawn row, the open one
    expect([await key("enter"), c().cur.name]).toEqual([true, "shop-700"]);
    await click("changes-worktree");
    expect([await key("down"), await key("enter"), c().cur.name]).toEqual([true, true, "shop"]); // the next drawn row wraps to the first
  });

  // The picker re-reads the worktrees as it opens, and the list can change under the highlight.
  describe("when the list changes while it's open", () => {
    const ten = Array.from({ length: 10 }, (_, i) => (i ? `/w${i}` : "/r/shop"));
    let now = ten;
    const openAt = async (root) => {
      now = ten;
      await open({ git: { worktree: () => ok(now.map((p, i) => (i ? `worktree ${p}\ndetached` : `worktree ${p}\nbranch refs/heads/main`)).join("\n\n")), status: () => ok(listed()) } });
      view.openChanges(null, { root, machine: null }, cx);
      await settle();
      draw();
    };
    test("a worktree above the open one goes as the picker opens: the highlight stays on the open one, and Enter keeps it", async () => {
      await openAt("/w5");
      now = ten.filter((p) => p !== "/w2");
      await click("changes-worktree");
      expect([rows().length, lit()]).toEqual([9, [["✓", "w5", "detached", "No changes"]]]);
      expect([await key("enter"), c().cur.name]).toEqual([true, "w5"]);
    });
    test("the highlighted worktree goes: the highlight goes to the open one, and Enter keeps it", async () => {
      await openAt("/w5");
      await click("changes-worktree");
      expect([await key("down"), lit()]).toEqual([true, [["", "w6", "detached", "No changes"]]]);
      now = ten.filter((p) => p !== "/w6");
      view.readChanges("list", cx);
      await settle();
      expect([rows().length, lit()]).toEqual([9, [["✓", "w5", "detached", "No changes"]]]);
      expect([await key("enter"), c().cur.name]).toEqual([true, "w5"]);
    });
    test("opening it again after ↓ and Escape: the highlight is back on the open one, and Enter keeps it", async () => {
      await openAt("/w5");
      await click("changes-worktree");
      expect([await key("down"), lit()]).toEqual([true, [["", "w6", "detached", "No changes"]]]);
      await key("escape");
      await click("changes-worktree");
      expect(lit()).toEqual([["✓", "w5", "detached", "No changes"]]);
      expect([await key("enter"), c().cur.name]).toEqual([true, "w5"]);
    });
    test.each([[null, ["/w5"]], ["down", ["/w5", "/w6"]]])("the open worktree goes too (after %p): nothing is highlighted, Enter does nothing, and the picker stays open", async (keys, gone) => {
      await openAt("/w5");
      await click("changes-worktree");
      if (keys) await key(keys);
      now = ten.filter((p) => !gone.includes(p));
      view.readChanges("list", cx);
      await settle();
      expect([rows().length, lit(), c().picking]).toEqual([10 - gone.length, [], true]);
      await key("enter");
      expect([c().cur.name, c().picking, lit()]).toEqual(["w5", true, []]); // still the open worktree's name: nothing was opened
    });
    test("with nothing highlighted, ↓ starts from the first drawn row, and stays on its worktree across a re-read", async () => {
      await openAt("/w5");
      await click("changes-worktree");
      now = ten.filter((p) => p !== "/w5");
      view.readChanges("list", cx);
      await settle();
      expect([await key("down"), lit()]).toEqual([true, [["", "w1", "detached", "No changes"]]]);
      now = ten.filter((p) => p !== "/w5" && p !== "/r/shop");
      view.readChanges("list", cx);
      await settle();
      expect(lit()).toEqual([["", "w1", "main", "No changes"]]); // the list's first worktree shows the main branch
    });
  });

  test("a choice lasts until the focused pane moves to another worktree, not to another folder in this one", async () => {
    await open({ cwd: "/r/shop" });
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    const move = async (cwd) => { w.cwd = cwd; draw(); await settle(); return c().cur.name; };
    expect([c().cur.name, await move("/r/shop/lib"), await move("/r/shop/docs")]).toEqual(["shop-2", "shop-2", "shop-2"]);
    expect(await move("/r/shop/.claude/worktrees/tax")).toBe("tax");
    expect(await move("/r/shop")).toBe("shop");
    // Chosen from a folder that's since been deleted: nobody can tell, so it follows the pane.
    view.openChanges(null, { root: "/r/shop-2", machine: null }, cx);
    const top = w.git["rev-parse"];
    w.git["rev-parse"] = (run) => { if (run.cwd === "/r/shop") throw new Error("no such folder"); return top(run); };
    expect(await move("/r/shop/.claude/worktrees/tax")).toBe("tax");
  });

  test("pinWorktree before it's ever shown, or while it's hidden, isn't undone by the pane it was opened from", async () => {
    await start();
    expect(w.saved).toEqual({});
    w.saved["tabs-plus.wide"] = true; // full size since
    view.pinWorktree({ root: "/r/shop-2", machine: "box" }, cx);
    await settle();
    expect([w.runs, view.tab, w.saved]).toEqual([[], "prs", { "tabs-plus.wide": true }]); // it only sets which worktree Changes shows
    view.showChanges(true, cx);
    draw();
    await settle();
    expect([c().cur.id, ran("status")[0].on]).toEqual([{ repo: "/r/shop-2", machine: "box" }, "box"]);
    view.showChanges(false, cx);
    w.cwd = "/r/other";
    view.pinWorktree({ root: "/r/shop", machine: null }, cx);
    view.showChanges(true, cx);
    draw();
    await settle();
    expect(c().cur.id).toEqual({ repo: "/r/shop", machine: null });
  });
});

describe("what it draws", () => {
  const LONG = `${"deep/".repeat(40)}${"long-name-".repeat(20)}.js`;
  test.each([[1200, true], [760, true], [380, true], [379, false], [280, false]])("at %i px", async (width, wide) => {
    await open({ width, git: { status: () => ok(listed(["U", "lib/clash.js"], [".M", LONG], ["?", "line\nbreak"], [".D", "gone.js"], ["A.", "added.js"])) } });
    const shows = () => ({ list: Boolean(byId(draw(), "files-list")), file: Boolean(byId(draw(), "find-open")), back: Boolean(byId(draw(), "changes-back")) });
    const name = `${"long-name-".repeat(20)}.js`, tips = (row) => all(row).flatMap((el) => calls(el, "tooltip").map(([, tip]) => tip));
    expect(rowsOf()).toEqual([[name, "M"], ["clash.js", "Conflict", "U"], ["added.js", "A"], ["gone.js", "D"], ["line\\nbreak", "A"]]);
    expect(d().order.map((fi) => tips(rowOf(draw(), d().files[fi].file)))).toEqual([[LONG, "Modified"], ["lib/clash.js", "Conflict"], ["added.js", "Added"], ["gone.js", "Deleted"], ["line\\nbreak", "Added, not tracked"]]);
    expect(all(rowOf(draw(), LONG)).filter((e) => val(e, "child") === name).map((e) => [calls(e, "truncate").length, val(e, "min_w")])).toEqual([[1, 0]]);
    const list = byId(draw(), "files-list");
    expect([val(list, "w"), val(list, "max_h")]).toEqual(width >= 560 ? [260, undefined] : wide ? [undefined, 190] : [undefined, undefined]); // beside the file, above it, or alone
    expect(shows()).toEqual({ list: true, file: false, back: false });
    await pick(LONG);
    expect(shows()).toEqual({ list: wide, file: true, back: !wide });
    if (!wide) {
      expect(says()).toContain("Modified");
      await click("changes-back");
      expect(shows()).toEqual({ list: true, file: false, back: false });
    }
    await pick("lib/clash.js");
    expect(says()).toContain("Conflict");
  });

  test("more than 300 files are drawn as they scroll into view, in the same order as ↑ and ↓", async () => {
    await open({ git: { status: () => ok(listed(...Array.from({ length: 301 }, (_, i) => [".M", `${i % 2 ? "b" : "a"}/${String(i).padStart(3, "0")}.js`]))) } });
    const list = byId(draw(), "changes-files");
    expect([calls(list, "v_virtual_list")[0].slice(1, 3), rowsOf().slice(0, 2), words(byId(draw(), "files-list"))[0]]).toEqual([[301, 30], [["000.js", "a", "M"], ["002.js", "a", "M"]], "301 files"]);
    val(list, "on_item_click")("b/001.js", cx);
    expect(picked().file).toBe("b/001.js");
    await key("up");
    expect(picked().file).toBe("a/300.js");
  });

  test("a window, 640 px or more, is never narrow", async () => {
    await open({ window: true, width: 640 });
    await pick("a.js");
    expect([Boolean(byId(draw(), "changes-back")), view.narrow]).toEqual([false, undefined]);
  });

  test("side by side or unified, next and previous file, and find in this file only", async () => {
    await open();
    await pick("a.js");
    expect(byId(draw(), "r-0-1")).toBeTruthy();
    await click("split");
    expect([byId(draw(), "p-0-null-1") !== undefined, w.saved["pr-review.split"]]).toEqual([true, true]);
    await click("file-1");
    expect([picked().file, ran("diff").at(-1).args.at(-1)]).toEqual(["new.js", "./new.js"]); // the list's order: lib/b.js, a.js, new.js
    await click("file--1");
    expect(picked().file).toBe("a.js");
    await click("find-open");
    c().findQ.type("x");
    expect(says()).toEqual(expect.arrayContaining(["1 of 1"]));
    expect([byId(draw(), "find-all"), byId(draw(), "find-file")]).toEqual([undefined, undefined]);
  });

  test("no lines to select, comment on or open, and dragging its scrollbar scrolls it", async () => {
    await open({ git: { diff: () => ok(patch("a.js", ...Array.from({ length: 90 }, (_, i) => `line ${i}`)).replace("@@ -1,1 +1,90", "@@ -5,1 +5,90")) } });
    await pick("a.js");
    Object.assign(c(), { diffH: 400 });
    const at = (id, h, e) => calls(byId(draw(), id), h).at(-1).at(-1)({ modifiers: {}, position: { x: 0, y: 0 }, ...e }, cx);
    at("r-0-2", "on_mouse_down");
    at("r-0-4", "on_mouse_move");
    expect([c().cur.sel, calls(byId(draw(), "r-0-2"), "cursor_default").length]).toEqual([null, 1]);
    for (const id of ["composer", "expand-all", "tail-0", "talk-toggle", "commits-toggle", "pr-compare"]) expect([id, byId(draw(), id)]).toEqual([id, undefined]);
    expect(calls(byId(draw(), "r-0-0"), "on_click")).toEqual([]);
    at("diff-bar", "on_mouse_down");
    at("changes", "on_window_mouse_move", { position: { x: 0, y: 40 }, pressed_button: "left" });
    const scrolled = c().cur.scroll.changes;
    expect(scrolled).toBeGreaterThan(0);
    at("changes", "on_window_mouse_up");
    at("changes", "on_window_mouse_move", { position: { x: 0, y: 90 }, pressed_button: "left" });
    expect(c().cur.scroll.changes).toBe(scrolled);
    at("diff-bar", "on_mouse_down");
    at("changes", "on_window_mouse_move", { position: { x: 0, y: 90 } }); // let go outside the window
    expect([c().bar, c().cur.scroll.changes]).toEqual([null, scrolled]);
  });

  test("keys: arrows, ↵, ⌘F and Esc, and any it doesn't use are left for others", async () => {
    await open({ width: 340 });
    expect([await key("escape"), await key("x"), await key("f", { modifiers: { platform: true } })]).toEqual([false, false, false]);
    expect([await key("down"), await key("down"), picked().file, ran("diff")]).toEqual([true, true, "a.js", []]); // only highlighted in the list
    expect([await key("enter"), ran("diff").length, Boolean(byId(draw(), "changes-back"))]).toEqual([true, 1, true]);
    expect([await key("f", { modifiers: { platform: true } }), c().finding]).toEqual([true, true]);
    c().typing = true;
    expect([await key("down"), picked().file]).toEqual([false, "a.js"]);
    expect([await key("escape"), c().finding, await key("escape"), c().cur.level, await key("escape")]).toEqual([true, false, true, "list", false]);
  });

  test("a read or a pane's move that ends find never takes the keyboard, and only gives back the find box's", async () => {
    const ends = { "its files are gone": async () => { w.git.status = () => ok(listed()); await later(10000); }, "the pane moved": async () => { w.cwd = "/r/shop-2"; draw(); await settle(); } };
    for (const [why, end] of Object.entries(ends)) {
      await open();
      let took = 0;
      view.handle.focus = () => { took++; };
      await pick("a.js");
      await click("find-open");
      expect([why, c().findQ.held]).toEqual([why, true]);
      await end();
      expect([why, took, c().finding, c().typing, c().findQ.held]).toEqual([why, 0, false, false, false]);
    }
  });
});

test("nothing in Changes changes anything of PR review's, a half-written comment included", async () => {
  await start({ saved: { "pr-review.wrap": false } }); // one line each: it scrolls sideways
  const file = (path) => ({ path, status: "modified", binary: false, additions: 1, deletions: 0, hx: 12, rows: [{ kind: "hunk", text: "@@ -1 +1 @@", hunk: 0 }, { kind: "add", new: 1, text: "x x", hunk: 0 }] });
  const pr = { id: { repo: "/r/shop", machine: null }, name: "shop", info: { nwo: "a/b", defaultBranch: "main" }, state: "open", search: "tax", entry: 7, cursor: 2, level: "diff", scroll: { 7: 99, changes: 5 },
    sel: { fi: 1, anchor: 1, focus: 1 }, diffs: new Map([[7, { files: [file("a.js"), file("b.js")], order: [0, 1], fi: 1, view: "diff", threads: [], talk: [], commits: [] }]]) };
  Object.assign(view, { cur: pr, repos: new Map([["null|/r/shop", pr]]), finding: true, findHit: { fi: 1, ri: 1 }, findMemo: { q: "x" }, reveal: false, bar: null, narrow: false, railOpen: true,
    tag: "nit", draft: { kind: "reply", state: textBox(cx) }, diffH: 321, diffW: 654, hx: 7, codeW: 11, marks: new Map([[1, 2]]), typing: false, basePick: false });
  view.composer.set_value("half a comment");
  view.findQ.set_value("x");
  view.draft.state.set_value("half a reply");
  let moved = 0;
  view.treeScroll = { scroll_to_item: () => { moved++; } };
  view.composer.focus = () => { moved++; };
  const boxes = () => [view.composer, view.talkBox, view.findQ, view.baseQ, view.search, view.draft.state].map((b) => [b.value(), b.log.length]);
  const plain = (x) => JSON.stringify(x, (k, v) => (["changesPane", "changesOn", "kb", "handle", "cur", "repos"].includes(k) ? undefined : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v));
  const now = () => [Object.keys(view).filter((k) => !["changesPane", "changesOn"].includes(k)).sort(), plain(view), plain(pr), [...pr.diffs].map(plain), view.cur === pr, [...view.repos.values()][0] === pr, boxes(), moved, w.saved];
  const before = structuredClone(now());
  view.showChanges(true, cx);
  draw();
  await settle();
  const long = Array.from({ length: 90 }, (_, i) => `${"x ".repeat(90)}${i}`);
  w.git.diff = ({ args }) => ok(patch(args.at(-1), ...long));
  await pick("a.js");
  c().diffH = 300;
  const at = (id, h, e) => calls(byId(draw(), id), h).at(-1).at(-1)({ modifiers: {}, position: { x: 0, y: 0 }, delta: { x: -30, y: -300 }, ...e }, cx);
  at("diff", "on_size_change", { width: 900, height: 400 });
  at("diff", "on_scroll_wheel");
  at("r-0-20", "on_mouse_down");
  at("r-0-20", "on_mouse_move");
  view.mouseUp(cx); // the panel's own
  for (const id of ["diff-bar", "diff-hbar"]) { at(id, "on_mouse_down"); at("changes", "on_window_mouse_move", { position: { x: 9, y: 9 }, pressed_button: "left" }); view.barMove({ position: { x: 3, y: 3 } }, cx); view.mouseUp(cx); at("changes", "on_window_mouse_up"); }
  await click("find-open");
  c().findQ.type("x");
  c().findQ.submit();
  await click("find-next");
  await click("find-prev");
  await click("find-close");
  for (const k of ["down", "up", "enter"]) await key(k);
  await click("file-1");
  await click("changes-worktree");
  for (const k of ["down", "enter"]) await key(k);
  await later(10000);
  await key("f", { modifiers: { platform: true } });
  await key("escape");
  view.showChanges(false, cx);
  await settle();
  expect(now()).toEqual(before);
  expect([view.composer.value(), view.draft.state.value(), c().cur.name]).toEqual(["half a comment", "half a reply", "tax"]);
});
