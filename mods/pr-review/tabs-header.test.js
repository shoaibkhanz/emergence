// The Git panel's tabs: the keys on Changes, the header at each width, the window and full size. Through the real init()
// and render() (tabs-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { w, view, cx, NOW, ok, failed, hold, begin, end } from "./changes-setup.js";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { ONE_COMMIT, did, go, frame, draw, show, copy, press, pick, pickFile, ask, link, key, says, header, forge, ours } from "./tabs-setup.js";
import { parseBranches } from "./lib.js";

beforeEach(begin);
afterEach(end);

describe("keys on Changes", () => {
  const PR_KEYS = [["/"], ["left"], ["right"], ["["], ["]"], ["\\", { platform: true }], ["x"], ["enter"]];
  test.each([["no PR open", []], ["a PR open behind it", ["rail-1"]]])("with %s, none of Pull requests' reach it, and they're left for others", async (_what, first) => {
    await go({ gh: ONE_COMMIT });
    for (const id of first) await press(id);
    await pick("changes");
    let focused = 0;
    view.search.focus = view.findQ.focus = () => { focused++; };
    Object.assign(view, { finding: true, draft: { state: { release() { throw new Error("dropped"); } } }, basePick: "head" });
    const s = view.cur, now = () => structuredClone([s.state, s.cursor, s.entry, s.level, s.diffs.get(7)?.fi, s.diffs.get(7)?.commit, view.railOpen, view.finding, view.basePick, view.baseCursor, focused]);
    const was = now(), n = w.runs.length;
    for (const [k, more] of PR_KEYS) expect([k, key(k, more), now()]).toEqual([k, false, was]);
    for (const k of ["down", "down", "up"]) expect([k, key(k), now()]).toEqual([k, true, was]);
    expect([forge(n), view.changesPane.cur.name]).toEqual([[], "shop"]);
    expect([key("f", { platform: true }), now(), view.changesPane.finding]).toEqual([true, was, true]);
    view.changesPane.typing = true; // its find box has the keyboard, so it has these keys too
    for (const k of ["down", "up", "enter", "left", "/"]) expect([k, key(k), now()]).toEqual([k, false, was]);
    expect([key("escape"), view.changesPane.finding, now(), did.sent]).toEqual([true, false, was, []]);
    expect([key("escape"), now(), did.sent]).toEqual([false, was, [["tabs-plus.back"]]]);
  });

  test("⌘⇧R while Changes' find box has the keyboard, then back: ↑ and ↓ move between its files at once", async () => {
    await go({ saved: { "git.last": "changes" } });
    const fi = () => { const s = view.changesPane.cur; return s.diffs.get(s.entry).fi; };
    key("down");
    expect([key("f", { platform: true }), view.changesPane.finding]).toEqual([true, true]);
    view.changesPane.typing = true;
    ask("prs"); // ⌘⇧R
    await show();
    expect(view.tab).toBe("prs");
    await pick("changes");
    const was = fi();
    expect([was, key("down"), fi()]).toEqual([1, true, 0]); // in the list's order: lib/b.js, then a.js
    expect([key("up"), fi()]).toEqual([true, was]);
  });

  test("Esc, narrow: the file, then the terminal; in the window it closes the window", async () => {
    await go({ width: 340, saved: { "git.last": "changes" } });
    key("down");
    expect([key("enter"), Boolean(byId(draw(), "changes-back"))]).toEqual([true, true]);
    expect([key("escape"), Boolean(byId(draw(), "changes-back")), did.sent]).toEqual([true, false, []]);
    key("escape");
    expect(did.sent).toEqual([["tabs-plus.back"]]);
    await go({ window: true, saved: { "git.last": "changes" } });
    key("escape");
    expect([did.closed, did.sent]).toEqual([["o1"], []]);
  });
});

describe("the header", () => {
  const LONG = "a-very-long-repository-name-".repeat(6), tabs = (v) => Boolean(byId(header(v), "git-tabs"));
  const holding = (text, root = header()) => all(root).find((el) => calls(el, "child").some(([, c]) => c === text));
  const shortens = (el) => [val(el, "min_w"), calls(el, "truncate").length, calls(el, "flex_none").length];

  test.each([1200, 800, 760, 759, 640, 360])("at %i px: long names shorten before the tabs, and nothing else does", async (width) => {
    for (const window of [false, true].slice(0, width >= 640 ? 2 : 1)) {
      await go({ width, window, space: "far", cwd: `/r/${LONG}` });
      if (window) { view.W = width; await show(); }
      view.cur.branch = `feat/${LONG}`;
      const root = header(), [repo, branch, machine] = [LONG, `feat/${LONG}`, "on box"].map((text) => holding(text, root));
      expect([repo, branch, machine].map(shortens)).toEqual([[0, 1, 0], [0, 1, 0], [0, 1, 0]]);
      const gives = [repo, machine, branch].map((el) => val(el, "flex_shrink"));
      expect(gives.map((x, i) => i === 0 || x >= 100 * gives[i - 1])).toEqual([true, true, true]); // the branch first, the repo last
      const names = inside(root).find((el) => all(el).includes(repo));
      expect([calls(names, "flex_1").length, val(names, "min_w")]).toEqual([1, 0]);
      expect(calls(byId(header(), "git-tabs"), "flex_1")).toEqual([]);
      for (const id of window ? ["pr-refresh", "pr-close"] : ["pr-refresh", "pr-widen", "pr-expand"]) expect([id, calls(byId(header(), id), "flex_none").length]).toEqual([id, 1]);
      await pick("changes");
      expect([words(header()), shortens(holding(LONG)), shortens(holding("on box"))]).toEqual([[LONG, "on box", "Changes", "Git log", "Pull requests"], [0, 1, 0], [0, 1, 0]]);
    }
  });

  test.each([[1200, true], [760, true], [640, true], [380, true], [379, false], [340, false]])("at %i px: the tabs, or Back in a narrow PR, file or diff", async (width, wide) => {
    await go({ width });
    expect([tabs(), Boolean(byId(header(), "pr-back"))]).toEqual([true, false]);
    await press("rail-1");
    expect([tabs(), Boolean(byId(header(), "pr-back"))]).toEqual([wide, !wide]);
    await press("tree-0");
    expect([tabs(), Boolean(byId(header(), "pr-back"))]).toEqual([wide, !wide]);
    if (!wide) { await press("pr-back"); await press("pr-back"); }
    expect(tabs()).toBe(true);
    await pick("changes");
    expect([tabs(), byId(draw(), "changes-back")]).toEqual([true, undefined]);
    await pickFile("a.js");
    expect([tabs(), Boolean(byId(draw(), "changes-back")), byId(draw(), "pr-back")]).toEqual([wide, !wide, undefined]);
    if (!wide) await press("changes-back");
    await pick("prs");
    expect([tabs(), says().includes("Fix the tax")]).toEqual([true, true]);
  });

  test("a window, 640 px or more, is never narrow: the tabs stay with a PR or a file open", async () => {
    await go({ window: true });
    view.W = 700;
    await press("rail-1");
    expect([tabs(), byId(draw(), "pr-back")]).toEqual([true, undefined]);
    await pick("changes");
    await pickFile("a.js");
    expect([tabs(), Boolean(byId(draw(), "changes-back"))]).toEqual([true, false]);
  });

  test("the tabs look as Open, Closed and All do; the one showing is marked by more than colour; a press takes the keyboard and doesn't drag the window", async () => {
    await go({ window: true });
    const look = (el) => calls(el, "bg").concat(calls(el, "font_medium")).length;
    const row = byId(draw(), "git-tabs"), [changes, log, prs] = inside(row);
    expect([val(row, "h"), val(row, "p"), val(row, "gap"), val(row, "rounded"), val(row, "role")]).toEqual([28, 2, 2, 8, "tab_list"]);
    expect([look(changes), look(log), look(prs), look(byId(draw(), "st-closed")), look(byId(draw(), "st-open"))]).toEqual([0, 0, 2, 0, 2]);
    expect([changes, log, prs].map((el) => [val(el, "role"), val(el, "aria_selected"), words(el), calls(inside(el)[0], "truncate").length])).toEqual([["tab", false, ["Changes"], 1], ["tab", false, ["Git log"], 1], ["tab", true, ["Pull requests"], 1]]);
    let took = 0, stopped = 0;
    view.handle.focus = () => { took++; };
    calls(changes, "on_mouse_down")[0][2]({}, { stop_propagation: () => { stopped++; } });
    expect([took, stopped]).toEqual([1, 1]);
  });

  test("it's the showing tab's: Changes never has Pull requests' repo, branch or machine", async () => {
    await go();
    expect(words(header())).toEqual(["shop", "main", "Changes", "Git log", "Pull requests"]);
    ask("changes", { root: "/r/shop-2", machine: "box" });
    await show();
    expect(words(header())).toEqual(["shop-2", "on box", "Changes", "Git log", "Pull requests"]);
    await go({ cwd: null });
    expect(words(header())).toEqual(["Pull requests", "Changes", "Git log", "Pull requests"]);
    await pick("changes");
    expect([words(header()), says()]).toEqual([["Changes", "Changes", "Git log", "Pull requests"], ["Changes", "Changes", "Git log", "Pull requests", "Focus a terminal in a git repository to see its changes."]]);
  });
});

describe("the window, and full size", () => {
  // The window that the panel's ⤢ opens. As it starts, shared() is still how it was before its tab was picked.
  async function popped(tab) {
    if (tab) frame();
    if (tab) await pick(tab);
    await press("pr-expand");
    const v = await copy({ ...did.opened.at(-1).props, overlay: "o2" }, { drawn: false });
    did.seen = null;
    await show(v);
    return v;
  }

  test.each([["no PR", [], null], ["a PR", ["rail-1"], 7], ["Compare branches", ["rail-0"], null]])("it opens on the panel's tab, with %s open behind", async (_what, first, entry) => {
    for (const tab of ["prs", "changes"]) {
      await go();
      for (const id of first) await press(id);
      const win = await popped(tab === "changes" && tab);
      expect([tab, win.tab, view.tab, did.opened.at(-1).props.placed]).toEqual([tab, tab, tab, true]);
      if (tab === "changes") await pick("prs", win);
      expect([win.cur.entry, w.saved["git.last"]]).toEqual([entry, tab === "changes" ? "changes" : undefined]);
      expect((await copy({ panel: true })).tab).toBe(tab); // the PR that went with it isn't a link
    }
  });

  describe("the open PR goes with it only while the focused pane is where that PR was chosen", () => {
    // ⤢, then the window's Pull requests.
    async function carried() {
      w.saved["pr-review.window"] = null; // the last one has closed
      await press("pr-expand");
      const win = await copy({ ...did.opened.at(-1).props, overlay: "o2" });
      if (win.tab === "changes") await pick("prs", win);
      return win;
    }
    const at = (v) => [v.cur.name, v.cur.entry], sent = () => w.saved["pr-review.open"].focus, move = async (cwd) => { w.cwd = cwd; await show(); };
    const SHOP = "null|/r/shop", OTHER = "null|/r/other";

    test("chosen in the pane's repo: it goes, and after a move in that repo too", async () => {
      await go();
      await press("rail-1");
      expect(at(await carried())).toEqual(["shop", 7]);
      w.saved["pr-review.window"] = null;
      await move("/r/shop/lib");
      expect([at(await carried()), sent()]).toEqual([["shop", 7], `${SHOP}/lib`]);
    });

    test.each([["picked", () => press("rail-1")], ["opened by a link", async () => { link(7); await show(); }]])("%s, then the pane moves to another repo while on Changes: it doesn't go", async (_how, choose) => {
      await go();
      await choose();
      expect(at(view)).toEqual(["shop", 7]);
      await pick("changes");
      await move("/r/other");
      const win = await carried();
      expect([win.changesPane.cur.name, at(win), sent()]).toEqual(["other", ["other", null], SHOP]);
      await pick("prs");
      expect(at(view)).toEqual(["other", null]);
    });

    test("opened by a link from another repo's pane: it goes, and ends when the focus moves, as in the panel", async () => {
      await go({ cwd: "/r/other" });
      link(7);
      await show();
      const win = await carried();
      expect([at(win), sent()]).toEqual([["shop", 7], OTHER]);
      w.cwd = "/r/third";
      await show(win);
      await show();
      expect([at(win), at(view)]).toEqual([["third", null], ["third", null]]);
    });

    test("while the new repo is being found, it's still the old one's", async () => {
      await go();
      await press("rail-1");
      const slow = hold(), top = w.git["rev-parse"];
      w.git["rev-parse"] = () => slow;
      await move("/r/other");
      expect([view.cur.name, view.cur.entry]).toEqual(["shop", 7]);
      await press("pr-expand");
      w.git["rev-parse"] = top;
      const win = await copy({ ...did.opened.at(-1).props, overlay: "o2" });
      expect([at(win), sent()]).toEqual([["other", null], SHOP]);
      slow.answer(top({ cwd: w.cwd }));
      await show();
      await press("rail-1");
      expect([at(await carried()), sent()]).toEqual([["other", 7], OTHER]);
    });

    test("while a newer link's repo is being found, it's still the old one's", async () => {
      await go();
      await press("rail-1");
      const slow = hold(), top = w.git["rev-parse"];
      w.git["rev-parse"] = () => slow;
      w.cwd = "/r/other";
      link(8, { repo: "/r/third" });
      await show();
      await press("pr-expand");
      w.git["rev-parse"] = top;
      const win = await copy({ ...did.opened.at(-1).props, overlay: "o2" });
      expect([at(win), w.saved["pr-review.open"].number, sent()]).toEqual([["other", null], 7, SHOP]);
    });

    test("a link's is the focus when it was taken, even if it's shown again with no pane focused", async () => {
      await go();
      link(7);
      await show();
      for (const [cwd, tab] of [["/r/shop", "changes"], [null, "prs"], [null, "changes"]]) { w.cwd = cwd; await pick(tab); }
      await move("/r/other");
      expect([at(await carried()), sent()]).toEqual([["other", null], SHOP]);
    });

    test("a link taken with no pane focused: it goes, until one is", async () => {
      await go({ cwd: null });
      link(7);
      await show();
      const win = await carried();
      expect(at(win)).toEqual(["shop", 7]);
      await pick("changes"); // so the panel doesn't follow the pane
      w.cwd = "/r/other";
      await show(win);
      expect([at(win), at(view)]).toEqual([["other", null], ["shop", 7]]);
      expect(at(await carried())).toEqual(["other", null]);
    });
  });

  test("on Changes it shows the worktree the panel does", async () => {
    await go();
    ask("changes", { root: "/r/shop-2", machine: "box" });
    await show();
    const win = await popped();
    expect([win.tab, win.changesPane.cur.id, view.changesPane.cur.id]).toEqual(["changes", { repo: "/r/shop-2", machine: "box" }, { repo: "/r/shop-2", machine: "box" }]);
  });

  describe("Changes' worktree goes with it only if it's pinned, there's no pane, or it was found in the folder the pane is in now", () => {
    const top = (run) => ok(`/r/${run.cwd.split("/")[2]}\n`);
    const start = (more) => go({ saved: { "git.last": "changes" }, git: { "rev-parse": top }, ...more });
    const sent = () => { const { tab, root, machine } = did.opened.at(-1).props; return root === undefined ? [tab] : [tab, root, machine]; };
    const move = async (to) => { Object.assign(w, to); await show(); };
    const SHOP = ["changes", "/r/shop", null], OTHER = ["changes", "/r/other", null], FOLLOWS = ["changes"];

    test.each([["only the new folder's check is slow", false], ["a check of the old folder, from Refresh, hasn't answered", true]])("the pane has moved, and %s: both end up on the pane's repo", async (_how, refresh) => {
      await start();
      const slow = hold();
      w.git["rev-parse"] = (run) => (refresh || run.cwd === "/r/other" ? slow : top(run));
      if (refresh) await press("pr-refresh");
      await move({ cwd: "/r/other" });
      await press("pr-expand");
      expect([sent(), view.changesPane.cur.name]).toEqual([FOLLOWS, "shop"]);
      w.git["rev-parse"] = top;
      const win = await copy({ ...did.opened.at(-1).props, overlay: "o2" });
      slow.answer(ok(refresh ? "/r/shop\n" : "/r/other\n"));
      w.saved["pr-review.window"] = null;
      for (let i = 0; i < 3; i++) { await show(); await show(win); }
      expect([view, win].map((v) => [v.tab, v.changesPane.cur.name, v.changesPane.pin])).toEqual([["changes", "other", null], ["changes", "other", null]]);
    });

    test("nothing moved: it goes, while Refresh is running and with a window on top too", async () => {
      await start();
      await press("pr-expand");
      expect(sent()).toEqual(SHOP);
      w.saved["pr-review.window"] = null;
      w.git["rev-parse"] = () => hold();
      await press("pr-refresh");
      await press("pr-expand");
      expect([sent(), view.yields()]).toEqual([SHOP, true]);
      await show();
      await press("pr-expand");
      expect([sent(), view.changesPane.folder]).toEqual([SHOP, null]);
    });

    test("moved, but not drawn since: not the old one; once the check answers, the new one; and back again", async () => {
      await start();
      w.cwd = "/r/other";
      view.popOut();
      expect(sent()).toEqual(FOLLOWS);
      for (const [cwd, goes] of [["/r/other", OTHER], ["/r/shop", SHOP]]) {
        w.saved["pr-review.window"] = null;
        await move({ cwd });
        view.popOut();
        expect([cwd, sent()]).toEqual([cwd, goes]);
      }
    });

    test("the same folder on another machine is another folder, until it's been checked", async () => {
      await start();
      const slow = hold();
      w.git["rev-parse"] = () => slow;
      await move({ space: "far" });
      view.popOut();
      expect(sent()).toEqual(FOLLOWS);
      w.saved["pr-review.window"] = null;
      w.git["rev-parse"] = top;
      slow.answer(ok("/r/shop\n"));
      await show();
      view.popOut();
      expect(sent()).toEqual(["changes", "/r/shop", "box"]);
    });

    test("no pane from the start: there's nothing to send", async () => {
      await start({ cwd: null });
      view.popOut();
      expect(sent()).toEqual(FOLLOWS);
    });

    test.each([["", []], [", with Refresh running", ["after"]], [", while Refresh checked its folder", ["before"]]])(
      "the pane has closed%s: what's shown goes, and the window follows the next pane", async (_how, refresh) => {
        await start();
        const slow = hold();
        Object.assign(w.git, refresh.length && { "rev-parse": () => slow, status: () => slow });
        if (refresh.includes("before")) await press("pr-refresh");
        await move({ cwd: null });
        if (refresh.includes("after")) await press("pr-refresh");
        await press("pr-expand");
        expect([sent(), view.changesPane.cur.name]).toEqual([SHOP, "shop"]);
        w.git["rev-parse"] = top;
        const win = await copy({ ...did.opened.at(-1).props, overlay: "o2" });
        expect(win.changesPane.cur.name).toBe("shop");
        w.cwd = "/r/other";
        await show(win);
        expect([win.changesPane.cur.name, win.changesPane.pin]).toEqual(["other", null]);
      });

    // What focused() answers, and the panes there are. A layout's terminal has no pane, and a mod's pane has no terminal.
    test.each([["nothing focused in this tab", {}, [], SHOP], ["a pane's folder that only panes() has", { pane: "p", terminal: "t" }, [{ pane: "p", cwd: "/r/shop" }], SHOP],
      ["another, the same way", { pane: "p", terminal: "t" }, [{ pane: "p", cwd: "/r/other" }], FOLLOWS], ["a pane whose folder isn't known", { pane: "p", terminal: "t" }, [{ pane: "p", cwd: null }], FOLLOWS],
      ["a pane that isn't listed", { pane: "p", terminal: "t" }, [], FOLLOWS], ["a mod's pane", { pane: "m" }, [{ pane: "m", terminal: null }], FOLLOWS],
      ["a layout's terminal whose folder isn't known", { terminal: "t" }, [], FOLLOWS]])("%s: what's shown goes only if there's no pane, or that's its folder", async (_what, focus, panes, goes) => {
      await start();
      stand.herdr.focused = () => ({ space: "s1", tab: "1", pane: null, terminal: null, cwd: null, ...focus });
      w.panes = panes;
      view.popOut();
      expect([sent(), view.changesPane.cur.name]).toEqual([goes, "shop"]);
    });

    test("a failed check: what it found there before still goes, and from a new folder, nothing", async () => {
      await start();
      w.git["rev-parse"] = () => failed("fatal: for now");
      for (const [cwd, goes] of [["/r/shop", SHOP], ["/r/other", FOLLOWS]]) {
        await move({ cwd });
        await press("pr-refresh");
        view.popOut();
        expect([cwd, sent(), view.changesPane.home.error]).toEqual([cwd, goes, "fatal: for now"]);
        w.saved["pr-review.window"] = null;
      }
    });

    test("pinned: it goes, with no pane, after a move in the repo, and while a new folder is checked", async () => {
      await start();
      view.openChanges(null, { root: "/r/shop-2", machine: "box" }, cx);
      for (const to of [{}, { cwd: "/r/shop/lib" }, { cwd: null }, { cwd: "/r/other" }]) {
        if (to.cwd === "/r/other") w.git["rev-parse"] = () => hold();
        await move(to);
        view.popOut();
        expect([to, sent()]).toEqual([to, ["changes", "/r/shop-2", "box"]]);
        w.saved["pr-review.window"] = null;
      }
    });
  });

  test("one opened by a link, in a layout with no panel, shows that PR", async () => {
    await go({ window: true, saved: { "git.last": "changes", "pr-review.open": { repo: "/r/shop", machine: null, number: 8, at: NOW } } });
    expect([view.tab, view.cur.entry, w.saved["git.last"], ours()]).toEqual(["prs", 8, "changes", []]);
  });

  test("full size is the same on both tabs: the press asks tabs-plus, and switching tabs sends nothing more and keeps it", async () => {
    const widened = async (tab) => {
      await go();
      await pick(tab);
      await press("pr-widen");
      const full = [...did.sent];
      w.saved["tabs-plus.wide"] = true; // tabs-plus went full size
      await pick(tab === "prs" ? "changes" : "prs");
      expect([did.sent, val(byId(header(), "pr-widen"), "tooltip")]).toEqual([full, "Back to the panel"]);
      return full;
    };
    const on = await widened("prs");
    expect(on).toEqual([["tabs-plus.wide"]]);
    expect(await widened("changes")).toEqual(on);
  });
});

describe("Compare's branch picker", () => {
  test("draws at most 200 rows, the last saying how many more; typing narrows them; ↑ from the first goes to the last drawn, and ↵ picks it", async () => {
    await go();
    const s = view.cur;
    view.open(s, "local", cx);
    view.openBase(s, cx, "base");
    await show();
    s.branches = parseBranches(Array.from({ length: 1484 }, (_, i) => `refs/heads/b${i}\t2026-12-01T10:00:00+00:00`).join("\n"));
    const rows = () => inside(byId(draw(), "base-list")).map((row) => words(row).filter(Boolean));
    expect([rows().length, rows()[199], rows()[200], says().includes("1484 of 1484")]).toEqual([201, ["b199", "local", "2h"], ["1,284 more: type to narrow"], true]);
    view.baseQ.type("b14");
    expect([rows().length, rows().at(-1)]).toEqual([95, ["b14", "83", "local", "2h"]]); // b14, b140–b149 and b1400–b1483
    view.baseQ.type("");
    expect([key("up"), view.baseCursor]).toEqual([true, 199]);
    view.baseQ.submit();
    await show();
    expect(w.saved["pr-review.bases"]).toEqual({ "/r/shop": "b199" });
  });
});
