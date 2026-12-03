// PR review's full size, through its real widen(), with stand-ins for Herdr's modules (mods/stand-ins.js). As in Herdr,
// layout() doesn't change when widen() runs a command: lands() moves it by hand, when Herdr would have caught up.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand } from "../stand-ins.js";
import { all, byId, calls as callsOf, inside, val, words } from "../sidebar-setup.js";
import * as ch from "./changes-setup.js";
import * as live from "./tabs-setup.js";
import * as lg from "./log-live-setup.js";
import { colors } from "../stand-ins.js";
const { default: PrReview } = await import("./main.js");

const START = Date.now(), LATER = 5000; // LATER: long after layout() has caught up
let sidebar, panel, saved, calls, wrote, view, realWindow; // calls: what the last press ran; wrote: the keys it shared
const lands = (to) => { if ("sidebar" in to) sidebar = to.sidebar; if ("panel" in to) panel = to.panel; };
const clock = (ms) => setSystemTime(START + ms);
const press = () => { calls = []; wrote = []; view.widen(); return calls; };
const resize = (px) => ["layout.resize", { id: "panel", px }];
const HIDE = ["tabs-plus.hide"], SHOW = ["tabs-plus.show"];
const OPEN = { size: { px: 300 } }, HIDDEN = { size: { px: 300 }, hidden: true };
const FULL = 1675; // 2000 - 25 - the sidebar's 300, which the terminal keeps

beforeEach(() => {
  realWindow = globalThis.window;
  globalThis.window = { viewport_size: () => ({ width: 2000, height: 1000 }) }; // GPUI's
  clock(0);
  sidebar = OPEN; panel = 860; saved = {}; calls = [];
  stand.herdr = {
    layout: () => ({ id: "root", children: [...(sidebar ? [{ id: "sidebar", ...sidebar }] : []), { id: "panel", size: { px: panel } }] }),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; wrote.push(k); },
    run: (...a) => { calls.push(a); if (a[1]?.id === "panel") calls.wide = saved["pr-review.wide"]; }, // what tabs-plus reads as the panel resizes
  };
  view = Object.assign(Object.create(PrReview.prototype), { zoom: 1 });
});
afterEach(() => { setSystemTime(); globalThis.window = realWindow; });

describe("full size and back", () => {
  test("an open sidebar is hidden, the terminal keeps its width, and back puts both back", () => {
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    expect(calls.wide).toBe(true);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    expect([...press()]).toEqual([resize(860), SHOW]);
    expect(calls.wide).toBe(false);
  });
  test("at 120% the window's width is in layout px", () => {
    view.zoom = 1.2;
    expect([...press()]).toEqual([HIDE, resize(1667 - 25 - 300)]);
  });
  test("one already hidden stays hidden: the terminal gets the width it opens at (268 when the saved one is too narrow)", () => {
    for (const [width, term] of [[330, 330], [48, 268], [undefined, 268]]) {
      lands({ sidebar: HIDDEN, panel: 860 }); saved["sidebar.width"] = width;
      expect([...press()]).toEqual([resize(2000 - 25 - term)]);
      lands({ panel: 2000 - 25 - term }); clock(Date.now() - START + LATER);
      expect([...press()]).toEqual([resize(860)]);
      clock(Date.now() - START + LATER);
    }
  });
  test("a folded one is left to tabs-plus, on the way there and back", () => {
    for (const px of [199, 48]) {
      lands({ sidebar: { size: { px } }, panel: 860 }); saved["sidebar.width"] = 330;
      expect([...press()]).toEqual([resize(2000 - 25 - 330)]);
      lands({ sidebar: { size: { px }, hidden: true }, panel: 1645 }); clock(Date.now() - START + LATER); // tabs-plus hid it
      expect([...press()]).toEqual([resize(860)]);
      clock(Date.now() - START + LATER);
    }
  });
  test("a layout with no sidebar, or one that has lost it since, only resizes the panel", () => {
    sidebar = undefined;
    expect([...press()]).toEqual([resize(2000 - 25 - 268)]);
    lands({ panel: 1707 }); clock(LATER);
    expect([...press()]).toEqual([resize(860)]);
    lands({ sidebar: OPEN, panel: 860 }); clock(2 * LATER);
    press();
    lands({ sidebar: undefined, panel: FULL }); clock(3 * LATER);
    expect([...press()]).toEqual([resize(860)]);
  });
});

describe("at full size, the person showed the sidebar: back only resizes the panel", () => {
  beforeEach(() => {
    saved["sidebar.shown"] = START - 9000;
    press();
    lands({ sidebar: HIDDEN, panel: FULL });
  });
  test("another way, which writes no sidebar.shown", () => { clock(500); sidebar = OPEN; expect([...press()]).toEqual([resize(860)]); });
  test("and is dragging it narrow, so tabs-plus is about to hide it", () => { clock(500); sidebar = { size: { px: 199 } }; expect([...press()]).toEqual([resize(860)]); });
});

describe("the person showed the sidebar, which ends full size: the next press goes to full size", () => {
  beforeEach(() => {
    saved["sidebar.shown"] = START - 9000;
    press();
    lands({ sidebar: HIDDEN, panel: FULL });
  });
  const shows = () => { saved["sidebar.shown"] = Date.now(); saved["pr-review.wide"] = false; lands({ sidebar: OPEN, panel: 860 }); }; // ⌘B: tabs-plus' showSidebar
  test("with ⌘B", () => { clock(LATER); shows(); expect([...press()]).toEqual([HIDE, resize(FULL)]); });
  test("with ⌘B, at once", () => { clock(100); shows(); clock(500); expect([...press()]).toEqual([HIDE, resize(FULL)]); });
  test("and hid it again: now it's theirs", () => { clock(LATER); shows(); clock(LATER + 2000); sidebar = HIDDEN; expect([...press()]).toEqual([resize(2000 - 25 - 268)]); });
});

describe("a press within 500 ms of the last one that counted is ignored", () => {
  const ignored = () => { const wide = saved["pr-review.wide"]; expect([...press()]).toEqual([]); expect(wrote).toEqual([]); expect(saved["pr-review.wide"]).toBe(wide); };
  test("after going full: at 499 ms it stays full size, at 500 ms it goes back", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(499);
    ignored();
    expect(view.wideFrom).toBeTruthy();
    clock(500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("after going back: at 499 ms it stays back, at 500 ms it goes full, and the next back restores the panel and the sidebar", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    press();
    saved["sidebar.shown"] = Date.now(); lands({ sidebar: OPEN, panel: 860 }); clock(LATER + 499);
    ignored();
    expect(view.wideFrom).toBeFalsy();
    clock(LATER + 500);
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER + 1000);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("an ignored press doesn't restart the 500 ms", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(400);
    ignored();
    clock(500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("full, back, full, back, 500 ms apart: our own show isn't taken for the person's", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(500);
    press();
    saved["sidebar.shown"] = Date.now(); lands({ sidebar: OPEN, panel: 860 }); clock(1000); // tabs-plus handled our show
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(1500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("the first press counts whatever the clock says, and so does one after the clock was set back", () => {
    setSystemTime(new Date(100));
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(0);
    expect([...press()]).toEqual([resize(860), SHOW]);
    lands({ sidebar: OPEN, panel: 860 }); clock(-LATER);
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
  });
});

describe("any other press goes by layout() alone", () => {
  test("a panel dragged and a sidebar hidden since the last back are kept", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(500);
    press();
    lands({ sidebar: HIDDEN, panel: 700 }); clock(1000);
    expect([...press()]).toEqual([resize(2000 - 25 - 268)]);
    lands({ panel: 1707 }); clock(1500);
    expect([...press()]).toEqual([resize(700)]);
  });
});

// Checks and conflicts on the open PR, through the real init() and render() (tabs-setup.js says how): asked for on open,
// then at most every 30 s, only for the open PR, and only while shown. They show only for the head the diff shows.
describe("checks and conflicts on the open PR", () => {
  beforeEach(ch.begin);
  afterEach(ch.end);
  const FIELDS = "headRefOid,mergeable,statusCheckRollup", HEALTH = `pr view 7 --json ${FIELDS}`;
  const run = (status, conclusion) => ({ __typename: "CheckRun", status, conclusion });
  const health = (oid = "head", mergeable = "MERGEABLE", rollup = [run("COMPLETED", "SUCCESS")]) => ({ headRefOid: oid, mergeable, statusCheckRollup: rollup });
  const asks = (n = 0) => ch.w.runs.slice(n).filter((r) => r.args.includes(FIELDS)); // gh pr view -R github.com/a/b <n> --json …
  const numbers = (n) => asks(n).map((r) => r.args[4]);
  const tips = () => all(live.draw()).flatMap((e) => callsOf(e, "tooltip").map(([, tip]) => tip));
  const said = () => live.says();
  const shows = () => said().filter((x) => /Checks|Conflicts/.test(x));
  const iconOf = (id) => callsOf(byId(live.draw(), id), "child")[0][1].calls.slice(0, 2);
  const opened = async (gh = {}, more = {}) => { await live.go({ gh: { [HEALTH]: health(), ...gh }, ...more }); await live.press("rail-1"); };
  const SMALLEST = { window: true, saved: { "pr-review.wsize": [640, 800] } };
  const withBase = (base) => { const p = { ...live.pr(7, "Fix the tax"), baseRefName: base }; return { "pr list": [p, live.pr(8, "Add a search")], "pr view 7": p }; };
  const headAt = (oid, file) => {
    ch.w.gh["pr view 7"] = { ...live.pr(7, "Fix the tax"), headRefOid: oid };
    ch.w.gh["api graphql"] = { data: { repository: { pullRequest: { ...ch.w.gh["api graphql"].data.repository.pullRequest, headRefOid: oid } } } };
    ch.w.gh["pr diff"] = ch.patch(file, "x");
  };

  test("asked for once as the PR opens, with a 30 s limit, naming the project: the header shows a 12 px check and its words", async () => {
    await opened();
    expect(asks().map((r) => [r.args.join(" "), r.timeout])).toEqual([[`pr view -R github.com/a/b 7 --json ${FIELDS}`, 30000]]);
    expect(shows()).toEqual(["Checks passed"]);
    expect(iconOf("pr-checks")).toEqual([["svg", "mods/pr-review/check.svg"], ["size", 12]]);
  });

  test("then at most every 30 s while it shows; never while hidden or under the window, and once at once when back", async () => {
    await opened();
    let n = ch.w.runs.length;
    await live.later(25000);
    expect(numbers(n)).toEqual([]);
    await live.later(5000);
    expect(numbers(n)).toEqual(["7"]);
    n = ch.w.runs.length;
    await live.later(30000);
    expect(numbers(n)).toEqual(["7"]);
    for (const [hide, back] of [[() => { ch.w.hidden = true; }, () => { ch.w.hidden = false; }],
      [() => { ch.w.saved["pr-review.window"] = "o9"; }, () => { ch.w.saved["pr-review.window"] = null; }]]) {
      hide();
      n = ch.w.runs.length;
      await live.later(60000);
      expect(numbers(n)).toEqual([]);
      back();
      await live.show();
      expect(numbers(n)).toEqual(["7"]);
    }
  });

  test("only for the open PR: another PR is asked for as it opens and then alone, and Compare branches asks for none", async () => {
    await opened();
    let n = ch.w.runs.length;
    await live.press("rail-2");
    expect(numbers(n)).toEqual(["8"]);
    n = ch.w.runs.length;
    await live.later(30000);
    expect(numbers(n)).toEqual(["8"]);
    await live.press("rail-0");
    n = ch.w.runs.length;
    await live.later(60000);
    expect(numbers(n)).toEqual([]);
  });

  test("Refresh asks again at once; going back to a PR opened before waits out its 30 s", async () => {
    await opened();
    let n = ch.w.runs.length;
    await live.press("pr-refresh");
    expect(numbers(n)).toEqual(["7"]);
    await live.press("rail-2");
    n = ch.w.runs.length;
    await live.press("rail-1");
    expect(numbers(n)).toEqual([]);
    await live.later(30000);
    expect(numbers(n)).toEqual(["7"]);
  });

  test("one at a time: while one is asked for, neither Refresh nor the 30 s asks for another", async () => {
    const slow = ch.hold();
    await opened({ [HEALTH]: slow });
    await live.press("pr-refresh");
    await live.later(35000);
    expect(numbers(0)).toEqual(["7"]);
    slow.answer(health());
    await live.show();
    expect(shows()).toEqual(["Checks passed"]);
  });

  test("one at a time for the window: while PR 7's is asked for, opening PR 8 waits, then asks for PR 8's own", async () => {
    const slow = ch.hold();
    await opened({ [HEALTH]: slow, "pr view 8 --json headRefOid": health("head", "CONFLICTING") });
    const n = ch.w.runs.length;
    await live.press("rail-2");
    expect(numbers(n)).toEqual([]);
    slow.answer(health("head", "MERGEABLE", [run("COMPLETED", "FAILURE")]));
    await live.show();
    expect([ch.view.cur.diffs.get(7).health?.checks, shows()]).toEqual(["failed", []]);
    await live.later(5000);
    expect([numbers(n), shows()]).toEqual([["8"], ["Checks passed", "Conflicts with main"]]);
  });

  test("a failed request shows nothing, clears what showed, and breaks nothing else", async () => {
    await opened({ [HEALTH]: new Error("gh: HTTP 502") });
    expect([shows(), said().includes("Fix the tax"), said().includes("Compare branches"), ch.view.cur.diffs.get(7).files.length]).toEqual([[], true, true, 2]);
    ch.w.gh[HEALTH] = health();
    await live.later(30000);
    expect(shows()).toEqual(["Checks passed"]);
    ch.w.gh[HEALTH] = new Error("gh: HTTP 502");
    const n = ch.w.runs.length;
    await live.later(30000);
    expect([shows(), live.forge(n).some((l) => l.startsWith("pr list")), numbers(n)]).toEqual([[], true, ["7"]]);
  });

  test("a push while its checks load: the old head's result never shows on the new one, and the new one's shows once the diff has it", async () => {
    const slow = ch.hold();
    await opened({ [HEALTH]: slow });
    headAt("new", "c.js");
    await live.later(10000);
    expect(ch.view.cur.diffs.get(7).at).toBe("new");
    slow.answer(health("head"));
    await live.show();
    expect([ch.view.cur.diffs.get(7).health?.oid, shows()]).toEqual(["head", []]);
    ch.w.gh[HEALTH] = health("newer", "MERGEABLE", [run("COMPLETED", "FAILURE")]); // a later push, its diff not read yet
    await live.later(20000);
    expect([numbers(0).length, ch.view.cur.diffs.get(7).health?.oid, shows()]).toEqual([2, "newer", []]);
    headAt("newer", "d.js");
    await live.later(5000);
    expect(shows()).toEqual(["Checks failed"]);
  });

  test("only CONFLICTING shows Conflicts, with the PR's own base; UNKNOWN shows nothing", async () => {
    await opened({ ...withBase("develop"), [HEALTH]: health("head", "CONFLICTING", []) });
    expect(shows()).toEqual(["Conflicts with develop"]);
    expect(iconOf("pr-conflicts")[0]).toEqual(["svg", "mods/pr-review/git-merge.svg"]);
    for (const mergeable of ["UNKNOWN", "MERGEABLE"]) {
      ch.w.gh[HEALTH] = health("head", mergeable, []);
      await live.later(30000);
      expect([mergeable, shows()]).toEqual([mergeable, []]);
    }
  });

  test("a check state added after this was written, or no checks at all, shows nothing, never Checks passed", async () => {
    await opened({ [HEALTH]: health("head", "MERGEABLE", [run("COMPLETED", "SUCCESS"), run("COMPLETED", "SOMETHING_NEW")]) });
    expect(shows()).toEqual([]);
    ch.w.gh[HEALTH] = health("head", "MERGEABLE", []);
    await live.later(30000);
    expect([shows(), byId(live.draw(), "pr-checks")]).toEqual([[], undefined]);
  });

  test("a base name's unseen characters are written out, in the words and in the tooltip", async () => {
    const odd = { ...withBase("dev‮\nelop"), [HEALTH]: health("head", "CONFLICTING", []) };
    await opened(odd);
    expect(shows()).toEqual(["Conflicts with dev\\u202e\\nelop"]);
    await opened(odd, SMALLEST);
    expect(tips()).toContain("Conflicts with dev\\u202e\\nelop");
  });

  // The header's room is the panel less the 281 px list. The words show while the top line keeps the title 120 px
  // beside them; the smallest window (640 px) has 359 px of room, too little: the icon alone, its words in its tooltip.
  test.each([["a panel of 920", { width: 920 }, true], ["a panel of 900", { width: 900 }, true], ["the smallest window", SMALLEST, false]])("in %s, the header draws the words: %p", async (_name, size, words) => {
    await opened({ [HEALTH]: health("head", "CONFLICTING", [run("IN_PROGRESS")]) }, size);
    const both = ["Checks running", "Conflicts with main"];
    expect([both.map((x) => said().includes(x)), both.map((x) => tips().includes(x))]).toEqual([[words, words], [!words, !words]]);
    expect(iconOf("pr-checks")[0]).toEqual(["svg", "mods/pr-review/spinner.svg"]);
  });

  test("they sit on the header's first row, after the state chip", async () => {
    await opened({ [HEALTH]: health("head", "CONFLICTING", [run("COMPLETED", "FAILURE")]) });
    const row = all(live.draw()).find((e) => inside(e).some((c) => val(c, "id") === "pr-checks"));
    expect(inside(row).map((c) => val(c, "id") ?? words(c).join(" "))).toEqual(["#7", "Fix the tax", "Open", "pr-checks", "pr-conflicts"]);
    expect(iconOf("pr-checks")[0]).toEqual(["svg", "mods/pr-review/x.svg"]);
  });

  test("narrow, the PR's page shows them with their words", async () => {
    await opened({ [HEALTH]: health("head", "CONFLICTING") }, { width: 700 });
    expect(shows()).toEqual(["Checks passed", "Conflicts with main"]);
  });
});

// Agents on PRs, and Show in Git log, through the real init() and render(). The repo's worktrees and the PRs' branches here
// are read with the PR list; nothing is fetched. changes-setup.js's worktrees have /r/shop on main and TAX on feat/tax.
describe("agents on PRs, and Show in Git log", () => {
  beforeEach(ch.begin);
  afterEach(ch.end);
  const TAX = "/r/shop/.claude/worktrees/tax", REMOTE = "refs/remotes/origin/feat/tax", NOT_HERE = "This branch isn't on this computer.";
  const BEHIND = "This branch here is behind the pull request. Fetch it to see the newest commit.";
  const ours = (number, more) => ({ ...live.pr(number, `PR ${number}`), headRefName: "feat/tax", isCrossRepository: false, ...more });
  const listing = (...prs) => ({ "pr list": prs, ...Object.fromEntries(prs.map((p) => [`pr view ${p.number}`, p])) });
  const working = (...list) => ({ agents: list.map(([status, , address = "t1"], i) => ({ address, pane: `p${i}`, status })), panes: list.map(([, cwd], i) => ({ pane: `p${i}`, cwd })) });
  // A PR row's second line: its words, and its agent's mark (a spinner's or check's picture, or the blocked dot).
  const line = (n) => inside(byId(live.draw(), `pr-pair-${n}`)).map((el) => val(el, "svg") ?? (val(el, "bg") === colors.blocked ? "dot" : words(el).join(" ")));
  const tip = (n) => val(byId(live.draw(), `pr-pair-${n}`), "tooltip");
  const git = (n) => ch.w.runs.slice(n).filter(({ args }) => live.isPr(args) || live.isOurs(args));

  test("a worktree's agents show at the end of their PR's second line, before its age: the most urgent, its words in the tooltip", async () => {
    await live.go({ gh: listing(ours(7), live.pr(8, "Other")), ...working(["working", TAX], ["blocked", `${TAX}/src`]) });
    expect([line(7), line(8)]).toEqual([["#7 ·", "feat/tax", "→ main", "", "dot", "1h"], ["#8 ·", "feat/8", "→ main", "", "1h"]]);
    expect(tip(7)).toBe("feat/tax → main · by ann · Needs you");
    ch.w.agents[1].status = "done";
    expect([line(7)[4], tip(7)]).toEqual(["mods/workspace-chrome/spinner.svg", "feat/tax → main · by ann · Working"]);
    ch.w.agents[0].status = "done";
    expect(line(7)[4]).toBe("mods/workspace-chrome/check.svg");
  });

  test("none on a fork's PR, a closed one, one not known to be from a fork, for an agent on another machine, or for one in a worktree inside", async () => {
    const prs = [ours(7, { isCrossRepository: true }), ours(8, { state: "CLOSED" }), ours(9, { isCrossRepository: undefined }), ours(10), ours(11, { headRefName: "main" })];
    await live.go({ gh: listing(...prs), ...working(["blocked", TAX, "box/t1"], ["working", TAX]) });
    expect([7, 8, 9, 10, 11].map((n) => line(n).filter((x) => x === "dot" || x.endsWith(".svg")))).toEqual([[], [], [], ["mods/workspace-chrome/spinner.svg"], []]);
  });

  test("an agent in a worktree inside isn't the outer one's, when no listed PR is on the inner one's branch", async () => {
    await live.go({ gh: listing(ours(11, { headRefName: "main" })), ...working(["working", TAX]) });
    expect(line(11)).toEqual(["#11 ·", "main", "→ main", "", "1h"]);
  });

  test("Show in Git log opens that tab with only the PR's branch here in the Branch filter, and picks its head commit; nothing is fetched", async () => {
    await lg.goLog({ gh: { ...listing(ours(7, { headRefOid: lg.ID(2) })), "for-each-ref": `${lg.ID(2)} ${REMOTE}\n${lg.ID(3)} refs/heads/feat/tax\n` } });
    await lg.press("rail-1");
    const asked = ch.w.runs.find(({ args }) => args.includes("for-each-ref"));
    expect(asked.args.slice(asked.args.indexOf("for-each-ref"))).toEqual(["for-each-ref", "--format=%(objectname) %(refname)", "--end-of-options", "refs/heads/feat/tax", REMOTE]);
    await lg.press("pr-log");
    expect([ch.view.tab, ch.view.log.filter.refs, ch.view.log.picked]).toEqual(["log", [REMOTE], lg.ID(2)]);
    expect(ch.w.runs.filter(({ args }) => args.includes("fetch"))).toEqual([]);
  });

  test("after a push between the PR list and the click, it opens at the head the diff was read at, not the list's", async () => {
    const refs = `${lg.ID(3)} ${REMOTE}\n${lg.ID(2)} refs/heads/feat/tax\n`;
    await lg.goLog({ gh: { ...listing(ours(7, { headRefOid: lg.ID(2) })), "pr view 7": ours(7, { headRefOid: lg.ID(3) }), "for-each-ref": refs } });
    await lg.press("rail-1");
    expect([ch.view.cur.prs[0].headRefOid, ch.view.cur.diffs.get(7).at]).toEqual([lg.ID(2), lg.ID(3)]);
    await lg.press("pr-log");
    expect([ch.view.tab, ch.view.log.filter.refs, ch.view.log.picked]).toEqual(["log", [REMOTE], lg.ID(3)]);
  });

  test("with lines selected, which holds the diff at its head, it still opens at the PR's newest head", async () => {
    await lg.goLog({ gh: { ...listing(ours(7, { headRefOid: lg.ID(2) })), "for-each-ref": `${lg.ID(2)} ${REMOTE}\n` } });
    await lg.press("rail-1");
    ch.view.cur.sel = { fi: 0, anchor: 1, focus: 1 };
    const pull = ch.w.gh["api graphql"].data.repository.pullRequest;
    Object.assign(ch.w.gh, listing(ours(7, { headRefOid: lg.ID(3) })), { "for-each-ref": `${lg.ID(3)} ${REMOTE}\n${lg.ID(2)} refs/heads/feat/tax\n`,
      "api graphql": { data: { repository: { pullRequest: { ...pull, headRefOid: lg.ID(3) } } } } });
    await lg.later(30000);
    expect([ch.view.cur.prs[0].headRefOid, ch.view.cur.diffs.get(7).at]).toEqual([lg.ID(3), lg.ID(2)]);
    await lg.press("pr-log");
    expect([ch.view.tab, ch.view.log.filter.refs, ch.view.log.picked]).toEqual(["log", [REMOTE], lg.ID(3)]);
  });

  // The branch here isn't at the PR's head: one Git read asks which of its refs hold the head commit.
  const behind = (answer, more) => lg.goLog({ gh: { ...listing(ours(7, { headRefOid: lg.ID(3), ...more })), "for-each-ref": `${lg.ID(2)} ${REMOTE}\n${lg.ID(1)} refs/heads/feat/tax\n`, "for-each-ref --contains": answer } });
  test("with the branch here past the PR's head, it opens the log at the head, filtered by origin's copy if that holds it", async () => {
    await behind(`${REMOTE}\nrefs/heads/feat/tax\n`);
    await lg.press("rail-1");
    const n = ch.w.runs.length;
    await lg.press("pr-log");
    const asked = ch.w.runs.slice(n).filter(({ args }) => live.isPr(args) && args.includes("for-each-ref")).map(({ args }) => args.slice(args.indexOf("for-each-ref")));
    expect(asked).toEqual([["for-each-ref", `--contains=${lg.ID(3)}`, "--format=%(refname)", "--end-of-options", "refs/heads/feat/tax", REMOTE]]);
    expect([ch.view.tab, ch.view.log.filter.refs, ch.view.log.picked]).toEqual(["log", [REMOTE], lg.ID(3)]);
    Object.assign(ch.w.gh, { "for-each-ref --contains": "refs/heads/feat/tax\n" });
    await lg.pick("prs");
    await lg.press("pr-log");
    expect([ch.view.tab, ch.view.log.filter.refs, ch.view.log.picked]).toEqual(["log", ["refs/heads/feat/tax"], lg.ID(3)]);
  });

  test.each([["isn't in this repo", new Error("error: malformed object name"), {}], ["is held by neither", "", {}], ["isn't a commit ID", "", { headRefOid: "--all" }]])(
    "when the PR's head commit %s, it says the branch here is behind, and runs no further Git or fetch", async (_what, answer, more) => {
      await behind(answer, more);
      await lg.press("rail-1");
      const n = ch.w.runs.length;
      await lg.press("pr-log");
      expect([ch.view.tab, live.says().includes(BEHIND), live.says().includes(NOT_HERE)]).toEqual(["prs", true, false]);
      expect(git(n).map(({ args }) => args.find((a) => a.startsWith("--contains")))).toEqual(more.headRefOid ? [] : [`--contains=${lg.ID(3)}`]);
      expect(ch.w.runs.filter(({ args }) => args.includes("fetch"))).toEqual([]);
    });

  test("an answer that lands after the person has left the PR doesn't take them to the log", async () => {
    const slow = ch.hold();
    await behind(slow);
    await lg.press("rail-1");
    await lg.press("pr-log");
    await lg.pick("changes");
    slow.answer(`${REMOTE}\n`);
    await lg.calm();
    expect(ch.view.tab).toBe("changes");
  });

  test.each([["a fork's PR", ours(7, { isCrossRepository: true }), ""], ["a PR whose branch isn't here", ours(7), "deadbeef refs/heads/feat/taxes\n"]])(
    "Show in Git log on %s says it isn't on this computer, and runs no Git", async (_what, pr, refs) => {
      await live.go({ gh: { ...listing(pr), "for-each-ref": refs } });
      await live.press("rail-1");
      const n = ch.w.runs.length;
      await live.press("pr-log");
      expect([ch.view.tab, live.says().includes(NOT_HERE), git(n)]).toEqual(["prs", true, []]);
    });

  test("for a PR not from a fork, it shows once the branches here are read, which the list's Refresh reads again", async () => {
    const slow = ch.hold();
    await live.go({ gh: { ...listing(ours(7)), "for-each-ref": slow } });
    await live.press("rail-1");
    expect(byId(live.draw(), "pr-log")).toBeUndefined();
    slow.answer("");
    await live.show();
    expect(byId(live.draw(), "pr-log")).toBeDefined();
    const n = ch.w.runs.length;
    await live.press("pr-refresh");
    expect(git(n).filter(({ args }) => args.includes("for-each-ref") || args.includes("worktree")).length).toBe(2);
  });

  test("a half-written comment is still there on coming back from the log", async () => {
    const [kept, was] = await lg.writing("reply-t1");
    Object.assign(ch.w.gh, listing(ours(7)), { "for-each-ref": `head ${REMOTE}\n` });
    await lg.later(30000);
    await lg.press("pr-log");
    expect([ch.view.tab, ch.view.log.filter.refs]).toEqual(["log", [REMOTE]]);
    await lg.isBack(kept, was, "reply-t1");
  });

  // The header's room is the panel less the 281 px list. Compare branches and Show in Git log draw their words while
  // each fits beside the author, at a panel of 920 or 921 alike; in the smallest window (640 px) with a long login,
  // their icons, the words in the tooltips. They and the counts wrap under each other, whole: the branches shrink
  // first, and the header grows.
  test.each([["a panel of 920", { width: 920 }, true], ["a panel of 921", { width: 921 }, true],
    ["the smallest window, with a long login", { window: true, saved: { "pr-review.wsize": [640, 800] } }, false]])("in %s, the header draws Show in Git log's words: %p", async (_name, size, words) => {
    const author = { login: words ? "ann" : "samantha-reyes-okonkwo" };
    await live.go({ gh: { ...listing(ours(7, { isCrossRepository: true, author })), "pr view 7 --json headRefOid": { headRefOid: "head", mergeable: "CONFLICTING", statusCheckRollup: [{ __typename: "CheckRun", status: "IN_PROGRESS" }] } }, ...size });
    await live.press("rail-1");
    const drawn = live.draw(), tips = all(drawn).flatMap((e) => callsOf(e, "tooltip").map(([, t]) => t));
    expect([live.says().includes("Show in Git log"), tips.includes("Show feat/tax in the Git log, at the PR's head commit")]).toEqual([words, true]);
    expect(["pr-checks", "pr-conflicts", "files-viewed"].filter((id) => !byId(drawn, id))).toEqual([]);
    const group = all(drawn).find((e) => inside(e).some((c) => val(c, "id") === "pr-log"));
    expect([callsOf(group, "flex_wrap").length, inside(group).map((c) => val(c, "id")), ["pr-compare", "pr-log"].map((id) => callsOf(byId(drawn, id), "flex_none").length)])
      .toEqual([1, ["pr-compare", "pr-log", undefined, "files-toggle", "files-viewed", "talk-toggle"], [1, 1]]);
    const header = all(drawn).find((e) => inside(e).some((c) => val(c, "id") === "rail-toggle"));
    expect([callsOf(header, "h").length, val(header, "min_h")]).toEqual([0, 56]);
  });

  test("the header measures a login as drawn: with U+202E written out, it is longer", async () => {
    const login = `${"a".repeat(10)}${"\u202e".repeat(10)}`; // 20 characters raw, 70 written out
    await live.go({ gh: { ...listing(ours(7, { author: { login } })), "for-each-ref": "" }, width: 920 });
    await live.press("rail-1");
    live.key("\\", { platform: true }); // the list shown beside it (hidden at 920 until pressed): the header's room is 639
    expect(live.says().includes("Show in Git log")).toBe(false);
  });

  test("a branch name's unseen characters are written out in the tooltip", async () => {
    await live.go({ gh: { ...listing(ours(7, { headRefName: "feat‮\nx" })), "for-each-ref": "" } });
    await live.press("rail-1");
    expect(val(byId(live.draw(), "pr-log"), "tooltip")).toBe("Show feat\\u202e\\nx in the Git log, at the PR's head commit");
  });

  test("every branch name drawn in the PR row and the header has its unseen characters written out", async () => {
    await live.go({ gh: { ...listing(ours(7, { headRefName: "feat\u202ex", baseRefName: "ma\u2066in" })), "for-each-ref": "" } });
    const drawn = () => { const d = live.draw(); return [...live.says(), ...all(d).flatMap((e) => callsOf(e, "tooltip").map(([, t]) => t))]; };
    const row = drawn();
    await live.press("rail-1");
    const page = drawn(), raw = [...row, ...page].filter((x) => /[\u202e\u2066]/.test(x));
    expect([raw, row.filter((x) => x.includes("feat\\u202ex")).length > 1, page.includes("feat\\u202ex → ma\\u2066in")]).toEqual([[], true, true]);
    expect(page).toContain("Open feat\\u202ex against ma\\u2066in in Compare branches, to swap them or pick another base");
  });

  test("every PR title and login drawn, and each commit's and comment's, has its unseen characters written out", async () => {
    const odd = "a\u202eb\u001bc\u2028d", out = "a\\u202eb\\u001bc\\u2028d", who = { login: `bo${odd}` }, at = "2026-12-01T10:00:00Z";
    const note = (id) => ({ id: `c${id}`, databaseId: id, body: "Why?", author: who, createdAt: at });
    const gh = { ...listing(ours(7, { title: `fix ${odd}`, author: who })), "for-each-ref": "", "api -H": ch.patch("a.js", "x"),
      "pr view 7 --json commits": { commits: [{ oid: "1234567", messageHeadline: `one ${odd}`, authors: [who], committedDate: at }] },
      "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: at, author: who, comments: { nodes: [note(1)] }, reviews: { nodes: [] },
        reviewThreads: { nodes: [{ id: "t1", path: "a.js", diffSide: "RIGHT", line: 2, isResolved: true, comments: { nodes: [note(2)] } },
          { id: "t2", path: "a.js", diffSide: "RIGHT", line: 3, comments: { nodes: [note(3)] } }] } } } } } };
    const drawn = () => { const d = live.draw(); return [...live.says(), ...all(d).flatMap((e) => callsOf(e, "tooltip").map(([, t]) => t))]; };
    await live.go({ gh });
    const row = drawn();
    await live.press("rail-1");
    const page = drawn();
    await live.press("talk-toggle");
    const talk = drawn();
    await live.press("commits-toggle");
    const commits = drawn();
    await live.press("commit-1234567");
    const commit = drawn();
    await live.go({ gh, width: 700 });
    await live.press("rail-1");
    const narrow = drawn(), every = [row, page, talk, commits, commit, narrow];
    expect(every.flat().filter((x) => /[\u202e\u001b\u2028]/.test(x))).toEqual([]);
    expect([row.includes(`fix ${out}`), row.some((x) => x.endsWith(` · by bo${out}`)), page.includes(`fix ${out}`), page.some((x) => x.startsWith(`bo${out} · `)),
      page.filter((x) => x === `bo${out}`).length === 2, talk.includes(`bo${out}`), commits.includes(`one ${out}`), commits.some((x) => x.startsWith(`bo${out} · `)), commit.includes(`one ${out}`),
      narrow.filter((x) => x === `fix ${out}`).length, narrow.some((x) => x.startsWith(`bo${out} · `))]).toEqual([true, true, true, true, true, true, true, true, true, 2, true]);
  });

  test("a read of the branches here that started earlier never replaces one that started later", async () => {
    const first = ch.hold(), second = ch.hold();
    await live.go({ gh: { ...listing(ours(7)), "for-each-ref": first } });
    ch.w.gh["for-each-ref"] = second;
    await live.press("pr-refresh");
    second.answer(`${lg.ID(2)} ${REMOTE}\n`);
    await live.show();
    first.answer("");
    await live.show();
    expect(ch.view.cur.here.refs).toEqual([{ oid: lg.ID(2), ref: REMOTE }]);
  });
});
