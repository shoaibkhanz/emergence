// Every comment on a PR in one list, and numbers that agree with GitHub's, through the real init() and render()
// (tabs-setup.js says how). The kinds and GitHub's total, 6, are a real PR's (recorded 2026-12-30), here with a resolved thread too.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { byId, inside, val, words } from "../sidebar-setup.js";
import { stand } from "../stand-ins.js";
import * as ch from "./changes-setup.js";
import * as live from "./tabs-setup.js";
import { view } from "./changes-setup.js";
import { anchorThreads, commentCount, everything, findTalk, parseDiff, threadLines, toCarry } from "./lib.js";
import { mapThreads } from "./gitlab-map.js";

const at = (n) => `2026-12-01T10:0${n}:00Z`;
const note = (n, body, more) => ({ id: `c${n}`, databaseId: n, body, author: { login: "ann" }, createdAt: at(n), viewerCanUpdate: true, viewerCanDelete: true, ...more });
const thread = (id, more, ...nodes) => ({ id, path: "a.js", diffSide: "RIGHT", line: 2, isResolved: false, isOutdated: false, subjectType: "LINE", comments: { nodes }, ...more });
const THREADS = [
  thread("line", {}, note(2, "On a line", { diffHunk: "@@ -1 +1,2 @@\n one\n+two" }), note(3, "A reply")),
  thread("file", { path: "b.js", line: 1, subjectType: "FILE" }, note(4, "About the whole file")),
  thread("mine", { line: 1 }, note(7, "Not sent", { state: "PENDING" })),
];
const TALK = [note(1, "Right at the top"), note(5, "An old bot report", { isMinimized: true, minimizedReason: "outdated" })];
const REVIEWS = [{ id: "r1", state: "COMMENTED", body: "A review with a note", author: { login: "bob" }, submittedAt: at(6) }, { id: "r2", state: "APPROVED", body: "", author: { login: "cy" }, submittedAt: at(8) }];
const answer = (threads = THREADS, talk = TALK, reviews = REVIEWS, more = {}) => ({ data: { repository: { pullRequest: { headRefOid: "head", body: "What it does", createdAt: at(0), author: { login: "ann" },
  comments: { nodes: talk }, reviews: { nodes: reviews }, reviewThreads: { nodes: threads }, ...more } } } });
const GH = { "pr diff": ch.patch("a.js", "x", "y") + ch.patch("b.js", "x", "y") };
const open = async (graphql = answer(), gh = GH) => { await live.go({ gh: { ...gh, "api graphql": graphql } }); await live.press("rail-1"); view.diffH = 2000; };
const list = () => { stand.texts.length = 0; live.draw(); return [...live.says(), ...stand.texts]; }, head = () => words(byId(live.draw(), "pr-head"));

beforeEach(ch.begin);
afterEach(ch.end);

describe("every comment on a pull request", () => {
  test("the button has GitHub's total; the files' numbers and the ones on the PR itself add up to it", async () => {
    await open();
    expect(head()).toContain("6 comments");
    const inFile = (i) => words(byId(live.draw(), `tree-${i}`)).filter((w) => /^\d+$/.test(w));
    expect([inFile(0), inFile(1)]).toEqual([["2"], ["1"]]); // and 2 on the PR, and a review's note
    expect(head()).toContain("Next of 3 unresolved");
  });

  test("the list has each one, oldest first, wherever it was written; a comment on a file with its file, line and code", async () => {
    await open();
    await live.press("talk-toggle");
    const says = list(), wrote = stand.texts.slice(0, 7);
    expect(wrote).toEqual(["What it does", "Right at the top", "On a line", "A reply", "About the whole file", "A review with a note", "Not sent"]);
    expect(["a.js", "Line 2", "b.js", "The whole file", "Not submitted", "Approved", "No note."].filter((w) => !says.includes(w))).toEqual([]);
    expect(words(byId(live.draw(), "hunk-line-1"))).toEqual(["+", "two"]);
  });

  test("a hidden one is folded to a line, and a press opens it", async () => {
    await open();
    await live.press("talk-toggle");
    const folded = ["Hidden, outdated", "ann", "An old bot report"], line = () => words(byId(live.draw(), "thr-c5"));
    expect([line(), Boolean(byId(live.draw(), "edit-5"))]).toEqual([folded, false]);
    await live.press("thr-c5");
    expect([line(), list().includes("An old bot report"), Boolean(byId(live.draw(), "edit-5"))]).toEqual([[], true, true]);
    await live.press("thr-c5");
    expect(line()).toEqual(folded);
  });

  test("a file's name goes to the comment in the diff, a resolved one opened; one on a file that's gone says its name only", async () => {
    await open(answer([...THREADS, thread("old", { path: "b.js", isResolved: true }, note(8, "Done")), thread("gone", { path: "gone.js" }, note(9, "Where?"))]));
    await live.press("talk-toggle");
    expect([list().includes("gone.js"), byId(live.draw(), "goto-gone")]).toEqual([true, undefined]);
    await live.press("goto-old");
    const d = view.cur.diffs.get(7);
    expect([d.pane, d.files[d.fi].path, view.atThread, Boolean(byId(live.draw(), "res-old")), list().includes("Done")]).toEqual([null, "b.js", "old", true, true]);
  });

  test("a reply and a resolve from the list go to that thread, also while the diff is a commit behind", async () => {
    await open(answer(THREADS, TALK, REVIEWS, { headRefOid: "newer" }), { ...GH, "api -X": {} });
    const d = view.cur.diffs.get(7);
    expect([d.threads ?? null, head().includes("6 comments")]).toEqual([null, true]); // not on the diff yet, but counted and listed
    await live.press("talk-toggle");
    await live.press("reply-line");
    view.draft.state.set_value("Thanks");
    const before = ch.w.runs.length;
    await live.press("reply-send-line");
    expect(ch.w.runs.slice(before).map((r) => r.args.join(" ")).filter((c) => c.includes("/pulls/7/comments/2/replies"))).toHaveLength(1);
  });

  // What GitHub answered on 2026-12-30 for a reply to a PR where you've started a review and not submitted it.
  test("a reply GitHub turns down for a review you haven't submitted says so, and keeps your text", async () => {
    await open();
    await live.press("talk-toggle");
    await live.press("reply-line");
    view.draft.state.set_value("Thanks");
    const { exec } = ch.w, said = JSON.stringify({ message: "Validation Failed", errors: [{ field: "user_id", message: "user_id can only have one pending review per pull request" }] });
    ch.w.exec = (args, ...more) => (args.join(" ").includes("/replies") ? { code: 1, stdout: said, stderr: "gh: Validation Failed (HTTP 422)" } : exec(args, ...more));
    await live.press("reply-send-line");
    expect(view.actError.msg).toBe("GitHub turned it down: you've started a review here and haven't submitted it. Submit or discard it on GitHub, then send this again.");
    expect(view.draft.state.value()).toBe("Thanks");
  });

  test("⌘F finds in both kinds, and opens what's folded", async () => {
    await open(answer([thread("old", { isResolved: true }, note(2, "Zebra here"))], [note(5, "A zebra report", { isMinimized: true, minimizedReason: "spam" })], []));
    await live.press("talk-toggle");
    view.openFind(view.cur);
    view.findQ.set_value("zebra");
    view.jump(0);
    expect(live.says()).toContain("1 of 2");
    expect([view.findHit.th, list().includes("Zebra here"), Boolean(byId(live.draw(), "res-old"))]).toEqual(["old", true, true]);
    view.jump(1);
    expect([view.findHit.id, Boolean(byId(live.draw(), "edit-5"))]).toEqual(["c5", true]);
  });

  test("none yet, and one", async () => {
    await open(answer([], [], []));
    expect(head()).toContain("Comments");
    await open(answer([], [note(1, "Hi")], []));
    expect(head()).toContain("1 comment");
  });

  test("a review hidden on GitHub is asked about and folded too", async () => {
    await open(answer([], [], [{ id: "r3", state: "COMMENTED", body: "A long bot report", author: { login: "bot" }, submittedAt: at(6), isMinimized: true, minimizedReason: "resolved" }]));
    await live.press("talk-toggle");
    expect([list().includes("Hidden, resolved"), stand.texts.includes("A long bot report")]).toEqual([true, false]);
    expect(ch.w.runs.flatMap((r) => r.args).find((a) => a.startsWith("query=") && a.includes("reviews("))).toMatch(/reviews\([^)]*\)\{[^\n]*isMinimized/);
  });

  test("an edit begun on a hidden comment that find showed stays on screen when find closes", async () => {
    await open(answer([thread("t", {}, note(2, "Plain"), note(3, "Zebra", { isMinimized: true, minimizedReason: "spam" }))], [], []));
    await live.press("talk-toggle");
    view.openFind(view.cur);
    view.findQ.set_value("zebra");
    view.jump(0);
    await live.press("edit-3");
    await live.press("find-close");
    expect(Boolean(byId(live.draw(), "edit-save-3"))).toBe(true);
  });

  test("a comment on the PR and one on a line with the same number: Delete asks about the one pressed", async () => {
    await open(answer([thread("t", {}, note(5, "On a line"))], [note(5, "On the PR")], []));
    await live.press("talk-toggle");
    await live.press("del-5");
    expect(live.says().filter((x) => x === "Delete this comment?")).toHaveLength(1);
  });

  test("a thread with no comments is left out, so the order holds", () => {
    const talk = [1, 5, 9].map((n) => ({ id: `k${n}`, at: at(n) })), th = (id, ...ns) => ({ id, comments: ns.map((n) => ({ createdAt: at(n) })) });
    expect(everything(talk, [th("empty"), th("t2", 2), th("t7", 7)]).map((x) => x.id)).toEqual(["k1", "t2", "k5", "t7", "k9"]);
  });

  // answers(n): what GitHub says to the nth read of the comments from now on; how many there were.
  const reads = (answers) => {
    const { exec } = ch.w; let n = 0;
    ch.w.exec = async (args, ...more) => (args.includes("graphql") && args.some((a) => a.includes("reviewThreads(")) ? { code: 0, stderr: "", stdout: JSON.stringify(await answers(n++)) } : exec(args, ...more));
    return () => n;
  };

  test("a read of several pages waits as many polls, and one whose place doesn't move ends", async () => {
    const page = (end, hasNextPage) => ({ nodes: [note(1, "Hi")], pageInfo: { endCursor: end, hasNextPage } });
    await open(answer([]));
    const pages = reads((n) => answer([], [], [], { comments: page(`C${n}`, n % 6 !== 5) }));
    await live.later(60000);
    expect(pages()).toBe(12); // one a poll, as with one page
    const same = reads(() => answer([], [], [], { comments: page("C", true) }));
    await live.later(30000);
    expect(same()).toBeLessThan(7);
  });

  test("a poll never overtakes the read after Resolve", async () => {
    let resolved = false;
    await open(answer([thread("t", {}, note(2, "Hi"))], [], []));
    const waits = [], n = reads(async () => { const now = answer([thread("t", { isResolved: resolved }, note(2, "Hi"))], [], []); await new Promise((r) => waits.push(r)); return now; });
    resolved = true;
    await live.press("res-t");
    await live.later(5000);
    expect(n()).toBe(1);
    waits[0]();
    await live.show();
    expect([view.busy, view.cur.diffs.get(7).talk.find((x) => x.th).th.isResolved]).toEqual([null, true]);
  });

  test("a long list draws 50 at a time from the newest, turns both ways, and find goes to the page that has it", async () => {
    const many = Array.from({ length: 129 }, (_, i) => note(100 + i, i === 7 ? "A zebra" : `Said ${i}`, { createdAt: new Date(Date.parse(at(1)) + i * 1000).toISOString() }));
    await open(answer([], many, [])); // with the description, 130
    await live.press("talk-toggle");
    const page = () => { stand.texts.length = 0; live.draw(); return [stand.texts.length, stand.texts[0], stand.texts.at(-1)]; }, turns = () => ["talk-earlier", "talk-later"].map((id) => Boolean(byId(live.draw(), id)));
    expect([page(), turns()]).toEqual([[50, "Said 79", "Said 128"], [true, false]]);
    await live.press("talk-earlier");
    expect([page(), turns()]).toEqual([[50, "Said 29", "Said 78"], [true, true]]);
    await live.press("talk-earlier");
    expect([page(), turns()]).toEqual([[50, "What it does", "Said 48"], [false, true]]);
    await live.press("talk-later");
    expect(page()).toEqual([50, "Said 49", "Said 98"]);
    await live.press("talk-later");
    expect([page(), turns()]).toEqual([[50, "Said 79", "Said 128"], [true, false]]);
    view.openFind(view.cur);
    view.findQ.set_value("zebra");
    view.jump(0);
    expect([page()[1], stand.texts.includes("A zebra")]).toEqual(["What it does", true]);
    expect(live.says()).toContain("129 comments");
  });
});

test("more than 100 of anything is read to the end, each once", async () => {
  const { threads } = await import("./github.js"), was = stand.herdr, asked = [];
  const page = (nodes, end, more) => ({ nodes, pageInfo: { endCursor: end, hasNextPage: more } });
  const first = answer([], [], [], { comments: page([note(1, "a")], "C1", false), reviews: page([], null, false), reviewThreads: page([thread("t1", {}, note(2, "b"))], "T1", true) });
  const second = answer([], [], [], { comments: page([], null, false), reviews: page([], null, false), reviewThreads: page([thread("t1", {}, note(2, "b")), thread("t2", {}, note(3, "c"))], "T2", false) });
  stand.herdr = { ...was, exec: async (_cmd, args) => { asked.push(args.filter((a) => /^(talk|reviews|threads)=/.test(a))); return { code: 0, stderr: "", stdout: JSON.stringify(asked.length === 1 ? first : second) }; } };
  try {
    const r = await threads({ repo: "/r", machine: null }, { nwo: "acme/shop", url: "https://github.com/acme/shop" }, 7);
    expect([r.threads.map((x) => x.id), r.talk.map((x) => x.id), asked]).toEqual([["t1", "t2"], ["body", "c1"], [[], ["talk=C1", "threads=T1"]]]);
  } finally { stand.herdr = was; }
});

test("a comment on a whole file hangs on no line, though GitHub gives it line 1, and asks for no compare; GitLab's too", () => {
  const rows = parseDiff(ch.patch("a.js", "x", "y"))[0].rows, th = { ...THREADS[1], path: "a.js", comments: THREADS[1].comments.nodes };
  const { at: on, loose } = anchorThreads(rows, [th]);
  expect([on.size, loose.length, threadLines(th), toCarry({ ...th, line: null, comments: [{ originalCommit: { oid: "x" } }] })]).toEqual([0, 1, { at: "The whole file", was: null }, null]);
  const gl = mapThreads([{ id: "g", notes: [{ id: 1, type: "DiffNote", body: "b", author: { username: "a" }, created_at: at(1), position: { position_type: "file", new_path: "a.js", old_path: "a.js", new_line: null, old_line: null, head_sha: "H" } }] }], { diff_refs: { head_sha: "H" }, created_at: at(0) }, "a");
  expect([gl.threads[0].subjectType, gl.threads[0].diffSide, threadLines(gl.threads[0]).at]).toEqual(["FILE", "RIGHT", "The whole file"]);
  expect([commentCount(everything(gl.talk, gl.threads)), findTalk(everything(gl.talk, gl.threads), "b").map((h) => [h.th, h.ci])]).toEqual([1, [["g", 0]]]);
});
