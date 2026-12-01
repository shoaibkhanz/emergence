// PR review's writes, with something changing between the press and the answer. The real view, pressed through what it
// draws, with stand-ins for Herdr and the forge: a test decides when each spawned body starts (Herdr's types don't
// promise when) and when each write is answered. Every write × every change × posted and failed × started at once and late.
import { test, expect, beforeAll, beforeEach, afterAll, describe, spyOn } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const base = await import("gpui-base"), kit = await import("gpui-kit");
const { default: PrReview } = await import("./main.js");

// ---- Herdr ----

let view, queue, timers, hands, said, keys, released, scrolls, thrown, hidden, folder, held; // held: the read not answered yet
let boxes, notes, frames, front; // the text boxes drawn, Herdr's messages, the redraws asked for, the panel's block in front

// An element that draws what when() adds, keeps its handlers by its id, and the text it's given.
const element = () => {
  let id;
  const el = new Proxy(() => el, { get: (_t, k) => (...a) => {
    if (k === "id") id = a[0];
    if (k === "child" && typeof a[0] === "string") said.push(a[0]);
    if (/^on_/.test(k)) hands[id] = { ...hands[id], [k]: a.at(-1) };
    return k === "when" && a[0] ? a[1](el) : el;
  } });
  return el;
};

// A text box. As in Herdr, it can't be read once released, and set_value() fires no event. keys: who has the keyboard.
function textBox({ placeholder, value: text = "" } = {}) {
  const on = {};
  let gone = false;
  const use = (f) => (...a) => { if (gone) throw new Error(`${placeholder}: used after its release`); return f(...a); };
  return { on: (event, fn) => { on[event] = fn; }, value: use(() => text), set_value: use((next) => { text = next; }),
    focus: use(() => { keys = placeholder; on.focus?.(); }), release: use(() => { gone = true; released++; }), type: use((next) => { text = next; }),
    enter: () => on.submit({ secondary: true }, cx) }; // ⌘Enter
}

const cx = { notify() { frames++; }, stop_propagation() {}, sleep: async () => {}, spawn: (f) => { queue.push(() => f(cx)); },
  focus_handle: () => ({ focus: () => { keys = "view"; }, is_focused: () => keys === "view" }),
  timer: { every: (ms, fn) => timers.push({ ms, fn }), after() {} } };
const start = (bodies) => bodies.forEach((body) => Promise.resolve(body()).catch((e) => thrown.push(e.message)));
const tick = () => new Promise((ok) => setImmediate(ok)); // after every promise already answered; a setTimeout takes 1 ms

let spies = [], hadWindow, hadHerdr;
beforeAll(() => {
  hadHerdr = stand.herdr;
  hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  globalThis.window = { viewport_size: () => ({ width: 1600, height: 1000 }) };
  spies = [...["v_flex", "h_flex"].map((name) => spyOn(base, name)), ...["div", "svg"].map((name) => spyOn(kit, name)), spyOn(base.Textarea, "new"), spyOn(base.Input, "new")];
  spies.forEach((spy) => spy.mockImplementation(element));
  base.Textarea.new.mockImplementation((state) => { boxes.push(state); return element(); });
  for (const kind of [base.InputState, base.TextareaState]) spies.push(spyOn(kind, "new").mockImplementation(textBox));
});
afterAll(() => {
  spies.forEach((spy) => spy.mockRestore());
  stand.herdr = hadHerdr;
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow);
  else delete globalThis.window;
});

// ---- the forge: repo a has PRs 7 and 8, repo b another 7 ----

let calls, now;
const ID = { a: { repo: "/r/a", machine: null }, b: { repo: "/r/b", machine: null } };
const FIRST = { a7: 100, a8: 200, b7: 300 }; // its comments' ids come after this one
const diffOf = (extra = "") => `diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,${extra ? 5 : 4} @@\n${extra} one\n+two\n+three\n four\n`;
const pull = (repo, n) => ({ number: n, title: `${repo}${n}`, state: "OPEN", updatedAt: `2026-12-01T0${9 - n}:00:00Z`, headRefName: "h", baseRefName: "main", author: { login: "ann" }, headRefOid: now.head[`${repo}${n}`] });
const comment = (databaseId) => ({ id: `c${databaseId}`, databaseId, body: `comment ${databaseId}`, author: { login: "ann" }, createdAt: "2026-12-01T09:00:00Z", viewerCanUpdate: true, viewerCanDelete: true });
const thread = (pr, i) => ({ id: `${pr}-T${i}`, path: "x.js", line: i + 1, diffSide: "RIGHT", isResolved: i === 2, comments: [comment(FIRST[pr] + i)] });
const READS = {
  listPRs: (repo) => (repo === "a" ? [pull("a", 7), pull("a", 8)] : [pull("b", 7)]),
  viewPR: (repo, [, n]) => pull(repo, n),
  prDiff: (repo, [, n]) => now.diff[`${repo}${n}`] ?? diffOf(),
  prCommits: () => now.commits,
  commitDiff: () => diffOf(),
  fileAt: () => "one\ntwo\nthree\nfour\nfive\n",
  threads: (repo, [, , n]) => now.less({ headOid: now.head[`${repo}${n}`], threads: [thread(`${repo}${n}`, 1), thread(`${repo}${n}`, 2)],
    talk: now.noTalk ? undefined : [{ id: "body", kind: "body", body: "What it does", at: "2026-12-01T09:00:00Z" }, { ...comment(FIRST[`${repo}${n}`] + 5), kind: "comment", author: "ann", at: "2026-12-01T09:00:00Z" }] }),
};
const WRITES = ["createComment", "postComment", "reply", "editComment", "deleteComment", "resolveThread", "unresolveThread"];
const forge = (repo) => Object.fromEntries([...WRITES, ...Object.keys(READS)].map((name) =>
  [name, (...args) => new Promise((ok, fail) => calls.push({ repo, name, args, ok, fail, open: true }))]));

// Starts every body waiting and answers every read, until there's none. Writes wait for the test.
async function settle() {
  for (let i = 0; i < 50; i++) {
    await tick();
    const bodies = queue.splice(0), reads = calls.filter((c) => c.open && READS[c.name] && c.name !== held);
    if (!bodies.length && !reads.length) return;
    start(bodies);
    for (const c of reads) { c.open = false; c.ok(READS[c.name](c.repo, c.args)); }
  }
  throw new Error("it never settled");
}

// ---- someone using it ----

// Draws the changes and the Conversation, so hands has every button, and said every word.
function draw() {
  [hands, said, boxes] = [{}, [], []];
  const d = view.cur?.diffs?.get(view.cur.entry), pane = d?.pane;
  view.render(cx);
  if (!d?.talk) return;
  d.pane = "talk";
  view.render(cx);
  d.pane = pane;
}
const click = (id) => { draw(); hands[id].on_click({}, cx); return hands[id].on_click; };
const row = (i, shift = false) => { draw(); hands[`r-0-${i}`].on_mouse_down({ modifiers: { shift } }, cx); hands["pr-review"].on_mouse_up({}, cx); };
const go = async (to) => { folder = to; keys = "terminal"; draw(); await settle(); };
const pick = async (i) => { click(`rail-${i}`); await settle(); }; // the list's ith PR
const poll = async () => { timers.filter((t) => t.ms === 5000).forEach((t) => t.fn(cx)); await settle(); };

const LINE = "on these lines", TALK = "on all of it";
// A comment on lines 2 and 3, and one in the Conversation: the same words and tags on every PR. The box has the keyboard.
function half() {
  click("talk-tag-question");
  view.talkBox.type(TALK);
  row(2);
  row(3, true);
  click("compose-tag-nit");
  view.composer.type(`${LINE}\n`);
}
// All someone can have half-written on a PR: those, a reply, and a delete being confirmed.
function busyWith(pr) {
  click(`reply-${pr}-T1`);
  view.draft.state.type("theirs");
  click(`del-${FIRST[pr] + 1}`);
  half();
}

beforeEach(async () => {
  spies.forEach((spy) => spy.mockClear()); // else they keep every element ever drawn
  [queue, timers, calls, thrown, scrolls, released, hidden, keys, held] = [[], [], [], [], 0, 0, false, "terminal", null];
  [notes, frames, front] = [[], 0, "prs"];
  now = { head: { a7: "head-a7", a8: "head-a8", b7: "head-b7" }, diff: {}, commits: [], less: (r) => r, long: false }; // less: the threads read, changed; long: the Conversation scrolls
  const saved = {};
  stand.herdr = { props: () => ({ panel: true }), theme: () => colors, settings: () => ({ zoom: 1 }), shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    panes: () => [], spaces: () => [], run() {}, nextCommand: () => new Promise(() => {}), focused: () => ({ cwd: folder, space: "s" }),
    layout: () => ({ id: "panel", hidden, children: [{ id: "panel-body", active: front }] }), notify: (m) => { notes.push(m); },
    exec: async (_cmd, _args, { cwd }) => (cwd.startsWith("/r/") ? { code: 0, stdout: `${cwd}\n`, stderr: "" } : { code: 128, stdout: "", stderr: "not a git repository" }) };
  view = new PrReview();
  view.init({}, cx);
  Object.assign(view, { width: 1400, talkScroll: { scroll_to_item: () => { scrolls++; }, content_size: () => ({ height: now.long ? 900 : 400 }), viewport_size: () => ({ height: 400 }) } });
  for (const name of ["a", "b"]) view.repos.set(`null|/r/${name}`, { id: ID[name], name, state: "open", search: "", diffs: new Map(), scroll: {}, entry: null, cursor: 0,
    api: forge(name), info: { nwo: `own/${name}`, defaultBranch: "main" }, branch: "main" });
  for (const name of ["b", "a"]) {
    await go(`/r/${name}`);
    view.refresh(cx);
    await settle();
    await pick(1);
  }
  click("thr-a7-T2"); // resolved: opened, to unresolve it
});

// ---- what must be as it was ----

const told = (dr) => dr && `${dr.kind} ${dr.thread}, ${dr.tag ?? "no tag"}: ${dr.state.value()}`;
const why = (e) => e && `${e.thread}: ${e.msg}`;
function snap() {
  const own = (name) => {
    const s = view.repos.get(`null|/r/${name}`), p = s.parked;
    const parked = p && { text: p.composer, tag: p.tag, composeError: p.composeError, talk: p.talk, talkTag: p.talkTag, talkError: p.talkError, draft: told(p.draft), actError: why(p.actError) };
    return { [`${name}.entry`]: s.entry, [`${name}.sel`]: s.sel && Object.values(s.sel).join(), ...Object.fromEntries(Object.entries(parked ?? {}).map(([k, v]) => [`${name} parked ${k}`, v])) };
  };
  const all = { shown: view.cur.name, text: view.composer.value(), tag: view.tag, composeError: view.composeError, talk: view.talkBox.value(), talkTag: view.talkTag,
    talkError: view.talkError, draft: told(view.draft), actError: why(view.actError), confirm: view.confirm, typing: view.typing, keys, released, scrolls,
    running: [view.posting && "line", view.talkPosting && "talk", view.busy].filter(Boolean).join(), ...own("a"), ...own("b") };
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v ?? null]));
}
const changed = (was, is) => Object.fromEntries(Object.entries(is).filter(([k, v]) => v !== was[k]));

// ---- the writes, each pressed on a's PR 7 ----

const NIT = "![nit](https://img.shields.io/badge/nit-purple)\n", QUESTION = "![question](https://img.shields.io/badge/question-blue)\n";
const draft = (open, tag, send) => ({ ready: () => { half(); click(open); view.draft.state.type("my words"); click(`${tag}-tag-nit`); }, press: () => click(send), box: () => view.draft.state, tag });
const ask = (id) => ({ ready: () => { half(); click(`del-${id}`); }, press: () => click(`del-yes-${id}`) });
const WRITE = {
  line: { ready: half, press: () => click("compose-post"), box: () => view.composer, tag: "compose",
    sent: ["createComment", ID.a, "own/a", 7, { body: `${NIT}${LINE}`, commit_id: "head-a7", path: "x.js", line: 3, side: "RIGHT", start_line: 2, start_side: "RIGHT", old_path: "x.js",
      anchor: { start: { old: null, new: 2, pos: [2, 2] }, end: { old: null, new: 3, pos: [2, 3] } } }] },
  talk: { ready: half, press: () => click("talk-post"), box: () => view.talkBox, tag: "talk", sent: ["postComment", ID.a, "own/a", 7, `${QUESTION}${TALK}`] },
  reply: { ...draft("reply-a7-T1", "reply-a7-T1", "reply-send-a7-T1"), sent: ["reply", ID.a, "own/a", 7, 101, `${NIT}my words`, "a7-T1"], on: "a7-T1" },
  edit: { ...draft("edit-101", "edit-101", "edit-save-101"), sent: ["editComment", ID.a, "own/a", 101, `${NIT}my words`, undefined, 7], on: "a7-T1" },
  "talk edit": { ...draft("edit-105", "edit-105", "edit-save-105"), sent: ["editComment", ID.a, "own/a", 105, `${NIT}my words`, "issues", 7], on: "talk" },
  delete: { ...ask(101), sent: ["deleteComment", ID.a, "own/a", 101, undefined, 7], on: "a7-T1" },
  "talk delete": { ...ask(105), sent: ["deleteComment", ID.a, "own/a", 105, "issues", 7], on: "talk" },
  resolve: { ready: half, press: () => click("res-a7-T1"), sent: ["resolveThread", ID.a, "a7-T1", "own/a", 7], on: "a7-T1" },
  unresolve: { ready: half, press: () => click("res-a7-T2"), sent: ["unresolveThread", ID.a, "a7-T2", "own/a", 7], on: "a7-T2" },
};
const isDraft = (w) => Boolean(w.box && w.on);

// ---- what changes in between, and where the write's text is after it ----

const away = async () => { await go("/r/b"); busyWith("b7"); };
const other = async () => { await pick(2); busyWith("a8"); };
const more = (w) => { const box = (w.box ?? WRITE.line.box)(); box.type(`${box.value()} and more`); };
const CHANGES = {
  "nothing": ["here", () => {}],
  "more text typed": ["edited", more],
  "its tag changed": ["edited", (w) => click(`${w.tag ?? "compose"}-tag-major`), { retagged: true }],
  "other lines selected": ["here", () => row(1), { sel: true }],
  "more lines selected": ["here", () => row(4, true), { sel: true }],
  "a new head polled": ["here", async () => { now.head.a7 = "new"; await poll(); }, { caughtUp: true }],
  "a new diff (Refresh)": ["here", async () => { now.head.a7 = "new"; now.diff.a7 = diffOf("+zero\n"); click("pr-refresh"); await settle(); }],
  "the panel hidden and shown": ["here", async () => { hidden = true; draw(); await poll(); hidden = false; draw(); await settle(); }],
  "another reply opened": ["here", () => { click("reply-a7-T2"); view.draft.state.type("another"); }, { dropped: true }],
  "another repo, not back": ["parked", away],
  "a folder that's no repo": ["parked", () => go("/none")],
  "another repo and back": ["here", async () => { await away(); await go("/r/a"); }, { quiet: true }],
  "another repo and back, more typed": ["edited", async (w) => { await away(); await go("/r/a"); more(w); }],
  "another repo and back, more typed, another repo": ["parked, edited", async (w) => { await away(); await go("/r/a"); more(w); await go("/r/b"); }],
  "another PR, not back": ["gone", other],
  "another PR and back": ["back", async () => { await other(); await pick(1); }],
  "another PR, then another repo": ["gone, parked", async () => { await other(); await away(); }],
  "out of the PR": ["out", () => { view.width = 500; click("pr-back"); }],
};

// What a posted write changes, besides its running state.
function posted(w, name, where, { sel, dropped, quiet, retagged }, was) {
  const here = where === "here", focus = quiet ? {} : { keys: "view", typing: false };
  if (retagged && name === "line") return { text: "", "a.sel": null, ...focus }; // a comment's new tag stays, without its text
  if (retagged && name === "talk") return { talk: "", scrolls: was.scrolls + 1 };
  if (name === "line" && here) return { text: "", tag: null, ...(sel ? {} : { "a.sel": null, ...focus }) }; // other lines stay selected
  if (name === "line" && where === "parked") return { "a parked text": "", "a parked tag": null, "a.sel": null };
  if (name === "talk") return { ...(here && { talk: "", talkTag: null }), ...(["here", "edited", "back"].includes(where) && { scrolls: was.scrolls + 1 }),
    ...(where === "parked" && { "a parked talk": "", "a parked talkTag": null }) };
  if (isDraft(w) && (here || where === "out") && !dropped) return { draft: null, released: was.released + 1, ...focus };
  if (isDraft(w) && where === "parked") return { "a parked draft": null, released: was.released + 1 };
  return {};
}

// What a failed write changes: only where its error waits. One on a thread shows only there, so it's kept for its PR.
function failed(w, name, where) {
  const key = { line: "composeError", talk: "talkError" }[name] ?? "actError", msg = w.on ? `${w.on}: refused` : "refused";
  const thread = w.on && w.on !== "talk";
  if (["here", "edited", "back"].includes(where) || (thread && !where.includes("parked"))) return { [key]: msg };
  if (where.startsWith("parked") || thread) return { [`a parked ${key}`]: msg };
  return {};
}

// ---- the tests ----

const threads7 = ["threads", ID.a, "own/a", 7];
const caughtUp = [threads7, ["viewPR", ID.a, 7], ["prDiff", ID.a, 7], ["prCommits", ID.a, 7]];
const asked = (from, names) => calls.slice(from).filter((c) => names.includes(c.name)).map((c) => [c.name, ...c.args]);

// Presses the write twice, makes the change (before its body starts, or after), then answers it.
async function run(w, change, { late, fail }) {
  w.ready();
  const press = w.press(), bodies = () => queue.splice(0);
  press({}, cx);
  const body = bodies();
  if (!late) { start(body); await tick(); }
  await change(w);
  await settle();
  if (late) { start(body); await tick(); }
  const was = snap(), from = calls.length, sent = calls.filter((c) => WRITES.includes(c.name));
  for (const c of sent) { c.open = false; if (fail) c.fail(new Error("refused")); else c.ok({}); }
  await settle();
  const is = snap();
  draw();
  return { sent: asked(0, WRITES), reads: asked(from, Object.keys(READS)), changed: changed(was, is), drawn: said.includes("refused"), thrown, was };
}

for (const [change, [where, make, how = {}]] of Object.entries(CHANGES)) describe(change, () => {
  for (const [name, w] of Object.entries(WRITE)) for (const late of [false, true]) {
    const started = late ? "started late" : "started at once";
    test(`${name}, ${started}: sent once, as it was when pressed`, async () => {
      expect((await run(w, make, { late })).sent).toEqual([w.sent]);
    });
    test(`${name}, ${started}, posted: only what was posted is cleared, and its own PR is read`, async () => {
      const got = await run(w, make, { late });
      const catching = how.caughtUp && { line: caughtUp, talk: [] }[name]; // the rest leave the selection, so only the comments are read again
      expect({ changed: got.changed, reads: got.reads, thrown: got.thrown }).toEqual({ changed: { running: "", ...posted(w, name, where, how, got.was) }, reads: [threads7, ...(how.caughtUp ? catching ?? [threads7] : [])], thrown: [] });
    });
    test(`${name}, ${started}, failed: its text is kept, and its error shows only there`, async () => {
      const got = await run(w, make, { late, fail: true });
      // Drawn where its text (or its thread) is: not on another repo, another PR, or outside them.
      const drawn = ["here", "edited"].includes(where) || (where === "back" && name !== "line"); // no lines selected, no box
      expect({ changed: got.changed, reads: got.reads, drawn: got.drawn, thrown: got.thrown }).toEqual({ changed: { running: "", ...failed(w, name, where) }, reads: [], drawn, thrown: [] });
    });
  }
});

// ---- coming back, and what else can happen ----

const press = async (name) => { WRITE[name].ready(); WRITE[name].press(); await settle(); };
const answer = async (fail, name) => {
  const c = calls.findLast((x) => (name ? x.name === name : WRITES.includes(x.name)));
  if (fail) c.fail(new Error("refused")); else c.ok({});
  await settle();
};
const shows = () => { draw(); return said.includes("refused"); };
const mine = ({ text, tag, talk, talkTag, draft: reply }) => ({ text, tag, talk, talkTag, reply });

for (const [name, left] of [["line", { text: "", tag: null }], ["talk", { talk: "", talkTag: null }], ["reply", {}], ["edit", {}], ["talk edit", {}]]) {
  test(`${name}, posted while another repo shows: it isn't there to post again when they come back, and nor is the other repo's text lost`, async () => {
    await press(name);
    await away();
    const there = snap();
    await answer();
    await go("/r/a");
    const sel = name === "line" ? null : "0,2,3";
    const is = snap();
    expect({ ...mine(is), sel: is["a.sel"] }).toEqual({ text: `${LINE}\n`, tag: "nit", talk: TALK, talkTag: "question", reply: null, sel, ...left });
    await go("/r/b");
    expect([mine(snap()), snap()["b.sel"]]).toEqual([mine(there), "0,2,3"]);
    expect(asked(0, WRITES)).toEqual([WRITE[name].sent]);
  });
}

for (const name of Object.keys(WRITE)) {
  test(`${name}, failed while another repo shows: its text and error wait there, through a write in the other repo, and it's never sent again by itself`, async () => {
    await press(name);
    const was = snap();
    await away();
    await answer(true);
    expect(shows()).toBe(false);
    click("res-b7-T1"); // its own write, which clears what act() showed before
    await settle();
    await answer();
    await go("/r/a");
    expect({ ...mine(snap()), sel: snap()["a.sel"], error: shows(), thrown }).toEqual({ ...mine(was), sel: was["a.sel"], error: true, thrown: [] });
    expect(asked(0, WRITES)).toEqual([WRITE[name].sent, ["resolveThread", ID.b, "b7-T1", "own/b", 7]]);
  });
}

for (const visit of ["first", "next"]) test(`a Conversation's error already shown isn't shown on another repo's ${visit} visit, and is still there when they come back`, async () => {
  if (visit === "first") view.repos.get("null|/r/b").parked = null; // nothing's parked until it's been left
  await press("talk edit");
  await answer(true);
  const seen = [shows()];
  await go("/r/b");
  seen.push(shows());
  await go("/r/a");
  expect([...seen, shows()]).toEqual([true, false, true]);
});

test("a tag put on and taken off again is no change: the comment is cleared", async () => {
  row(2);
  view.composer.type("no tag");
  click("compose-post");
  await settle();
  click("compose-tag-nit");
  click("compose-tag-nit");
  await answer();
  expect([view.composer.value(), view.cur.sel]).toEqual(["", null]);
});

for (const name of ["line", "talk"]) for (const [to, move] of [["another repo", away], ["another PR", other]]) {
  test(`${name}, ${to} opened while its PR's comments are read again: nothing there is caught up or scrolled`, async () => {
    await pick(2);
    row(2);
    now.head.a8 = "new";
    await poll(); // 8's comments wait for its newer diff
    await pick(1);
    await press(name);
    now.head.a7 = "new"; // so will 7's
    held = "threads";
    await answer();
    await move();
    const from = calls.length, scrolled = scrolls;
    held = null;
    await settle();
    expect({ reads: asked(from, Object.keys(READS)), scrolls: scrolls - scrolled, thrown }).toEqual({ reads: [], scrolls: 0, thrown: [] });
  });
}

const errors = () => [view.composeError, view.talkError, view.actError].filter(Boolean);
const LOST = { diff: (s) => s.diffs.delete(7), Conversation: (s) => { s.diffs.get(7).talk = undefined; now.noTalk = true; } };
for (const name of Object.keys(WRITE)) for (const [what, lose] of Object.entries(LOST)) {
  test(`${name}, posted with its ${what} gone: nothing throws, and it isn't said to have failed`, async () => {
    await press(name);
    lose(view.cur);
    await answer();
    expect({ errors: errors(), running: snap().running, thrown }).toEqual({ errors: [], running: "", thrown: [] });
  });
}

test("a reply sent with its diff gone isn't sent, and its text is kept", async () => {
  WRITE.reply.ready();
  view.cur.diffs.delete(7);
  view.saveDraft(cx);
  await settle();
  expect([asked(0, WRITES), told(view.draft)]).toEqual([[], "reply a7-T1, nit: my words"]);
});

// ---- 1: a waiting error waits through every visit ----

const ALL = Object.keys(WRITE), TALKS = ["talk", "talk edit", "talk delete"], DRAFTS = ["reply", "edit", "talk edit"], THREADS = ["reply", "edit", "delete", "resolve", "unresolve"];
for (const name of ALL) for (const when of ["while another repo shows", "while it shows"]) {
  test(`1: ${name}, failed ${when}: its error is there on every visit, and never in the other repo`, async () => {
    await press(name);
    const seen = [];
    if (when === "while it shows") { await answer(true); seen.push(shows()); }
    await go("/r/b");
    if (!seen.length) { await answer(true); seen.push(true); }
    for (const to of ["/r/a", "/r/b", "/r/a", "/r/b", "/r/a"]) { seen.push(shows()); await go(to); }
    expect([...seen, shows()]).toEqual([true, false, true, false, true, false, true]);
  });
}

// ---- 2: the forge as it was when pressed ----

for (const name of ALL) test(`2: ${name}, its repo's forge changed before the body starts: sent to the first one`, async () => {
  WRITE[name].ready();
  WRITE[name].press();
  const body = queue.splice(0);
  view.cur.api = forge("b");
  start(body);
  await tick();
  expect(calls.filter((c) => WRITES.includes(c.name)).map((c) => [c.repo, c.name, ...c.args])).toEqual([["a", ...WRITE[name].sent]]);
});

// ---- 3: a write that worked never looks like one that failed ----

const broken = () => { throw new Error("broke"); };
const BREAK = {
  "its comments can't be read again": [ALL, () => { view.fetchThreads = broken; }, "broke"],
  "its box was released": [["line", "talk", ...DRAFTS], (w) => w.box().release(), "used after its release"],
  "the Conversation can't scroll": [["talk"], () => { view.talkScroll.scroll_to_item = broken; }, "broke"],
};
for (const [what, [names, breakIt, error]] of Object.entries(BREAK)) for (const name of names) {
  test(`3: ${name}, posted, then ${what}: it isn't said to have failed, the error isn't hidden, and it's no longer running`, async () => {
    await press(name);
    breakIt(WRITE[name]);
    const from = frames;
    await answer();
    expect({ errors: errors(), notes, thrown, running: [view.posting, view.talkPosting, view.busy].some(Boolean), redrawn: frames > from })
      .toEqual({ errors: [], notes: [], thrown: [expect.stringContaining(error)], running: false, redrawn: true });
  });
}

// ---- 4: no line comment while its diff is loading ----

test("4: Comment waits while Refresh loads a newer head, with no new text, then sends that diff's commit", async () => {
  half();
  draw();
  const words = said;
  now.head.a7 = "new";
  now.diff.a7 = diffOf("+zero\n");
  held = "prDiff";
  click("pr-refresh");
  await settle();
  draw();
  const button = hands["compose-post"], fresh = said.filter((x) => !words.includes(x));
  button?.on_click({}, cx);
  view.composer.enter();
  await settle();
  expect({ button, fresh, sent: asked(0, WRITES), text: view.composer.value() }).toEqual({ button: undefined, fresh: [], sent: [], text: `${LINE}\n` });
  held = null;
  await settle();
  click("compose-post");
  await settle();
  expect(asked(0, WRITES).map(([name, , , n, c]) => [name, n, c.commit_id])).toEqual([["createComment", 7, "new"]]);
});

// ---- 5: a click only counts while the repo and PR it was drawn for show ----

const opened = (id) => () => { click(id); view.draft.state.type("my words"); };
const asking = () => click("del-101");
// Every button() and link() but Try again (below): what it needs to be drawn, then what it does.
const USES = {
  "compose-post": [half, () => asked(0, WRITES), [WRITE.line.sent]],
  "compose-cancel": [half, () => [view.cur.sel, view.tag, view.composer.value()], [null, null, `${LINE}\n`]],
  "talk-post": [half, () => asked(0, WRITES), [WRITE.talk.sent]],
  "reply-send-a7-T1": [opened("reply-a7-T1"), () => asked(0, WRITES), [["reply", ID.a, "own/a", 7, 101, "my words", "a7-T1"]]],
  "reply-cancel-a7-T1": [opened("reply-a7-T1"), () => view.draft, null],
  "edit-save-101": [opened("edit-101"), () => asked(0, WRITES), [["editComment", ID.a, "own/a", 101, "my words", undefined, 7]]],
  "edit-cancel-101": [opened("edit-101"), () => view.draft, null],
  "res-a7-T1": [() => {}, () => asked(0, WRITES), [WRITE.resolve.sent]],
  "reply-a7-T1": [() => {}, () => told(view.draft), "reply a7-T1, no tag: "],
  "edit-101": [() => {}, () => told(view.draft), "edit a7-T1, no tag: comment 101"],
  "del-101": [() => {}, () => view.confirm, 101],
  "del-yes-101": [asking, () => [view.confirm, asked(0, WRITES)], [null, [WRITE.delete.sent]]],
  "del-no-101": [asking, () => view.confirm, null],
};
const MOVES = { "another repo": away, "another PR": other, "a folder that's no repo": () => go("/none"), "no PR": CHANGES["out of the PR"][1] };
const drawn = (id) => { draw(); return hands[id].on_click; };
const pressOld = (old) => { try { old({}, cx); } catch (e) { thrown.push(e.message); } };

for (const [id, [ready, did, done]] of Object.entries(USES)) {
  for (const [to, move] of Object.entries(MOVES)) test(`5: ${id}, drawn before ${to} showed: its click does nothing`, async () => {
    ready();
    const old = drawn(id);
    await move();
    const was = snap();
    pressOld(old);
    await settle();
    expect({ sent: asked(0, WRITES), changed: changed(was, snap()), thrown }).toEqual({ sent: [], changed: {}, thrown: [] });
  });
  test(`5: ${id}, its repo and PR still showing (its comments read again since): its click works`, async () => {
    ready();
    const old = drawn(id);
    await poll();
    old({}, cx);
    await settle();
    expect(did()).toEqual(done);
  });
}

test("5: Try again works: it's drawn with a repo that failed to load and no PR, and not with no repo", async () => {
  Object.assign(view.cur, { info: null, entry: null, error: "offline" });
  click("pr-retry");
  expect([view.cur.loading, view.cur.error]).toEqual([true, null]);
  await go("/none");
  draw();
  expect(hands["pr-retry"]).toBe(undefined);
});

test("5: an old Resolve, then the new one at the same time: only the new one is sent", async () => {
  const old = drawn("res-a7-T1");
  await pick(2);
  pressOld(old);
  click("res-a8-T1");
  await settle();
  expect(asked(0, WRITES)).toEqual([["resolveThread", ID.a, "a8-T1", "own/a", 8]]);
});

for (const to of ["another repo", "a folder that's no repo"]) test(`5: a PR in the list, drawn before ${to} showed: its click does nothing, so PR 7's text and error stay on PR 7`, async () => {
  await press("talk");
  await answer(true);
  const old = drawn("rail-2");
  await MOVES[to]();
  const was = snap();
  pressOld(old);
  await settle();
  const then = changed(was, snap());
  await go("/r/a");
  expect([then, view.cur.entry, view.talkBox.value(), view.talkError, thrown]).toEqual([{}, 7, TALK, "refused", []]);
});

test("5: a PR in the list, drawn before another PR showed: its click still opens it", async () => {
  const old = drawn("rail-1");
  await pick(2);
  pressOld(old);
  await settle();
  expect([view.cur.entry, thrown]).toEqual([7, []]);
});

// ---- 6, and decision 4: opening something never clears another repo's or PR's text ----

// Presses PR 7's Compare branches, and makes the change before git answers.
async function compare(move) {
  const { exec } = stand.herdr;
  let found;
  const wait = new Promise((ok) => { found = ok; });
  stand.herdr.exec = async (...a) => { if (a[1].includes("--verify")) await wait; return exec(...a); };
  click("pr-compare");
  await settle();
  await move();
  const was = snap();
  found();
  await settle();
  return { changed: changed(was, snap()), picked: ["heads", "bases"].map((k) => stand.herdr.shared(`pr-review.${k}`)), thrown };
}
for (const [to, move] of Object.entries(MOVES)) test(`6: Compare branches, done once ${to} shows: it does nothing`, async () => {
  half();
  expect(await compare(move)).toEqual({ changed: {}, picked: [undefined, undefined], thrown: [] });
});

test("6: Compare branches, its PR still showing: opens its branches there", async () => {
  half();
  const got = await compare(() => {});
  expect(got).toEqual({ changed: expect.objectContaining({ "a.entry": "local", "a.sel": null, text: "", tag: null, talk: "", talkTag: null }),
    picked: [{ "/r/a": "origin/h" }, { "/r/a": "origin/main" }], thrown: [] });
});

test("6: a link's PR, opened once its repo no longer shows: the repo that does keeps its text, and the PR is open when they go there", async () => {
  const { exec } = stand.herdr;
  let found;
  const wait = new Promise((ok) => { found = ok; });
  stand.herdr.exec = async (cmd, args, how) => {
    if (cmd !== "gh" && cmd !== "glab") return exec(cmd, args, how);
    await wait;
    return { code: 0, stdout: JSON.stringify({ nameWithOwner: "own/c", full_name: "own/c" }), stderr: "" };
  };
  stand.herdr.setShared("pr-review.open", { repo: "/r/c", number: 5, at: Date.now() });
  draw();
  await settle();
  const at = view.cur.name;
  await away();
  const was = snap();
  found();
  await settle();
  expect([at, changed(was, snap()), view.repos.get("null|/r/c").entry, thrown]).toEqual(["c", {}, 5, []]);
  await go("/r/c");
  expect([view.cur.name, view.cur.entry]).toEqual(["c", 5]);
});

test("6: something else opened in a repo that doesn't show: its own lines are let go, and nothing here is cleared", async () => {
  await away();
  await go("/r/a");
  busyWith("a7");
  const was = snap();
  view.open(view.repos.get("null|/r/b"), "local", cx);
  await settle();
  expect(changed(was, snap())).toEqual({ "b.entry": "local", "b.sel": null });
});

// ---- 7: the keyboard comes back when its box has gone ----

const look = () => { [hands, said, boxes] = [{}, [], []]; view.render(cx); return said.includes("refused"); }; // only what's really drawn
const tap = async (id) => { look(); hands[id].on_click({}, cx); await settle(); };
const commit1 = async () => { await tap("commits-toggle"); await tap("commit-c1"); };
for (const [what, change] of [["a commit picked", commit1], ["hidden lines shown", () => tap("tail-0")]]) {
  test(`7: line, ${what} while it posts: cleared, and the view has the keyboard again`, async () => {
    now.commits = [{ oid: "c1", headline: "one", author: "ann", at: "2026-12-01T09:00:00Z" }];
    click("pr-refresh");
    await settle();
    await press("line");
    await change();
    const before = [view.cur.sel, view.typing];
    await answer();
    expect([before, view.composer.value(), view.tag, view.cur.sel, view.typing, keys]).toEqual([[null, true], "", null, null, false, "view"]);
  });
}

// ---- decision 2: a comment's text alone says whether it's cleared; its tag goes only if it's the one sent ----

const esc = () => view.key({ key: "escape", modifiers: {} }, cx);
for (const [what, stop] of [["Cancel", () => click("compose-cancel")], ["Esc", esc]]) for (const tag of [null, "major"]) {
  test(`decision 2: line, ${what}${tag ? " and another tag" : ""} while it posts: its text is cleared${tag ? ", and that tag stays" : ""}`, async () => {
    await press("line");
    stop();
    if (tag) { row(2); click(`compose-tag-${tag}`); }
    await answer();
    expect([view.composer.value(), view.tag]).toEqual(["", tag]);
  });
}
for (const [name, tag, at] of [["line", "compose", "tag"], ["talk", "talk", "talkTag"]]) {
  test(`decision 2: ${name}, its tag changed, posted while another repo shows: its text is gone when they come back, and the new tag's there`, async () => {
    await press(name);
    click(`${tag}-tag-major`);
    await away();
    await answer();
    await go("/r/a");
    expect([WRITE[name].box().value(), view[at]]).toEqual(["", "major"]);
  });
}
for (const name of DRAFTS) test(`decision 2: ${name}, its tag changed while it's sent: it stays open with the new tag`, async () => {
  await press(name);
  click(`${WRITE[name].tag}-tag-major`);
  await answer();
  expect(told(view.draft)).toContain("major: my words");
});

// ---- decision 1: a failed write's message, unless its error and text are both in view ----

const KIND = { line: "Comment", talk: "Comment", reply: "Reply", edit: "Edit", "talk edit": "Edit", delete: "Delete", "talk delete": "Delete", resolve: "Resolve", unresolve: "Unresolve" };
const note = (name) => ({ title: `${KIND[name]} on a #7 may not have gone through`, body: "refused", level: "error" });
const NOTEXT = ALL.filter((name) => !WRITE[name].box), LINES = ALL.filter((name) => !TALKS.includes(name)), T1 = ["reply", "edit", "delete", "resolve"];
const narrow = (width) => { view.width = width; look(); };
// Scrolls a diff 150 high to y. T1's card is at 68 to 200.
const wheel = (y) => {
  view.diffH = 150;
  look();
  hands.diff.on_scroll_wheel({ modifiers: {}, delta: { x: 0, y: view.cur.scroll[7] - y } }, cx);
  look();
};
const refreshed = async (then) => { Object.assign(now, then); click("pr-refresh"); await settle(); };
const less = async (f) => { now.less = (r) => ({ ...r, ...f(r) }); await poll(); };
const twoFiles = { diff: { a7: diffOf() + diffOf().replaceAll("x.js", "y.js") } };

const IN_VIEW = {
  "nothing else happens": [ALL, () => {}],
  "another repo, and back": [ALL, async () => { await away(); await go("/r/a"); }],
  "another PR, and back": [NOTEXT, async () => { await other(); await pick(1); }], // no text to lose
  "other lines, same text": [["line"], () => row(1)],
  "its tag changed": [["line", "reply", "edit"], (w) => click(`${w.tag}-tag-major`)],
  "more text typed": [DRAFTS, more],
  "narrow, its file open": [LINES, async () => { narrow(500); await tap("tree-0"); }],
  "narrow, the Conversation open": [TALKS, () => narrow(500)],
  "no room for the tree, its file open": [LINES, async () => { narrow(1000); await tap("tree-0"); }],
  "its whole card scrolled into view": [T1, () => wheel(60)],
};
const OUT_OF_VIEW = {
  "another repo": [ALL, away],
  "a folder that's no repo": [ALL, () => go("/none")],
  "another PR": [ALL, other],
  "another PR, and back (its text is gone)": [ALL.filter((name) => WRITE[name].box), async () => { await other(); await pick(1); }],
  "out of the PR": [ALL, () => { narrow(500); click("pr-back"); }],
  "narrow, on its PR's files": [LINES, () => narrow(500)],
  "no room for the tree, its file not open": [LINES, () => narrow(1000)],
  "the panel hidden": [ALL, () => { hidden = true; look(); }],
  "another of the panel's tabs in front": [ALL, () => { front = "git"; look(); }],
  "its window open over the panel": [ALL, () => stand.herdr.setShared("pr-review.window", "w1")],
  "the Conversation opened": [LINES, () => tap("talk-toggle")],
  "the Conversation closed": [TALKS, () => tap("talk-toggle")],
  "its diff failed to load": [LINES, () => { view.cur.diffs.get(7).error = "no diff"; look(); }],
  "Cancel": [["line", ...DRAFTS], (w) => click({ compose: "compose-cancel", "reply-a7-T1": "reply-cancel-a7-T1" }[w.tag] ?? w.tag.replace("edit-", "edit-cancel-"))],
  "Esc": [["line", ...DRAFTS], esc],
  "another reply opened": [["reply", "edit"], () => click("reply-a7-T2")],
  "its text changed": [["line", "talk"], more],
  "lines still being dragged over": [["line"], () => { look(); hands["r-0-2"].on_mouse_down({ modifiers: {} }, cx); }],
  "a line that takes no comment picked": [["line"], async () => { await tap("tail-0"); row(5); }], // a hidden line, shown
  "its card's end out of view": [T1, () => wheel(30)],
  "its card's start out of view": [T1, () => wheel(100)],
  "its card scrolled away": [T1, () => wheel(250)],
  "its resolved thread closed": [["unresolve"], () => tap("thr-a7-T2")],
  "its thread gone": [T1, () => less((r) => ({ threads: r.threads.slice(1) }))],
  "its comment gone from its thread": [["edit"], () => less((r) => ({ threads: r.threads.map((th) => ({ ...th, comments: [comment(150)] })) }))],
  "its comment gone from the Conversation": [["talk edit"], () => less((r) => ({ talk: r.talk.slice(0, 1) }))],
  "the Conversation too long to show whole": [["talk edit"], () => { now.long = true; }],
};
const SHOWN = (name) => (TALKS.includes(name) ? tap("talk-toggle") : null);

for (const [what, [names, change]] of Object.entries(IN_VIEW)) for (const name of names) {
  test(`decision 1: ${name}, failed, ${what}: its error and text are in view, so there's no message`, async () => {
    await press(name);
    await SHOWN(name);
    await change(WRITE[name]);
    await answer(true);
    const box = WRITE[name].box?.();
    expect({ notes, error: look(), box: !box || boxes.includes(box), thrown }).toEqual({ notes: [], error: true, box: true, thrown: [] });
  });
}
for (const [what, [names, change]] of Object.entries(OUT_OF_VIEW)) for (const name of names) {
  test(`decision 1: ${name}, failed, ${what}: one message, and it's sent once`, async () => {
    await press(name);
    await SHOWN(name);
    await change(WRITE[name]);
    await answer(true);
    await go("/r/a"); // nor is there another, or another try, when they come back
    expect({ notes, sent: asked(0, WRITES), thrown }).toEqual({ notes: [note(name)], sent: [WRITE[name].sent], thrown: [] });
  });
}

const lineIn1 = async () => { await commit1(); row(1); }; // a commit's lines can be picked, but have no comment box
for (const [what, change, names] of [["another file", () => tap("file-1"), LINES], ["a commit", commit1, LINES], ["a line in a commit", lineIn1, ["line"]]]) for (const name of names) {
  test(`decision 1: ${name}, failed, ${what} shown: one message`, async () => {
    await refreshed({ ...twoFiles, commits: [{ oid: "c1", headline: "one", author: "ann", at: "2026-12-01T09:00:00Z" }] });
    await press(name);
    await change();
    await answer(true);
    expect({ notes, thrown }).toEqual({ notes: [note(name)], thrown: [] });
  });
}

for (const [what, names] of [["diff", ALL], ["Conversation", TALKS]]) for (const name of names) test(`decision 1: ${name}, failed with its ${what} gone: one message, and nothing throws`, async () => {
  await press(name);
  await SHOWN(name);
  LOST[what](view.cur);
  await answer(true);
  expect({ notes, running: snap().running, thrown }).toEqual({ notes: [note(name)], running: "", thrown: [] });
});

for (const name of ["talk edit", "talk delete"]) test(`decision 1: ${name}, failed while a Conversation comment's error shows in its place: one message`, async () => {
  await press(name);
  await SHOWN(name);
  click("talk-post");
  await settle();
  await answer(true, "postComment");
  const first = [look(), [...notes]];
  await answer(true, WRITE[name].sent[0]);
  expect([first, notes]).toEqual([[true, []], [note(name)]]);
});

for (const name of ALL) test(`decision 1: ${name}, posted while another repo shows: no message`, async () => {
  await press(name);
  await away();
  await answer();
  expect(notes).toEqual([]);
});
