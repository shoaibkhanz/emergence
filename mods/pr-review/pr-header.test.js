// The open PR's header at each width, through the real init() and render() (tabs-setup.js says how), with checks,
// conflicts, the Viewed tally, comments, commits, a long title and a long login: it keeps every word, on more lines.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { all, byId, calls, inside, val, words } from "../sidebar-setup.js";
import { stand } from "../stand-ins.js";
import * as ch from "./changes-setup.js";
import * as live from "./tabs-setup.js";
import { view } from "./changes-setup.js";

beforeEach(ch.begin);
afterEach(ch.end);

const TITLE = "Round tax once, on the basket, not on each line, so the totals match the receipt";
const PR = { ...live.pr(7, TITLE), author: { login: "samantha-reyes-okonkwo" } };
const commit = (n) => ({ oid: String(n).repeat(7), messageHeadline: `Step ${n}`, authors: [], committedDate: "2026-12-01T10:00:00Z" });
const GH = { "pr list": [PR], "pr view 7": PR, "pr view 7 --json commits": { commits: [1, 2, 3].map(commit) },
  "pr view 7 --json headRefOid": { headRefOid: "head", mergeable: "CONFLICTING", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] } };
const HEALTH = ["Checks failed", "Conflicts with main"];
const SAID = [TITLE, "Open", ...HEALTH, "samantha-reyes-okonkwo, 1h ago", "feat/7 into main", "0 of 2 files viewed", "Conversation", "3 commits", "Compare branches", "Show in Git log"];

describe("the PR header", () => {
  test.each([["a panel", 1400], ["a panel", 921], ["a panel", 700], ["a panel", 400], ["a window", 640]])("at %s of %i, every word is there, and only what can wrap or be cut is wider than the room", async (kind, width) => {
    const saved = { "files.list": false, "pr-review.wsize": [width, 800] };
    await live.go(kind === "a panel" ? { gh: GH, width, saved } : { gh: GH, window: true, saved });
    await live.press("rail-1");
    const head = byId(live.draw(), "pr-head"), room = view.room() - 32, [title, ...lines] = inside(head);
    expect(SAID.filter((w) => !words(head).includes(w))).toEqual([]);
    expect(calls(byId(title, "pr-title"), "truncate").length).toBe(0);
    expect(lines.map((line) => calls(line, "flex_wrap").length)).toEqual([1, 1]);
    const long = lines.flatMap(inside).filter((el) => words(el).join("").length * 7 > room && calls(el, "flex_none").length);
    expect(long.map((el) => words(el))).toEqual([]);
  });

  test("a narrow panel's PR page has every word, but the tally: its list has that", async () => {
    await live.go({ gh: GH, width: 340 });
    await live.press("rail-1");
    expect([...SAID, "2 files, 0 viewed"].filter((w) => !live.says().includes(w))).toEqual(["0 of 2 files viewed"]);
  });
});

describe("who's working on it here", () => {
  const TREES = "worktree /r/shop\nHEAD aa\nbranch refs/heads/main\n\nworktree /r/shop-7\nHEAD bb\nbranch refs/heads/feat/7\n\n";
  const HERE = { ...PR, isCrossRepository: false };
  const agent = (address, status, name) => ({ address, status, program: { name }, cwd: "/r/shop-7" });
  const went = [];
  const drawnWith = async (agents, pr = HERE) => {
    went.splice(0);
    await live.go({ gh: { ...GH, "pr list": [pr], "pr view 7": pr } });
    await live.press("rail-1");
    view.cur.trees = [{ path: "/r/shop", branch: "main" }, { path: "/r/shop-7", branch: "feat/7" }];
    Object.assign(stand.herdr, { agents: () => agents, panes: () => agents.map((a) => ({ address: a.address, cwd: "/r/shop-7" })), run: (id, args) => went.push([id, args]) });
    const el = byId(live.draw(), "pr-agent");
    return el && { says: words(el), press: () => val(el, "on_click")({}, ch.cx) };
  };

  test("the most urgent agent in the worktree on the PR's branch, and a click goes to it", async () => {
    const got = await drawnWith([agent("t1", "working", "Codex"), agent("t2", "blocked", "Claude Code")]);
    expect(got.says).toEqual(["Claude Code is waiting for you here"]);
    got.press();
    expect(went).toEqual([["agent.focus", { terminal: "t2" }], ["pane.focus", { terminal: "t2" }]]);
    expect((await drawnWith([agent("t1", "working", "Codex"), agent("t3", "working", "pi")])).says).toEqual(["2 agents are working here"]);
  });

  test("nothing for an idle agent, a merged PR, or a fork's branch with the same name", async () => {
    expect(await drawnWith([agent("t1", "idle", "Codex")])).toBeUndefined();
    expect(await drawnWith([agent("t1", "working", "Codex")], { ...HERE, state: "MERGED" })).toBeUndefined();
    expect(await drawnWith([agent("t1", "working", "Codex")], { ...HERE, isCrossRepository: true })).toBeUndefined();
  });
});

describe("the next open comment", () => {
  const at = "2026-12-01T10:00:00Z", node = (n) => ({ id: `c${n}`, databaseId: n, body: "Why?", author: { login: "ann" }, createdAt: at });
  const thread = (id, path, line, more) => ({ id, path, diffSide: "RIGHT", line, isResolved: false, comments: { nodes: [node(id.length)] }, ...more });
  const threads = [thread("t-b", "b.js", 2), thread("t-a", "a.js", 1), thread("t-done", "a.js", 2, { isResolved: true }), thread("t-other", "gone.js", 1)];
  const answers = { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: at, author: { login: "ann" }, comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: threads } } } } };
  const lit = (id) => inside(byId(live.draw(), id)).some((el) => val(el, "border_color") === "accent");

  test("goes to each open one in the files' order, round again, each on screen and outlined; from a commit too", async () => {
    await live.go({ gh: { ...live.ONE_COMMIT, "pr diff": ch.patch("a.js", "x", "y") + ch.patch("b.js", "x", "y"), "api graphql": answers } });
    await live.press("rail-1");
    view.diffH = 2000;
    stand.herdr.theme = () => new Proxy({}, { get: (_, name) => name }); // a colour is its name
    const d = view.cur.diffs.get(7);
    expect(live.says()).toContain("Next of 2 open comments");
    await live.press("next-open");
    expect([d.fi, lit("th-t-a"), lit("th-t-done")]).toEqual([0, true, false]);
    await live.press("next-open");
    expect([d.files[d.fi].path, lit("th-t-b")]).toEqual(["b.js", true]);
    await live.press("commits-toggle");
    await live.press("commit-1234567");
    await live.press("next-open");
    expect([d.commit ?? null, d.pane, d.files[d.fi].path, Boolean(byId(live.draw(), "th-t-a"))]).toEqual([null, null, "a.js", true]);
  });

  test("one says so, and none has no button", async () => {
    const only = (nodes) => ({ data: { repository: { pullRequest: { ...answers.data.repository.pullRequest, reviewThreads: { nodes } } } } });
    await live.go({ gh: { ...GH, "pr diff": ch.patch("a.js", "x"), "api graphql": only(threads.slice(1, 2)) } });
    await live.press("rail-1");
    expect(live.says()).toContain("Go to the open comment");
    await live.go({ gh: { ...GH, "pr diff": ch.patch("a.js", "x"), "api graphql": only(threads.slice(2)) } });
    await live.press("rail-1");
    expect(byId(live.draw(), "next-open")).toBeUndefined();
  });
});
