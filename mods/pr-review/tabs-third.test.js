// The Git panel's tabs, with two more that are only in these tests: "extra", whose entry (tabEntry) keeps what it's asked,
// and "bare", which has none. What a tab does its own way comes from its entry, and no other tab's. Through the real
// init() and render() (tabs-setup.js says how).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, calls, inside, words } from "../sidebar-setup.js";
import { ONE_COMMIT, did, go, draw, show, copy, press, pick, pickFile, ask, later, key, header, forge, ours } from "./tabs-setup.js";
import { TABS } from "./lib.js";
const { div } = await import("gpui-kit");
const { default: PrReview } = await import("./main.js");

const tabs = [...TABS], { tabEntry } = PrReview.prototype;
let asked, has; // what extra's entry was asked, and what it has: worktree, usesEsc, and what's in head()
const keep = (what) => { asked.push(what); };
const EXTRA = {
  show: (on) => keep(`show ${on}`), follow: () => keep("follow"), refresh: () => keep("refresh"),
  body: () => { keep("body"); return div().id("extra-body"); }, head: () => { keep("head"); return has; },
  key: (e) => { keep(`key ${e.key}`); return e.key === "escape" && has.usesEsc; },
  get worktree() { return has.worktree; },
};
const askedTo = (what) => asked.filter((x) => x.startsWith(what));

beforeEach(() => {
  begin();
  asked = [];
  has = {};
  TABS.push(["extra", "Extra"], ["bare", "Bare"]);
  PrReview.prototype.tabEntry = function (tab) { return tab === "extra" ? EXTRA : tabEntry.call(this, tab); };
});
afterEach(() => {
  TABS.splice(0, TABS.length, ...tabs);
  PrReview.prototype.tabEntry = tabEntry;
  end();
});

const LABELS = ["Changes", "Git log", "Pull requests", "Extra", "Bare"], TWO = { root: "/r/shop-2", machine: null };
const KEYS = [["enter"], ["enter", { platform: true }], ["up"], ["down"], ["left"], ["right"], ["a"], ["f"], ["/"], ["["], ["]"],
  ["f", { platform: true }], ["\\", { platform: true }], ["escape"], ["escape"], ["escape"], ["escape"]];
const live = () => w.watches.filter((x) => x.live).length;
const changes = () => { const c = view.changesPane; return [c.finding, c.picking, c.cur?.level, c.cur?.diffs.get("changes").fi]; };
const openFile = async () => { await pickFile("a.js"); await press("find-open"); }; // on Changes, where Esc would close find

// PR 7, with a line comment, a Conversation comment, a selected line, and a reply or an edit.
const note = { id: "c1", databaseId: 1, body: "Why?", author: { login: "ann" }, createdAt: "2026-12-01T10:00:00Z", viewerCanUpdate: true };
const THREAD = { "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: note.createdAt, author: note.author,
  comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [{ id: "t1", path: "a.js", diffSide: "RIGHT", line: 2, comments: { nodes: [note] } }] } } } } } };
async function writing(button, more) {
  await go({ gh: { ...ONE_COMMIT, ...THREAD }, ...more });
  await press("rail-1");
  view.diffH = 2000;
  await press(button);
  view.draft.state.set_value("half a draft");
  view.composer.set_value("half a comment");
  view.talkBox.set_value("half a note");
  Object.assign(view, { tag: "nit", talkTag: "major" });
  view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
  await show();
  const { draft, cur } = view;
  const kept = () => { const d = cur.diffs.get(7); return structuredClone([view.cur === cur, view.draft === draft, draft.state.value(), cur.entry, cur.level, cur.sel, cur.state, cur.cursor, cur.parked,
    d.fi, d.view, d.pane, d.commit, view.tag, view.talkTag, view.finding, view.railOpen, view.confirm, [view.composer, view.talkBox, view.findQ, view.search].map((box) => [box.value(), box.log.length])]); };
  return [kept, kept()];
}
// Everything's still drawn on Pull requests, once it's back.
async function isBack(kept, was, button) {
  await pick("prs");
  expect(kept()).toEqual(was);
  expect(["composer", "compose-post", "r-0-1", button.startsWith("reply") ? "reply-send-t1" : "edit-save-1"].filter((id) => !byId(draw(), id))).toEqual([]);
}

describe("no key on another tab reaches Pull requests, so nothing half-written is lost or posted", () => {
  const FROM = [["Pull requests", []], ["Changes", ["changes"]]];
  test.each(["reply-t1", "edit-1"].flatMap((button) => FROM.map((from) => [button, ...from])))("with %s's box open, from %s", async (button, _from, first) => {
    const [kept, was] = await writing(button);
    for (const tab of first) {
      await pick(tab);
      for (const [k, more] of KEYS) { key(k, more); expect([tab, k, kept()]).toEqual([tab, k, was]); }
      await openFile();
    }
    await pick("extra");
    const had = changes(), n = w.runs.length;
    expect(had[0]).toBe(first.length > 0);
    Object.assign(did, { sent: [] });
    asked = [];
    for (const [k, more] of KEYS) expect([k, key(k, more), kept(), changes()]).toEqual([k, false, was, had]);
    await show();
    expect([askedTo("key"), did.sent, w.runs.length]).toEqual([KEYS.map(([k]) => `key ${k}`), Array(4).fill(["tabs-plus.back"]), n]);
    await isBack(kept, was, button);
  });

  test("an Esc that a tab uses doesn't step out", async () => {
    await go();
    await pick("extra");
    has = { usesEsc: true };
    key("escape");
    expect([askedTo("key"), did.sent]).toEqual([["key escape"], []]);
  });

  test.each([["panel", false], ["window", true]])("nor on Pull requests, in a %s: only one with nothing left to step out of does", async (_what, window) => {
    await writing("reply-t1", { window });
    const escape = () => [key("escape"), Boolean(view.draft), Boolean(view.cur.sel), view.cur.entry, did.sent.length + did.closed.length];
    expect([1, 2, 3, 4].map(escape)).toEqual([[true, false, true, 7, 0], [true, false, false, 7, 0], [true, false, false, null, 0], [false, false, false, null, 1]]);
  });

  test.each([["panel", false], ["window", true]])("a tab with no entry, in a %s: it's only the header, with no keys, and Esc only steps out", async (_what, window) => {
    const [kept, was] = await writing("reply-t1", { window });
    await pick("changes");
    await openFile();
    await pick("bare");
    const had = changes(), n = w.runs.length;
    expect(had[0]).toBe(true);
    for (const [k, more] of KEYS) expect([k, key(k, more), kept(), changes()]).toEqual([k, false, was, had]);
    expect([did.sent, did.closed]).toEqual(window ? [[], Array(4).fill("o1")] : [Array(4).fill(["tabs-plus.back"]), []]);
    expect([words(draw()), inside(inside(byId(draw(), "pr-review"))[1])]).toEqual([["Bare", ...LABELS], []]);
    await press("pr-refresh");
    await later(10000);
    expect([w.runs.length, live(), kept()]).toEqual([n, 0, was]);
    if (!window) { view.popOut(); expect(did.opened.at(-1).props).toEqual({ placed: true, tab: "bare" }); w.saved["pr-review.window"] = null; }
    await isBack(kept, was, "reply-t1");
  });

  test.each(["graph", "toString", "constructor", "__proto__", "", null, undefined])("nor does a tab that isn't one (%p)", async (tab) => {
    const [kept, was] = await writing("reply-t1");
    view.tab = tab;
    const stopped = [], e = (k, modifiers = {}) => ({ key: k, keystroke: k, modifiers });
    for (const [k, more] of KEYS) view.key(e(k, more), { ...cx, stop_propagation: () => stopped.push(k) });
    expect([kept(), stopped, did.sent]).toEqual([was, [], Array(4).fill(["tabs-plus.back"])]);
  });
});

describe("a tab uses its own entry, and no other tab's", () => {
  // Changes' showing and hiding too.
  function watchShows() {
    const { showChanges } = view;
    view.showChanges = (on, cx) => { keep(`show Changes ${on}`); showChanges.call(view, on, cx); };
  }

  test("picked: the tab that's left is hidden, then this one is shown, and nothing else starts", async () => {
    await go();
    await press("rail-1");
    watchShows();
    const n = w.runs.length;
    await pick("extra");
    await later(60000);
    expect([askedTo("show"), w.runs.length, w.watches]).toEqual([["show true"], n, []]);
    asked = [];
    await pick("changes");
    expect([askedTo("show"), live(), ours(n).length > 0]).toEqual([["show false", "show Changes true"], 1, true]);
    asked = [];
    await later(10000);
    expect(asked).toEqual([]);
    const then = w.runs.length;
    await pick("extra");
    await later(60000);
    expect([askedTo("show"), w.runs.length, live()]).toEqual([["show Changes false", "show true"], then, 0]);
    asked = [];
    await pick("prs");
    for (let i = 0; i < 3; i++) await show();
    expect([asked.slice(asked.indexOf("show false")), ours(then), forge(then).map((line) => line.split(" ")[1]).sort()]).toEqual([["show false"], [], ["graphql", "list", "view"]]); // view: the open PR's checks, last asked for over 30 s ago
  });

  test("the first draw of a copy that starts on it, and each one after; nothing of the other tabs' is read", async () => {
    await go({ saved: { "git.last": "extra" } });
    expect([view.tab, asked.slice(0, 3), askedTo("show")]).toEqual(["extra", ["follow", "body", "head"], []]);
    await later(60000);
    expect([w.runs, w.watches, view.cur, view.changesPane.cur]).toEqual([[], [], null, null]);
    asked = [];
    draw();
    expect(asked).toEqual(["follow", "body", "head"]);
    asked = [];
    w.hidden = true;
    draw();
    expect(asked).toEqual(["body", "head"]);
  });

  test("its body, Refresh and whether that turns", async () => {
    await go();
    await press("rail-1");
    await pick("changes");
    await pick("extra");
    const turns = () => calls(byId(draw(), "pr-refresh"), "child").some(([, icon]) => calls(icon, "spin").length);
    expect(inside(inside(byId(draw(), "pr-review"))[1]).length).toBe(1);
    expect(["extra-body", "changes", "rail-1", "diff"].map((id) => Boolean(byId(draw(), id)))).toEqual([true, false, false, false]);
    view.cur.loading = view.cur.prsLoading = view.changesPane.cur.lanes.list.busy = true;
    expect(turns()).toBe(false);
    has = { busy: true };
    expect(turns()).toBe(true);
    const n = w.runs.length;
    asked = [];
    await press("pr-refresh");
    expect([askedTo("refresh"), w.runs.length]).toEqual([["refresh"], n]);
  });

  test("the header: its names, its own Back or the header's, else the tabs, with a PR and a file open on narrow tabs behind", async () => {
    await go({ width: 500, space: "far" });
    await press("rail-1");
    const ids = () => ["pr-back", "git-tabs"].filter((id) => byId(header(), id));
    expect(ids()).toEqual(["pr-back"]);
    view.openChanges(null, { root: "/r/shop-2", machine: "box" }, cx);
    await show();
    await pickFile("a.js");
    expect(ids()).toEqual([]);
    view.pickTab("extra", cx);
    expect([words(header()), ids()]).toEqual([["Extra", ...LABELS], ["git-tabs"]]);
    has = { name: "name", branch: "branch", machine: "there" };
    expect([words(header()), ids()]).toEqual([["name", "branch", "on there", ...LABELS], ["git-tabs"]]);
    has = { name: "name", ownBack: true };
    expect([words(header()), ids()]).toEqual([["name"], []]);
    has = { name: "name", back: { title: "title", press: () => keep("back") } };
    expect([words(header()), ids()]).toEqual([["title"], ["pr-back"]]);
    await press("pr-back");
    expect([askedTo("back"), view.cur.entry, view.cur.level]).toEqual([["back"], 7, "pr"]);
  });

  test("the worktree goes with a tab to a window, and is taken with one, only if its entry says so", async () => {
    for (const [tab, worktree] of [["prs", false], ["changes", true], ["extra", false], ["extra", true]]) {
      await go();
      has = { worktree };
      view.pinWorktree(TWO, cx);
      await pick(tab);
      view.popOut();
      expect(did.opened.at(-1).props).toEqual({ placed: true, tab, ...(worktree && TWO) });
      const pins = [await copy({ placed: true, overlay: "o2", tab, ...TWO })];
      w.saved["pr-review.window"] = null;
      pins.push(await copy({ panel: true }, { drawn: false }));
      ask(tab, TWO);
      await show(pins[1]);
      expect([tab, pins.map((v) => [v.tab, v.changesPane.pin?.root])]).toEqual([tab, Array(2).fill([tab, worktree ? "/r/shop-2" : undefined])]);
    }
  });

  test("nor is one that comes with no tab, though the saved tab has one", async () => {
    await go({ saved: { "git.last": "changes" } });
    const win = await copy({ placed: true, overlay: "o2", ...TWO });
    expect([win.tab, win.changesPane.pin]).toEqual(["changes", null]);
  });
});
