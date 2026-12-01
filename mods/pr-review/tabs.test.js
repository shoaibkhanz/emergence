// The Git panel's tabs, Changes and Pull requests: which one shows in each copy, what each reads, and that switching
// loses nothing. Through the real init() and render() (tabs-setup.js says how). Their keys, the header and the window
// are in tabs-header.test.js.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { w, view, cx, NOW, kindOf, hold, settle, wake, begin } from "./changes-setup.js";
import { byId, calls, val } from "../sidebar-setup.js";
import { ONE_COMMIT, pr, did, go, end, frame, draw, show, copy, press, pick, pickFile, ask, link, later, key, says, forge, ours } from "./tabs-setup.js";

const NO_REMOTE = "No GitHub or GitLab remote for this repository.", PICK = "Pick a pull request, or Compare branches, to see its changes.";
const DIFF = `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -0,0 +1,9 @@\n${"+x\n".repeat(9)}`;
const never = new Promise(() => {});

beforeEach(begin);
afterEach(end);

describe("which tab shows", () => {
  test("Pull requests the first time; the one picked is kept, and a new copy starts on it", async () => {
    await go();
    expect([view.tab, says().includes(PICK), w.saved["git.last"]]).toEqual(["prs", true, undefined]);
    await pick("changes");
    expect([view.tab, w.saved["git.last"], says().includes("Pick a file to see its changes."), says().includes(PICK)]).toEqual(["changes", "changes", true, false]);
    const reloaded = await copy({ panel: true });
    expect([reloaded.tab, says(reloaded).includes("3 files")]).toEqual(["changes", true]);
    await pick("prs", reloaded);
    expect([reloaded.tab, w.saved["git.last"], (await copy({ panel: true })).tab]).toEqual(["prs", "prs", "prs"]);
  });

  test.each(["log", 5, null, {}, "toString"])("a saved tab that isn't one (%p) is Pull requests, and picking it puts that right", async (last) => {
    await go({ saved: { "git.last": last } });
    expect([view.tab, w.saved["git.last"]]).toEqual(["prs", last]);
    ask("prs");
    await show();
    expect([view.tab, w.saved["git.last"]]).toEqual(["prs", "prs"]);
  });

  test("a link to a PR picks Pull requests, once, and opens it", async () => {
    await go({ saved: { "git.last": "changes" } });
    link(7);
    await show();
    expect([view.tab, view.cur.entry, w.saved["git.last"], w.saved["pr-review.open"]]).toEqual(["prs", 7, "prs", null]);
    await pick("changes");
    link(7, { at: view.handledAt }); // still there: cleared, but shared() is behind
    await show();
    expect(view.tab).toBe("changes");
  });

  test.each([[29999, "changes"], [30000, "prs"], [31000, "prs"]])("a new copy with a git.tab %i ms old shows %s", async (ms, tab) => {
    await go({ saved: { "git.tab": { tab: "changes", at: NOW - ms } } });
    expect([view.tab, ours().length > 0]).toEqual([tab, tab === "changes"]);
  });

  test("each git.tab is used once, one for a tab there isn't is ignored, and a panel clears what it uses, a second later", async () => {
    await go();
    ask("changes");
    const at = Date.now();
    await show();
    expect([view.tab, w.saved["git.tab"]?.at, w.saved["git.last"]]).toEqual(["changes", at, "changes"]);
    await wake(1000);
    expect([view.tab, w.saved["git.tab"], w.saved["git.last"]]).toEqual(["changes", null, "changes"]);
    await pick("prs");
    ask("changes", { at });
    await show();
    expect(view.tab).toBe("prs");
    for (const tab of ["log", undefined, "toString"]) { setSystemTime(Date.now() + 1); ask(tab); await show(); expect([view.tab, w.saved["git.last"]]).toEqual(["prs", "prs"]); }
  });

  test.each([["the link", 1, 2, "prs"], ["the tab", 2, 1, "changes"], ["neither: the link wins", 1, 1, "prs"]])("a link and a tab, both waiting, %s later", async (_which, tabAt, linkAt, tab) => {
    await go({ saved: { "git.tab": { tab: "changes", at: NOW - 1000 + tabAt }, "pr-review.open": { repo: "/r/shop", machine: null, number: 8, at: NOW - 1000 + linkAt } } });
    expect(view.tab).toBe(tab);
    if (tab === "changes") await pick("prs");
    expect(view.cur.entry).toBe(8);
  });

  test("git.tab can name Changes' worktree, for a copy that's new or already showing it", async () => {
    const at = { root: "/r/shop-2", machine: "box" };
    await go({ saved: { "git.tab": { tab: "changes", at: NOW, ...at } } });
    expect(view.changesPane.cur.id).toEqual({ repo: "/r/shop-2", machine: "box" });
    setSystemTime(NOW + 1);
    ask("changes", { root: "/r/shop", machine: null });
    await show();
    expect(view.changesPane.cur.id).toEqual({ repo: "/r/shop", machine: null });
  });
});

describe("several copies", () => {
  test("a git.tab is used once by each panel's copy, with shared() behind, and no copy undoes another's choice", async () => {
    await go({ behind: true });
    const left = await copy({ panel: true }), win = await copy({ placed: true, overlay: "o1" }), copies = [view, left, win];
    const tabs = () => { for (const v of copies) draw(v); return copies.map((v) => v.tab); };
    ask("changes");
    expect(tabs()).toEqual(["prs", "prs", "prs"]);
    frame();
    expect(tabs()).toEqual(["changes", "changes", "prs"]);
    await pick("prs");
    await pick("changes", left);
    await pick("prs");
    await wake(1000);
    expect(w.saved["git.tab"]).toBe(null);
    for (let i = 0; i < 3; i++) expect(tabs()).toEqual(["prs", "changes", "prs"]); // git.tab still says Changes there
    frame();
    for (let i = 0; i < 3; i++) expect([tabs(), w.saved["git.last"]]).toEqual([["prs", "changes", "prs"], "prs"]);
    for (const v of copies) await later(60000, v);
    expect([tabs(), w.saved["git.last"]]).toEqual([["prs", "changes", "prs"], "prs"]);
  });

  describe("the panel, with a window over it", () => {
    const ORDERS = [["panel", "current"], ["panel", "behind"], ["window", "current"], ["window", "behind"]];
    // Both, on that tab. both(): draws each, in that order. → the panel's tab, and the window's.
    async function pair(first, seen, tab) {
      await go({ saved: { "git.last": tab }, behind: seen === "behind" });
      const win = await copy({ placed: true, overlay: "o1", tab });
      w.saved["pr-review.window"] = "o1";
      if (seen === "behind") frame();
      return { win, both: () => { for (const v of first === "panel" ? [view, win] : [win, view]) draw(v); return [view.tab, win.tab]; } };
    }

    test.each(ORDERS)("git.tab, with the %s drawn first and shared() %s: the panel switches, once, and the window never does", async (first, seen) => {
      const { win, both } = await pair(first, seen, "changes"), behind = seen === "behind";
      ask("prs");
      if (behind) { for (let i = 0; i < 3; i++) expect(both()).toEqual(["changes", "changes"]); frame(); }
      for (let i = 0; i < 3; i++) expect([both(), w.saved["git.last"]]).toEqual([["prs", "changes"], "prs"]);
      await pick("changes"); // it isn't used again, before it's cleared or after
      for (let i = 0; i < 3; i++) expect([both(), w.saved["git.last"]]).toEqual([["changes", "changes"], "changes"]);
      await wake(1000);
      expect([both(), w.saved["git.tab"]]).toEqual([["changes", "changes"], null]);
      if (behind) frame();
      await pick("prs", win); // the window's own choice is only its own
      for (let i = 0; i < 3; i++) expect([both(), w.saved["git.last"]]).toEqual([["changes", "prs"], "changes"]);
      setSystemTime(Date.now() + 1);
      ask("changes");
      const request = w.saved["git.tab"];
      if (behind) frame();
      for (let i = 0; i < 3; i++) await show(win);
      expect([win.tab, w.saved["git.tab"], w.saved["git.last"]]).toEqual(["prs", request, "changes"]);
    });

    // A panel still clears a link as it draws, so a window drawn after that can miss it, unless shared() is behind.
    test.each(ORDERS.map((order) => [...order, order.join() === "panel,current" ? ["prs", "changes"] : ["prs", "prs"]]))("a link, with the %s drawn first and shared() %s: %p", async (first, seen, tabs) => {
      const { win, both } = await pair(first, seen, "changes");
      link(7);
      if (seen === "behind") { expect(both()).toEqual(["changes", "changes"]); frame(); }
      expect([both(), w.saved["pr-review.open"]]).toEqual([tabs, null]);
      did.seen = null;
      for (const v of [view, win]) await show(v);
      expect([view.cur.entry, win.cur?.entry]).toEqual([7, tabs[1] === "prs" ? 7 : undefined]);
      await pick("changes");
      expect([both()[0], w.saved["git.last"]]).toEqual(["changes", "changes"]);
    });
  });

  test.each(["just before it's taken, as shared() is behind", "just after it's taken"])("a panel clears only the git.tab it took: a newer one, written %s, stays until it's taken too", async (when) => {
    await go({ behind: true });
    ask("changes");
    frame();
    const write = () => { setSystemTime(Date.now() + 1); ask("prs"); };
    if (when.startsWith("just before")) write();
    draw();
    await settle();
    if (when.startsWith("just after")) write();
    const newer = w.saved["git.tab"];
    expect([view.tab, newer?.tab]).toEqual(["changes", "prs"]);
    frame(); // well within the second
    await wake(1000);
    expect([view.tab, w.saved["git.tab"]]).toEqual(["changes", newer]);
    await show();
    await wake(1000);
    expect([view.tab, w.saved["git.tab"]]).toEqual(["prs", null]);
  });

  test("a hidden panel takes a request once it shows", async () => {
    await go({ hidden: true });
    ask("changes");
    draw();
    expect([view.tab, w.saved["git.tab"].tab]).toEqual(["prs", "changes"]);
    w.hidden = false;
    await show();
    await wake(1000);
    expect([view.tab, w.saved["git.tab"]]).toEqual(["changes", null]);
  });
});

describe("each tab needs only its own", () => {
  test("with no forge, Changes shows its files, and only Pull requests says why it can't", async () => {
    const gone = new Error("none of the git remotes are known");
    await go({ saved: { "git.last": "changes" }, gh: { "repo view": gone } });
    expect([says().includes("3 files"), says().includes(NO_REMOTE)]).toEqual([true, false]);
    await pick("prs");
    expect(says()).toEqual(expect.arrayContaining([NO_REMOTE, "Try again"]));
    await pick("changes");
    expect([says().includes("3 files"), says().includes(NO_REMOTE), byId(draw(), "pr-retry")]).toEqual([true, false, undefined]);
  });

  test("while the forge takes its time, only Pull requests waits", async () => {
    await go({ gh: { "repo view": never } });
    expect(says()).toContain("Loading repository…");
    await pick("changes");
    expect([says().includes("3 files"), says().includes("Loading repository…")]).toEqual([true, false]);
    await pick("prs");
    expect(says()).toContain("Loading repository…");
  });

  test("on Changes the forge isn't asked anything; back on Pull requests, the list and comments are read once", async () => {
    await go();
    await press("rail-1");
    await later(5000); // the list isn't due again for 25 s
    await pick("changes");
    const n = w.runs.length;
    await later(60000);
    expect([forge(n), ours(n).length > 0]).toEqual([[], true]);
    const back = w.runs.length;
    await pick("prs");
    for (let i = 0; i < 3; i++) await show();
    expect(forge(back).map((line) => line.split(" ").slice(0, 2).join(" ")).sort()).toEqual(["api graphql", "pr list"]);
    const then = w.runs.length;
    await later(10000);
    expect([forge(then).filter((l) => l.startsWith("api graphql")).length, forge(then).filter((l) => l.startsWith("pr list")).length]).toEqual([2, 0]);
  });

  test("a copy that starts on Changes asks the forge nothing until Pull requests shows", async () => {
    await go({ saved: { "git.last": "changes" } });
    await later(60000);
    expect(forge()).toEqual([]);
    await pick("prs");
    expect([forge().filter((l) => l.startsWith("pr list")).length, says().includes("Fix the tax")]).toEqual([1, true]);
  });

  test("on Pull requests, Changes runs nothing", async () => {
    await go();
    await press("rail-1");
    await later(30000);
    expect([ours(), w.watches]).toEqual([[], []]);
    await pick("changes");
    expect(w.watches.filter((x) => x.live).length).toBe(1);
    await pick("prs");
    const n = w.runs.length;
    await later(30000);
    expect([ours(n), w.watches.filter((x) => x.live)]).toEqual([[], []]);
  });

  test("with the window over the panel, going back to Pull requests reads nothing until it closes", async () => {
    await go();
    await press("rail-1");
    await pick("changes");
    w.saved["pr-review.window"] = "o9";
    const n = w.runs.length;
    await pick("prs");
    await later(10000);
    expect(forge(n)).toEqual([]);
    w.saved["pr-review.window"] = null;
    await show();
    expect(forge(n).map((line) => line.split(" ")[1]).sort()).toEqual(["graphql", "list"]);
  });

  test("hidden while on Changes, going back to Pull requests still reads once, after it has found its repo", async () => {
    await go();
    await press("rail-1");
    await pick("changes");
    w.hidden = true;
    await later(10000);
    w.hidden = false;
    await show();
    const slow = hold(), top = w.git["rev-parse"], n = w.runs.length;
    w.git["rev-parse"] = () => slow;
    await pick("prs");
    expect(forge(n)).toEqual([]);
    slow.answer(top({ cwd: w.cwd }));
    await show();
    expect(forge(n).map((line) => line.split(" ")[1]).sort()).toEqual(["graphql", "list"]);
  });

  // What's open, and what coming back to it reads. With lines selected or a commit picked, a compare's poll has nothing
  // to wait for, so it would ask for a redraw at once: drawing refuses that (tabs-setup.js).
  const COMPARE = { "merge-base": "base\n", "log ": "1234567\tann\t2026-12-01T10:00:00Z\tOne\n", "diff --no-color": DIFF, show: DIFF };
  const OPEN = [["a PR", "rail-1", () => {}, ["graphql", "list"]],
    ["Compare branches with lines selected", "rail-0", () => { view.cur.sel = { fi: 0, anchor: 1, focus: 2 }; }, ["list"]],
    ["Compare branches with a commit picked", "rail-0", () => { key("]"); }, ["list"]]];
  const reads = (n) => forge(n).map((line) => line.split(" ")[1]).sort();
  const held = () => { const s = view.cur, d = s.diffs.get(s.entry); return structuredClone([s.name, s.entry, s.sel, d.commit, d.files.length, Boolean(d.polling)]); };
  async function opened(id, set) {
    await go({ gh: COMPARE });
    await press(id);
    set();
    await show();
    const was = held();
    expect([was[4] > 0, id === "rail-1" || Boolean(was[2]) !== Boolean(was[3])]).toEqual([true, true]);
    return was;
  }
  const IN_BETWEEN = {
    "at once": () => {},
    "the panel hidden in between": async () => { w.hidden = true; await later(10000); w.hidden = false; await show(); },
    "with a window on top until then": async (n) => {
      w.saved["pr-review.window"] = "o9";
      await pick("prs");
      await later(10000);
      expect(reads(n)).toEqual([]);
      w.saved["pr-review.window"] = null;
    },
  };
  for (const [how, between] of Object.entries(IN_BETWEEN)) test.each(OPEN)(`back to %s, ${how}: it's read once, and kept`, async (_what, id, set, read) => {
    const was = await opened(id, set);
    await pick("changes");
    const n = w.runs.length;
    await between(n);
    if (view.tab === "changes") await pick("prs");
    for (let i = 0; i < 3; i++) await show();
    expect([reads(n), held()]).toEqual([read, was]);
  });

  test.each(OPEN)("back from %s to another repo, new or known: only that one is read, once", async (_what, id, set) => {
    await opened(id, set);
    const moveTo = async (cwd) => {
      await pick("changes");
      w.cwd = cwd;
      const n = w.runs.length;
      await pick("prs");
      for (let i = 0; i < 3; i++) await show();
      return [reads(n), [...new Set(w.runs.slice(n).filter((r) => r.args[0] === "pr").map((r) => r.cwd))]];
    };
    expect(await moveTo("/r/other")).toEqual([["list", "view"], ["/r/other"]]);
    await press("rail-1");
    await moveTo("/r/shop");
    expect(await moveTo("/r/other")).toEqual([["graphql", "list"], ["/r/other"]]);
  });

  describe("leaving while Pull requests finds its repo", () => {
    // Each lookup, unanswered, with how many there have been.
    const lookups = () => {
      const top = w.git["rev-parse"], asked = [];
      w.git["rev-parse"] = ({ args, cwd }) => { if (args[0] !== "rev-parse") return top({ cwd }); const one = hold(); asked.push(() => one.answer(top({ cwd }))); return one; }; // Changes' are answered
      return asked;
    };
    const FINDING = [["a new repo", () => { w.cwd = "/r/other"; }, "other", ["list", "view"]],
      ["its own, shown again", async () => { w.hidden = true; await later(5000); w.hidden = false; }, "shop", ["graphql", "list"]]];
    const leave = async (start) => { await opened("rail-1", () => {}); const asked = lookups(); await start(); await show(); await pick("changes"); expect(asked.length).toBe(1); return asked; };

    test.each(FINDING)("%s: it starts nothing on Changes, and coming back asks again", async (_what, start, name, read) => {
      const asked = await leave(start), n = w.runs.length;
      asked[0]();
      await later(10000);
      expect([forge(n), view.cur.name]).toEqual([[], "shop"]);
      await pick("prs");
      expect([asked.length, forge(n)]).toEqual([2, []]);
      asked[1]();
      for (let i = 0; i < 3; i++) await show();
      expect([reads(n), view.cur.name, asked.length]).toEqual([read, name, 2]);
    });

    test.each(FINDING)("%s: back before it's answered, only the new lookup counts", async (_what, start, name, read) => {
      const asked = await leave(start), n = w.runs.length;
      await pick("prs");
      asked[0]();
      await show();
      expect([asked.length, forge(n), view.cur.name]).toEqual([2, [], "shop"]);
      asked[1]();
      for (let i = 0; i < 3; i++) await show();
      expect([reads(n), view.cur.name]).toEqual([read, name]);
    });

    test("its own, shown again, then a window on top: coming back still reads nothing until it closes, then once", async () => {
      const [, start] = FINDING[1], asked = await leave(start), n = w.runs.length;
      w.saved["pr-review.window"] = "o9";
      await pick("prs");
      asked.forEach((answer) => answer());
      await show();
      expect([asked.length, forge(n)]).toEqual([2, []]);
      w.saved["pr-review.window"] = null;
      await show();
      asked[2]();
      for (let i = 0; i < 3; i++) await show();
      expect(reads(n)).toEqual(["graphql", "list"]);
    });
  });

  test("Refresh, and whether it turns, are the showing tab's", async () => {
    await go();
    await pick("changes");
    let n = w.runs.length;
    await press("pr-refresh");
    expect([forge(n), ours(n).filter((r) => kindOf(r.args) === "status").length]).toEqual([[], 1]);
    const turns = () => calls(byId(draw(), "pr-refresh"), "child").some(([, icon]) => calls(icon, "spin").length);
    view.cur.prsLoading = true;
    expect(turns()).toBe(false);
    view.changesPane.cur.lanes.list.busy = true;
    expect(turns()).toBe(true);
    await pick("prs");
    view.cur.prsLoading = false;
    expect(turns()).toBe(false);
    n = w.runs.length;
    await press("pr-refresh");
    expect([forge(n).filter((l) => l.startsWith("pr list")).length, ours(n)]).toEqual([1, []]);
  });
});

describe("switching loses nothing", () => {
  const switchTo = async (tab) => { setSystemTime(Date.now() + 1); ask(tab); await show(); }; // asked for: a narrow PR has no tabs
  // PR 8, after a link to 7, with something of everything.
  async function busy(more) {
    await go(more);
    link(7);
    await show();
    expect(view.cur.entry).toBe(7);
    Object.assign(view.cur, { level: "list", entry: null });
    await press("rail-2");
    const s = view.cur, d = s.diffs.get(8);
    Object.assign(d, { fi: 1, view: "diff" });
    Object.assign(s, { level: "diff", sel: { fi: 1, anchor: 1, focus: 2 }, scroll: { 8: 44 }, cursor: 2 });
    d.files[1].hx = 12;
    Object.assign(view, { tag: "nit", talkTag: "major", composeError: "refused", talkError: "no", actError: { thread: "t", msg: "x" }, confirm: 3, finding: true,
      findEvery: false, railOpen: false, filesOpen: false, basePick: "head", draft: { kind: "reply", thread: "t", state: { value: () => "half a reply", release() { throw new Error("dropped"); } } } });
    view.composer.set_value("half a comment");
    view.talkBox.set_value("half a note");
    view.findQ.set_value("long");
    view.diffH = 300;
    draw();
    expect([s.scroll[8], d.files[1].hx, s.sel]).toEqual([44, 12, { fi: 1, anchor: 1, focus: 2 }]); // the drawing limits them, so they're real ones
  }
  const state = () => { const s = view.cur, d = s.diffs.get(8); return structuredClone([s.entry, s.level, s.sel, s.scroll, s.cursor, s.search, d.fi, d.view, d.files[1].hx, view.tag, view.talkTag, view.composeError,
    view.talkError, view.actError, view.confirm, view.finding, view.findEvery, view.railOpen, view.filesOpen, view.basePick, view.draft?.state.value(),
    view.composer.value(), view.talkBox.value(), view.findQ.value()]); };

  test.each([["wide", 1200], ["narrow", 500]])("%s: a half-written comment, reply and note, the selection, the PR, its file, find, errors and scrolls", async (_how, width) => {
    await busy({ width });
    const was = state(), s = view.cur;
    await switchTo("changes");
    await later(30000);
    expect(state()).toEqual(was);
    await switchTo("prs");
    await later(10000);
    expect([view.cur === s, state()]).toEqual([true, was]);
  });

  test("nor does hiding the panel in between, after a link to another PR", async () => {
    await busy();
    const was = state();
    await switchTo("changes");
    w.hidden = true;
    await later(30000);
    w.hidden = false;
    await show();
    await switchTo("prs");
    await later(10000);
    expect(state()).toEqual(was);
  });

  test("the focused pane's repo changes while Changes shows: the comment waits with its own repo", async () => {
    await busy();
    const s = view.cur;
    await switchTo("changes");
    w.cwd = "/r/other";
    await later(10000);
    expect([view.cur === s, view.composer.value(), s.parked, says().slice(0, 1)]).toEqual([true, "half a comment", undefined, ["other"]]);
    await switchTo("prs");
    expect([view.cur.name, view.composer.value(), s.parked.composer]).toEqual(["other", "", "half a comment"]);
    await switchTo("changes");
    w.cwd = "/r/shop";
    await switchTo("prs");
    expect([view.cur === s, view.composer.value(), view.draft.state.value()]).toEqual([true, "half a comment", "half a reply"]);
  });

  test("Changes' own file and find come back too", async () => {
    await go({ saved: { "git.last": "changes" } });
    await pickFile("lib/b.js");
    await press("find-open");
    view.changesPane.findQ.type("x");
    const was = says();
    expect(was).toContain("1 of 1");
    await pick("prs");
    await later(30000);
    expect(says()).not.toContain("1 of 1");
    await pick("changes");
    expect(says()).toEqual(was);
  });

  test("a list that's drawn again keeps its scroll: each has a handle of its own, the same one each time", async () => {
    await go({ gh: ONE_COMMIT });
    await press("rail-1");
    const handle = (id) => val(byId(draw(), id), "track_scroll");
    const had = { "pr-list": handle("pr-list"), files: handle("files") };
    await press("commits-toggle");
    had.commits = handle("commits");
    await pick("changes");
    await pick("prs");
    expect([handle("pr-list") === had["pr-list"], handle("commits") === had.commits, new Set(Object.values(had)).size]).toEqual([true, true, 3]);
    expect(Object.values(had).every(Boolean)).toBe(true);
    const asked = [];
    had.commits.scroll_to_item = (i) => asked.push(i);
    await pick("changes");
    await pick("prs");
    await press("commits-toggle");
    expect([asked, handle("files") === had.files]).toEqual([[], true]);
    await press("commits-toggle");
    expect(asked).toEqual([0]); // opened again, it starts at the top, as it always has
  });

  test("what a text box or a drag was doing ends, so neither goes on behind Changes", async () => {
    await go();
    await press("rail-1");
    Object.assign(view, { typing: true, inFind: true, inSearch: true, dragging: true, bar: { entry: 7, y: 0, scroll: 0, k: 9 } });
    view.diffH = 300;
    view.cur.scroll[7] = 5;
    view.cur.sel = { fi: 0, anchor: 1, focus: 1 };
    let took = 0;
    view.composer.focus = () => { took++; };
    await pick("changes");
    const root = byId(draw(), "pr-review");
    calls(root, "on_mouse_move").at(-1)[1]({ position: { x: 0, y: 90 } }, cx);
    calls(root, "on_mouse_up").at(-1).at(-1)({}, cx);
    expect([view.cur.scroll[7], took]).toEqual([5, 0]);
    await pick("prs");
    expect([view.typing, view.inFind, view.inSearch, key("down"), view.cur.diffs.get(7).fi]).toEqual([false, false, false, true, 1]);
  });
});

test("Compare branches and each PR open on Pull requests, which is where they're picked", async () => {
  await go();
  for (const id of ["rail-0", "rail-1"]) { await press(id); expect([view.tab, view.cur.entry]).toEqual(["prs", id === "rail-0" ? "local" : 7]); }
  await press("pr-compare");
  expect([view.tab, view.cur.entry]).toEqual(["prs", "local"]);
  await pick("changes");
  view.comparePR(view.cur, pr(7), cx);
  expect(view.tab).toBe("prs");
  await pick("changes"); // before Git answers
  expect([view.tab, view.cur.entry]).toEqual(["changes", "local"]);
});
