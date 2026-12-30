// PR review's writes, with something changing between the press and the answer. The real view, pressed through what it
// draws, with stand-ins for Herdr and the forge: a test decides when each spawned body starts (Herdr's types don't
// promise when) and when each write is answered. The table has the writes and changes that between them catch every
// mistake the whole table did: 4 writes × 12 changes (three with another tab picked), sent (started late), posted and
// failed (started at once).
import { test, expect, beforeAll, beforeEach, afterAll, describe, spyOn } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const base = await import("gpui-base"), kit = await import("gpui-kit");
const { default: PrReview } = await import("./main.js");
const { SAFE } = await import("./ui.js");
// A Git command's own arguments: Pull requests' start with the options for every command (SAFE).
const noSafe = (args) => args.slice(SAFE.every((a, i) => args[i] === a) ? SAFE.length : 0);

// ---- Herdr ----

let view, queue, timers, hands, said, keys, released, scrolls, thrown, hidden, folder, held; // held: the read not answered yet
let notes, frames; // Herdr's messages, and the redraws asked for
// The time (Date.now() too) and what sleeps in it, how many draws shared() is behind, every draw so far and each value
// set since, the other copies of the view, and whether a draw's bodies start last first.
let clock = 0, naps, lag, draws, saved, copies, backwards;
const FRAME = 16; // a sleep this short is over at once; a longer one ends when later() gets to it

// An element that draws what when() adds, keeps its handlers by its id, and the text it's given.
const element = () => {
  let id;
  const same = () => el; // most calls only style it, so they're kept quick
  const el = new Proxy(same, { get: (_t, k) => {
    if (k === "id") return (x) => { id = x; return el; };
    if (k === "child") return (x) => { if (typeof x === "string") said.push(x); return el; };
    if (k === "when") return (on, then) => (on ? then(el) : el);
    if (k.startsWith("on_")) return (...a) => { hands[id] = { ...hands[id], [k]: a.at(-1) }; return el; };
    return same;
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

const cx = { notify() { frames++; }, stop_propagation() {}, spawn: (f) => { queue.push(() => f(cx)); },
  sleep: (ms) => (ms > FRAME ? new Promise((ok, fail) => naps.push({ due: clock + ms, ok, fail })) : Promise.resolve()),
  focus_handle: () => ({ focus: () => { keys = "view"; }, is_focused: () => keys === "view" }),
  timer: { every: (ms, fn) => timers.push({ ms, fn }), after() {} } };
const start = (bodies) => (backwards ? bodies.toReversed() : bodies).forEach((body) => Promise.resolve(body()).catch((e) => thrown.push(e.message)));
const tick = () => new Promise((ok) => setImmediate(ok)); // after every promise already answered; a setTimeout takes 1 ms
// A copy of the view whose draws are counted, for shared().
function counted(copy) {
  const { render } = copy;
  return Object.assign(copy, { render: (c) => { draws++; return render.call(copy, c); } });
}

let spies = [], hadWindow, hadHerdr;
beforeAll(() => {
  hadHerdr = stand.herdr;
  hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  globalThis.window = { viewport_size: () => ({ width: 1600, height: 1000 }) };
  spies = [...["v_flex", "h_flex"].map((name) => spyOn(base, name)), ...["div", "svg"].map((name) => spyOn(kit, name)), spyOn(base.Textarea, "new"), spyOn(base.Input, "new")];
  spies.forEach((spy) => spy.mockImplementation(element));
  for (const kind of [base.InputState, base.TextareaState]) spies.push(spyOn(kind, "new").mockImplementation(textBox));
  const began = Date.now();
  spies.push(spyOn(Date, "now").mockImplementation(() => began + clock));
});
afterAll(() => {
  spies.forEach((spy) => spy.mockRestore());
  stand.herdr = hadHerdr;
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow);
  else delete globalThis.window;
});

// ---- the forge: repo a has PRs 7 and 8, repo b another 7 ----

let calls, now;
const ID = { a: { repo: "/r/a", machine: null }, b: { repo: "/r/b", machine: null } }, OWN = { a: { nwo: "own/a", defaultBranch: "main" }, b: { nwo: "own/b", defaultBranch: "main" } }; // OWN: what each repo's lookup gave
const FIRST = { a7: 100, a8: 200, b7: 300, c5: 500, c6: 600, c7: 700, d6: 800 }; // its comments' ids come after this one
const headOf = (pr) => now.head[pr] ?? `head-${pr}`;
const diffOf = (extra = "") => `diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,${extra ? 5 : 4} @@\n${extra} one\n+two\n+three\n four\n`;
const pull = (repo, n) => ({ number: n, title: `${repo}${n}`, state: "OPEN", updatedAt: `2026-12-01T0${9 - n}:00:00Z`, headRefName: "h", baseRefName: "main", author: { login: "ann" }, headRefOid: headOf(`${repo}${n}`) });
const comment = (databaseId) => ({ id: `c${databaseId}`, databaseId, body: `comment ${databaseId}`, author: { login: "ann" }, createdAt: "2026-12-01T09:00:00Z", viewerCanUpdate: true, viewerCanDelete: true });
const thread = (pr, i) => ({ id: `${pr}-T${i}`, path: "x.js", line: i + 1, diffSide: "RIGHT", isResolved: i === 2, comments: [comment(FIRST[pr] + i)] });
const READS = {
  listPRs: (repo) => (repo === "a" ? [pull("a", 7), pull("a", 8)] : [pull("b", 7)]),
  viewPR: (repo, [, , n]) => pull(repo, n),
  prDiff: (repo, [, , n]) => now.diff[`${repo}${n}`] ?? diffOf(),
  prCommits: () => now.commits,
  commitDiff: () => now.commitDiff ?? diffOf(),
  fileAt: () => "one\ntwo\nthree\nfour\nfive\n",
  threads: (repo, [, , n]) => ({ headOid: headOf(`${repo}${n}`), threads: [thread(`${repo}${n}`, 1), thread(`${repo}${n}`, 2)],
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
  [hands, said] = [{}, []];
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
const tab = async (name) => { click(`git-tab-${name}`); draw(); await settle(); }; // the header's tabs: picked, and drawn
const toChanges = () => tab("changes"), toPRs = () => tab("prs");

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

// Git: any command in a repo answers with its folder. For Changes, its status says nothing has changed, or fails
// (now.noStatus), and each time it's asked is counted.
async function git(_cmd, args, { cwd }) {
  if (!cwd.startsWith("/r/")) return { code: 128, stdout: "", stderr: "not a git repository" };
  if (!args.includes("status")) return { code: 0, stdout: `${cwd}\n`, stderr: "" };
  now.statuses++;
  return now.noStatus ? { code: 1, stdout: "", stderr: "status failed" } : { code: 0, stdout: "# branch.oid abc\0# branch.head main\0", stderr: "" };
}

async function fresh() {
  spies.forEach((spy) => spy.mockClear()); // else they keep every element ever drawn
  [queue, timers, calls, thrown, scrolls, released, hidden, keys, held] = [[], [], [], [], 0, 0, false, "terminal", null];
  [notes, frames] = [[], 0];
  now = { head: {}, diff: {}, commits: [], statuses: 0 };
  [clock, naps, lag, draws, saved, copies, backwards] = [0, [], 0, 0, {}, [], false];
  stand.herdr = { props: () => ({ panel: true }), theme: () => colors, settings: () => ({ zoom: 1 }),
    shared: (k) => saved[k]?.findLast((set) => set.draw <= draws - lag)?.value, setShared: (k, value) => { saved[k] = [...(saved[k] ?? []), { draw: draws, value }]; },
    panes: () => [], spaces: () => [], run() {}, nextCommand: () => new Promise(() => {}), focused: () => ({ cwd: folder, space: "s" }),
    layout: () => ({ id: "panel", hidden, children: [{ id: "panel-body", active: "prs" }] }), notify: (m) => { notes.push(m); },
    agents: () => [], window: () => ({ visible: true }), watchFolder: () => Object.assign(new Promise(() => {}), { cancel() {} }), exec: git };
  view = counted(new PrReview());
  view.init({}, cx);
  Object.assign(view, { width: 1400, talkScroll: { scroll_to_item: () => { scrolls++; } } });
  for (const name of ["a", "b"]) view.repos.set(`null|/r/${name}`, { id: ID[name], name, state: "open", search: "", diffs: new Map(), scroll: {}, entry: null, cursor: 0,
    api: forge(name), info: { nwo: `own/${name}`, defaultBranch: "main" }, branch: "main" });
  for (const name of ["b", "a"]) {
    await go(`/r/${name}`);
    view.refresh(cx);
    await settle();
    await pick(1);
  }
  click("thr-a7-T2"); // resolved: opened, to unresolve it
}
beforeEach(fresh);

// ---- what must be as it was ----

const told = (dr) => dr && `${dr.kind} ${dr.thread}, ${dr.tag ?? "no tag"}: ${dr.state.value()}`;
const why = (e) => e && `${e.thread}: ${e.msg}`;
function snap() {
  const own = (s) => {
    const { name, parked: p } = s;
    const parked = p && { text: p.composer, tag: p.tag, composeError: p.composeError, talk: p.talk, talkTag: p.talkTag, talkError: p.talkError, draft: told(p.draft), actError: why(p.actError) };
    return { [`${name}.entry`]: s.entry, [`${name}.sel`]: s.sel && Object.values(s.sel).join(), ...Object.fromEntries(Object.entries(parked ?? {}).map(([k, v]) => [`${name} parked ${k}`, v])) };
  };
  const all = { shown: view.cur.name, text: view.composer.value(), tag: view.tag, composeError: view.composeError, talk: view.talkBox.value(), talkTag: view.talkTag,
    talkError: view.talkError, draft: told(view.draft), actError: why(view.actError), confirm: view.confirm, typing: view.typing, keys, released, scrolls,
    running: [view.posting && "line", view.talkPosting && "talk", view.busy].filter(Boolean).join(), ...Object.assign({}, ...[...view.repos.values()].map(own)) };
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v ?? null]));
}
const changed = (was, is) => Object.fromEntries(Object.entries(is).filter(([k, v]) => v !== was[k]));

// ---- the writes, each pressed on a's PR 7 ----

const NIT = "![nit](https://img.shields.io/badge/nit-purple)\n", QUESTION = "![question](https://img.shields.io/badge/question-blue)\n";
const draft = (open, tag, send) => ({ ready: () => { half(); click(open); view.draft.state.type("my words"); click(`${tag}-tag-nit`); }, press: () => click(send), box: () => view.draft.state, tag });
const ask = (id) => ({ ready: () => { half(); click(`del-${id}`); }, press: () => click(`del-yes-${id}`) });
const WRITE = {
  line: { ready: half, press: () => click("compose-post"), box: () => view.composer, tag: "compose",
    sent: ["createComment", ID.a, OWN.a, 7, { body: `${NIT}${LINE}`, commit_id: "head-a7", path: "x.js", line: 3, side: "RIGHT", start_line: 2, start_side: "RIGHT", old_path: "x.js",
      anchor: { start: { old: null, new: 2, pos: [2, 2] }, end: { old: null, new: 3, pos: [2, 3] } } }] },
  talk: { ready: half, press: () => click("talk-post"), box: () => view.talkBox, tag: "talk", sent: ["postComment", ID.a, OWN.a, 7, `${QUESTION}${TALK}`] },
  reply: { ...draft("reply-a7-T1", "reply-a7-T1", "reply-send-a7-T1"), sent: ["reply", ID.a, OWN.a, 7, 101, `${NIT}my words`, "a7-T1"], on: "a7-T1" },
  edit: { ...draft("edit-101", "edit-101", "edit-save-101"), sent: ["editComment", ID.a, OWN.a, 101, `${NIT}my words`, undefined, 7], on: "a7-T1" },
  "talk edit": { ...draft("edit-105", "edit-105", "edit-save-105"), sent: ["editComment", ID.a, OWN.a, 105, `${NIT}my words`, "issues", 7], on: "talk" },
  delete: { ...ask(101), sent: ["deleteComment", ID.a, OWN.a, 101, undefined, 7], on: "a7-T1" },
  "talk delete": { ...ask(105), sent: ["deleteComment", ID.a, OWN.a, 105, "issues", 7], on: "talk" },
  resolve: { ready: half, press: () => click("res-a7-T1"), sent: ["resolveThread", ID.a, "a7-T1", OWN.a, 7], on: "a7-T1" },
  unresolve: { ready: half, press: () => click("res-a7-T2"), sent: ["unresolveThread", ID.a, "a7-T2", OWN.a, 7], on: "a7-T2" },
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
  "a new diff (Refresh)": ["here", async () => { now.head.a7 = "new"; now.diff.a7 = diffOf("+zero\n"); click("pr-refresh"); await settle(); }],
  "another reply opened": ["here", () => { click("reply-a7-T2"); view.draft.state.type("another"); }, { dropped: true }],
  "another repo, not back": ["parked", away],
  "another PR, not back": ["gone", other],
  // Another tab: its repo and PR still show behind it, so the write's text is in its boxes, but nothing of it is drawn.
  "Changes shown, not back": ["behind", toChanges],
  "another repo, then Changes shown": ["parked", async () => { await away(); await toChanges(); }],
  "Changes shown, the pane moved to another repo, then Pull requests again": ["parked", async () => { await toChanges(); await go("/r/b"); await toPRs(); await away(); }],
};
const FOUR = ["line", "talk", "reply", "talk edit"]; // the writes in every part of the table

// What a posted write changes, besides its running state.
function posted(w, name, where, { sel, dropped, retagged }, was) {
  const behind = where === "behind", here = where === "here" || behind; // behind another tab: picking that ended its typing, so the keyboard isn't moved
  const focus = behind ? {} : { keys: "view", typing: false };
  if (retagged && name === "line") return { text: "", "a.sel": null, ...focus }; // a comment's new tag stays, without its text
  if (retagged && name === "talk") return { talk: "", scrolls: was.scrolls + 1 };
  if (name === "line" && here) return { text: "", tag: null, ...(sel ? {} : { "a.sel": null, ...focus }) }; // other lines stay selected
  if (name === "line" && where === "parked") return { "a parked text": "", "a parked tag": null, "a.sel": null };
  if (name === "talk") return { ...(here && { talk: "", talkTag: null }), ...(["here", "edited"].includes(where) && { scrolls: was.scrolls + 1 }),
    ...(where === "parked" && { "a parked talk": "", "a parked talkTag": null }) };
  if (isDraft(w) && here && !dropped) return { draft: null, released: was.released + 1, ...focus };
  if (isDraft(w) && where === "parked") return { "a parked draft": null, released: was.released + 1 };
  return {};
}

// What a failed write changes: only where its error waits. One on a thread shows only there, so it's kept for its PR.
function failed(w, name, where, text = "refused") {
  const key = { line: "composeError", talk: "talkError" }[name] ?? "actError", msg = w.on ? `${w.on}: ${text}` : text;
  if (where === "parked") return { [`a parked ${key}`]: msg };
  return where !== "gone" || (w.on && w.on !== "talk") ? { [key]: msg } : {};
}

// The one message it sends, wherever the person is.
const KIND = { line: "Comment", talk: "Comment", reply: "Reply", edit: "Edit", "talk edit": "Edit", delete: "Delete", "talk delete": "Delete", resolve: "Resolve", unresolve: "Unresolve" };
const note = (name, body = "refused") => ({ title: `${KIND[name]} on a #7 may not have gone through`, body, level: "error" });

// ---- the tests ----

const threads7 = ["threads", ID.a, OWN.a, 7];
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
  return { sent: asked(0, WRITES), reads: asked(from, Object.keys(READS)), changed: changed(was, is), drawn: said.includes("refused"), notes, thrown, was };
}

for (const [change, [where, make, how = {}]] of Object.entries(CHANGES)) describe(change, () => {
  // Every write on another PR: each reads its PR by itself.
  for (const name of ["gone", "behind"].includes(where) ? Object.keys(WRITE) : FOUR) test(`${name}, started late: sent once, as it was when pressed`, async () => {
    expect((await run(WRITE[name], make, { late: true })).sent).toEqual([WRITE[name].sent]);
  });
  for (const name of FOUR) {
    const w = WRITE[name];
    test(`${name}, started at once, posted: only what was posted is cleared, its own PR is read, and there's no message`, async () => {
      const got = await run(w, make, {});
      expect({ changed: got.changed, reads: got.reads, notes: got.notes, thrown: got.thrown })
        .toEqual({ changed: { running: "", ...posted(w, name, where, how, got.was) }, reads: [threads7], notes: [], thrown: [] });
    });
    test(`${name}, started at once, failed: its text is kept, its error shows only there, and there's one message`, async () => {
      const got = await run(w, make, { fail: true });
      const drawn = ["here", "edited"].includes(where); // where its text (or its thread) is: not on another repo or PR
      expect({ changed: got.changed, reads: got.reads, drawn: got.drawn, notes: got.notes, thrown: got.thrown })
        .toEqual({ changed: { running: "", ...failed(w, name, where) }, reads: [], drawn, notes: [note(name)], thrown: [] });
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
  test(`${name}, failed while another repo shows: its text and error wait there, through a write in the other repo, and neither it nor its message is sent again by itself`, async () => {
    await press(name);
    const was = snap();
    await away();
    await answer(true);
    expect(shows()).toBe(false);
    click("res-b7-T1"); // its own write, which clears what act() showed before
    await settle();
    await answer();
    await go("/r/a");
    expect({ ...mine(snap()), sel: snap()["a.sel"], error: shows(), notes, thrown }).toEqual({ ...mine(was), sel: was["a.sel"], error: true, notes: [note(name)], thrown: [] });
    expect(asked(0, WRITES)).toEqual([WRITE[name].sent, ["resolveThread", ID.b, "b7-T1", OWN.b, 7]]);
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

for (const name of ["line", "talk"]) for (const [to, move] of [["another repo", away], ["another PR", other], ["Changes", toChanges]]) {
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

test("line, posted while Changes shows, with a newer head: its diff is read again only once Pull requests shows", async () => {
  await press("line");
  now.head.a7 = "new";
  await toChanges();
  const sent = calls.length;
  await answer();
  const diffs = (from, to) => calls.slice(from, to).filter((c) => ["viewPR", "prDiff"].includes(c.name)).map((c) => `${c.name} ${c.args[2]}`), back = calls.length;
  await toPRs();
  expect([diffs(sent, back), diffs(back), thrown]).toEqual([[], ["viewPR 7", "prDiff 7"], []]);
});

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
  "reply-send-a7-T1": [opened("reply-a7-T1"), () => asked(0, WRITES), [["reply", ID.a, OWN.a, 7, 101, "my words", "a7-T1"]]],
  "reply-cancel-a7-T1": [opened("reply-a7-T1"), () => view.draft, null],
  "edit-save-101": [opened("edit-101"), () => asked(0, WRITES), [["editComment", ID.a, OWN.a, 101, "my words", undefined, 7]]],
  "edit-cancel-101": [opened("edit-101"), () => view.draft, null],
  "res-a7-T1": [() => {}, () => asked(0, WRITES), [WRITE.resolve.sent]],
  "reply-a7-T1": [() => {}, () => told(view.draft), "reply a7-T1, no tag: "],
  "edit-101": [() => {}, () => told(view.draft), "edit a7-T1, no tag: comment 101"],
  "del-101": [() => {}, () => view.confirm, "a7-T1/101"],
  "del-yes-101": [asking, () => [view.confirm, asked(0, WRITES)], [null, [WRITE.delete.sent]]],
  "del-no-101": [asking, () => view.confirm, null],
};
const MOVES = { "another repo": away, "another PR": other, "a folder that's no repo": () => go("/none"), "no PR": () => { view.width = 500; click("pr-back"); if (view.cur.entry != null) click("pr-back"); } }; // turning narrow with lines selected shows the diff: Back to the PR first
const drawn = (id) => { draw(); return hands[id].on_click; };
const pressOld = (old) => { try { old({}, cx); } catch (e) { thrown.push(e.message); } };

const ONE_EACH = ["compose-post", "res-a7-T1"]; // a button() and a link(): each has one check, so these are enough for the last two moves
for (const [id, [ready, did, done]] of Object.entries(USES)) {
  for (const [to, move] of Object.entries(MOVES).slice(0, ONE_EACH.includes(id) ? 4 : 2)) test(`5: ${id}, drawn before ${to} showed: its click does nothing`, async () => {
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

// Another tab is another place. A button() and a link() are enough, as each asks the same thing (sameShows).
for (const id of ONE_EACH) test(`5: ${id}, drawn before Changes showed: its click does nothing`, async () => {
  USES[id][0]();
  const old = drawn(id);
  await toChanges();
  const was = snap();
  pressOld(old);
  await settle();
  expect({ sent: asked(0, WRITES), changed: changed(was, snap()), thrown }).toEqual({ sent: [], changed: {}, thrown: [] });
});

test("5: Changes' Try again, with Pull requests' PR changed behind it since it was drawn: its click still reads the changes again", async () => {
  now.noStatus = true;
  let old, before;
  await compare(async () => { await toChanges(); old = drawn("changes-retry"); before = now.statuses; }); // Compare branches opens behind Changes
  pressOld(old);
  await settle();
  expect([view.tab, view.cur.entry, now.statuses > before, thrown]).toEqual(["changes", "local", true, []]);
});

test("5: an old Resolve, then the new one at the same time: only the new one is sent", async () => {
  const old = drawn("res-a7-T1");
  await pick(2);
  pressOld(old);
  click("res-a8-T1");
  await settle();
  expect(asked(0, WRITES)).toEqual([["resolveThread", ID.a, "a8-T1", OWN.a, 8]]);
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

for (const [id, what] of [["rail-2", "PR 8"], ["rail-0", "Compare branches"]]) test(`5: ${what} in the list, drawn before Changes showed: its click does nothing, so PR 7's text stays`, async () => {
  busyWith("a7");
  const old = drawn(id);
  await toChanges();
  const was = snap();
  pressOld(old);
  await settle();
  expect({ tab: view.tab, entry: view.cur.entry, changed: changed(was, snap()), thrown }).toEqual({ tab: "changes", entry: 7, changed: {}, thrown: [] });
  expect([was.text, was.tag, was.talk, was.talkTag, was.draft]).toEqual([`${LINE}\n`, "nit", TALK, "question", "reply a7-T1, no tag: theirs"]);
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
    return { code: 0, stdout: JSON.stringify({ nameWithOwner: "own/c", full_name: "own/c", username: "ann", id: 1, path_with_namespace: "own/c", web_url: "https://gitlab.com/own/c" }), stderr: "" }; // gitlab.js keeps who's signed in, for every test after
  };
  stand.herdr.setShared("pr-review.open", { repo: "/r/c", number: 5, at: Date.now() });
  draw();
  await settle();
  const at = view.cur.name;
  await away();
  const was = snap();
  found();
  await settle();
  expect([at, changed(was, snap()), thrown]).toEqual(["c", { "c.entry": 5 }, []]);
  await go("/r/c");
  expect([view.cur.name, view.cur.entry]).toEqual(["c", 5]);
});

test("6: something else opened in a repo that doesn't show: what waits there goes with its PR, and nothing here is cleared", async () => {
  await away();
  await go("/r/a");
  busyWith("a7");
  const was = snap();
  view.open(view.repos.get("null|/r/b"), "local", cx);
  await settle();
  expect(changed(was, snap())).toEqual({ "b.entry": "local", "b.sel": null, "b parked text": "", "b parked tag": null, "b parked talk": "", "b parked talkTag": null,
    "b parked draft": null, released: was.released + 1 });
});

// ---- 7: the keyboard comes back when its box has gone ----

const look = (text = "refused") => { [hands, said] = [{}, []]; view.render(cx); return said.includes(text); }; // only what's really drawn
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

// ---- decision 1: every failed write sends one message and keeps its error, wherever the person is ----

const NONE = "No reason was given.";
const bare = (o) => Object.assign(Object.create(null), o);
const revoked = () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; };
const once = () => { let reads = 0; return { get message() { return reads++ ? null : "refused"; } }; };
// What a write can be refused with, and the text people see.
const REFUSALS = {
  "an Error": [() => new Error("refused"), "refused"],
  "an Error, its message empty": [() => new Error(""), NONE],
  "an Error, its message blank": [() => new Error(" \n"), NONE],
  "text": [() => "refused", "refused"],
  "empty text": [() => "", NONE],
  "null": [() => null, NONE],
  "undefined": [() => undefined, NONE],
  "a number": [() => 42, NONE],
  "a symbol": [() => Symbol("refused"), NONE],
  "an object": [() => ({ code: 5 }), NONE],
  "an object with no prototype": [() => bare({}), NONE],
  "one with no prototype, and a message": [() => bare({ message: "refused" }), "refused"],
  "its message a number": [() => ({ message: 42 }), NONE],
  "its message an object": [() => ({ message: bare({}) }), NONE],
  "its message a symbol": [() => ({ message: Symbol("refused") }), NONE],
  "its message throws when read": [() => ({ get message() { throw new Error("unreadable"); } }), NONE],
  "its message can only be read once": [once, "refused"],
  "nothing in it can be read": [revoked, NONE],
};
const SHOWN = (name) => (TALKS.includes(name) ? tap("talk-toggle") : null);
// Where the person is, and where the error is kept (see failed).
const PLACES = {
  "in view": ["here", SHOWN],
  "in another repo": ["parked", away],
  "on another PR": ["gone", other],
  "with the panel hidden": ["here", async (name) => { await SHOWN(name); hidden = true; look(); }],
};

// Presses the write, goes there, and refuses it: as its body starts, or later.
async function refuse(name, there, when, reason) {
  WRITE[name].ready();
  WRITE[name].press();
  const body = queue.splice(0);
  if (when === "later") { start(body); await tick(); }
  await there(name);
  const was = snap();
  if (when === "as it starts") start(body);
  calls.findLast((c) => WRITES.includes(c.name)).fail(reason);
  await settle();
  return { notes, changed: changed(was, snap()), sent: asked(0, WRITES), thrown };
}
const refusedAt = (name, where, text) => ({ notes: [note(name, text)], changed: { running: "", ...failed(WRITE[name], name, where, text) }, sent: [WRITE[name].sent], thrown: [] });

// Every kind of reason, in view, for one write of each function that sends them (post, postTalk and act). For the
// other writes and places, these kinds: each case is set up by itself, and that's slow.
const EACH = ["line", "talk", "resolve"], SOME = ["an Error", "text", "null", "its message throws when read"];
for (const [place, [where, there]] of Object.entries(PLACES)) for (const when of ["as it starts", "later"]) for (const name of ALL) {
  const every = place === "in view" && EACH.includes(name), kinds = Object.entries(REFUSALS).filter(([kind]) => every || SOME.includes(kind));
  test(`decision 1: ${name}, refused ${when} with ${every ? "each kind" : "some kinds"} of reason, ${place}: one message, and its error is kept where it was, with the same text`, async () => {
    const got = {}, want = {};
    for (const [i, [kind, [reason, text]]] of kinds.entries()) {
      if (i) await fresh(); // the first is set up already
      got[kind] = { ...await refuse(name, there, when, reason()), drawn: look(text) };
      want[kind] = { ...refusedAt(name, where, text), drawn: where === "here" };
    }
    expect(got).toEqual(want);
  });
}

const KINDS = ["line", "talk", "talk edit", "resolve"]; // one for each way an error is kept
const MORE = {
  "in a folder that's no repo": ["parked", () => go("/none"), KINDS],
  "out of the PR": ["gone", MOVES["no PR"], KINDS],
  "in another repo, and back": ["here", async () => { await away(); await go("/r/a"); }, ALL],
  "on another PR, and back": ["here", async () => { await other(); await pick(1); }, ALL],
};
for (const [place, [where, there, names]] of Object.entries(MORE)) for (const name of names) test(`decision 1: ${name}, failed, ${place}: one message, and its error is kept where it was`, async () => {
  expect(await refuse(name, there, "later", new Error("refused"))).toEqual(refusedAt(name, where));
});

for (const name of ALL) for (const breaks of ["its message", "keeping its error"]) {
  test(`decision 1: ${name}, failed, then ${breaks} throws: the message is first, the error is kept too, the throw isn't hidden, and it's no longer running`, async () => {
    await press(name);
    const did = [], from = frames;
    stand.herdr.notify = (m) => { did.push(m); if (breaks === "its message") broken(); };
    view.keepError = (...a) => { did.push("kept"); if (breaks === "keeping its error") broken(); PrReview.prototype.keepError.apply(view, a); };
    await answer(true);
    expect({ did, errors: errors().length, thrown, running: snap().running, redrawn: frames > from })
      .toEqual({ did: [note(name), "kept"], errors: breaks === "its message" ? 1 : 0, thrown: ["broke"], running: "", redrawn: true });
  });
}

for (const pair of [["line", "resolve"], ["talk", "talk edit"], ["talk", "talk delete"]]) for (const order of [pair, pair.toReversed()]) {
  test(`decision 1: ${order.join(" and then ")} fail together: one message each, and both errors are kept`, async () => {
    await press(pair[1]);
    await press(pair[0]);
    for (const name of order) await answer(true, WRITE[name].sent[0]);
    expect({ notes, errors: errors().length, thrown }).toEqual({ notes: order.map((name) => note(name)), errors: 2, thrown: [] });
  });
}

test("decision 1: a write that fails twice sends a message each time", async () => {
  half();
  const twice = [["line", "compose-post"], ["talk", "talk-post"], ["resolve", "res-a7-T1"]].flatMap((write) => [write, write]);
  for (const [, button] of twice) { click(button); await settle(); await answer(true); }
  expect({ notes, errors: errors().length, thrown }).toEqual({ notes: twice.map(([name]) => note(name)), errors: 3, thrown: [] });
});

test("decision 1: a reason whose message is inherited is read too", async () => {
  expect(await refuse("line", SHOWN, "later", Object.create({ message: "refused" }))).toEqual(refusedAt("line", "here"));
});

// Drawing can throw after this Refresh, because the file picked isn't one of the PR's. So nothing's drawn after it.
for (const name of ALL) test(`decision 1: ${name}, failed while Refresh loads, with a file picked that only a commit has: one message`, async () => {
  Object.assign(now, { commits: [{ oid: "c1", headline: "one", author: "ann", at: "2026-12-01T09:00:00Z" }], commitDiff: diffOf() + diffOf().replaceAll("x.js", "y.js") });
  click("pr-refresh");
  await settle();
  await press(name);
  await commit1();
  await tap("tree-1");
  held = "prDiff";
  await tap("pr-refresh");
  const { loading, files } = view.cur.diffs.get(7);
  await answer(true);
  expect({ loading, files: files.length, notes, running: snap().running, thrown }).toEqual({ loading: true, files: 1, notes: [note(name)], running: "", thrown: [] });
});

// ---- links: each opens its PR once, when its repo is ready ----
// The real github.js, over a gh whose repo lookups and writes wait for the test. Repos c and d are new: each has PRs 5, 6 and 7.

let lookups, posts, went, links; // went: every PR opened, in order
const answered = (x) => ({ code: 0, stdout: typeof x === "string" ? x : JSON.stringify(x), stderr: "" });
const refusal = (stderr) => ({ code: 1, stdout: "", stderr });
const nodes = (list) => ({ nodes: list });
const GH = [
  [/^pr list/, (repo) => [5, 6, 7].map((n) => pull(repo, n))],
  [/^pr view -R \S+ \d+ --json commits$/, () => ({ commits: [] })],
  [/^pr view -R \S+ (\d+)/, pull],
  [/^pr diff/, () => diffOf()],
  [/^api --hostname \S+ graphql -f query=query.*number=(\d+)$/s, (repo, n) => ({ data: { repository: { pullRequest: { headRefOid: headOf(`${repo}${n}`), body: "What it does", createdAt: "2026-12-01T09:00:00Z",
    comments: nodes([comment(FIRST[`${repo}${n}`] + 5)]), reviews: nodes([]),
    reviewThreads: nodes([1, 2].map((i) => thread(`${repo}${n}`, i)).map((th) => ({ ...th, comments: nodes(th.comments) }))) } } } })],
];
// The same PRs and comments as GitLab gives them, through the real gitlab.js: a glab whose lookups and writes wait too.
const lines = (list) => list.map((x) => JSON.stringify(x)).join("\n");
const mr = (repo, n) => ({ iid: n, title: `${repo}${n}`, state: "opened", author: { username: "ann" }, created_at: "2026-12-01T09:00:00Z", updated_at: `2026-12-01T0${9 - n}:00:00Z`,
  description: "What it does", source_branch: "h", target_branch: "main", diff_refs: { head_sha: headOf(`${repo}${n}`) } });
const glNote = (id, more) => ({ id, body: `comment ${id}`, author: { username: "ann" }, created_at: "2026-12-01T09:00:00Z", ...more });
const GL = [
  [/merge_requests\?/, (repo) => [5, 6, 7].map((n) => mr(repo, n))],
  [/merge_requests\/(\d+)\/discussions$/, (repo, n) => lines([{ id: `${repo}${n}-N`, notes: [glNote(FIRST[`${repo}${n}`] + 5)] },
    { id: `${repo}${n}-T1`, notes: [glNote(FIRST[`${repo}${n}`] + 1, { type: "DiffNote", position: { head_sha: headOf(`${repo}${n}`), new_path: "x.js", new_line: 2 } })] }])],
  [/merge_requests\/(\d+)\/versions$/, (repo, n) => ({ head_commit_sha: headOf(`${repo}${n}`), base_commit_sha: "base", start_commit_sha: "base" })],
  [/merge_requests\/\d+\/commits$/, () => ""],
  [/merge_requests\/(\d+)$/, mr],
  [/merge_requests\/\d+\/raw_diffs$/, () => diffOf()],
  [/ user$/, () => ({ username: "ann" })],
];
function glab(args, repo) {
  const asks = args.join(" "), read = GL.find(([is]) => is.test(asks));
  if (asks.startsWith("repo view")) return new Promise((ok) => lookups.push({ "fails": () => ok(refusal("timed out")), "works": () => ok(answered({ id: 1, path_with_namespace: `grp/${repo}`, web_url: `https://gitlab.com/grp/${repo}`, default_branch: "main" })) }));
  if (args[3] === "-X") return new Promise((ok) => posts.push({ to: `glab ${repo}: ${args[4]} ${args.at(-1)}`, posted: () => ok(answered({})), refused: () => ok(refusal("refused")) }));
  return answered(read[1](repo, Number(asks.match(read[0])[1])));
}
// both: the forge of origin, for a repo that has a GitHub and a GitLab remote; without it, GitHub only.
function useGh(both) {
  [lookups, posts, went, links] = [[], [], [], 0];
  const { exec } = stand.herdr, { open } = view;
  view.open = (s, entry, ...more) => { went.push(`${s.name}${entry}`); return open.call(view, s, entry, ...more); };
  stand.herdr.exec = async (cmd, args, how) => {
    const asks = noSafe(args).join(" "), repo = how.cwd?.split("/").pop();
    if (asks === "remote get-url origin") return answered(`https://${both ?? "github"}.com/own/it`);
    if (cmd === "git") return exec(cmd, args, how);
    if (cmd === "sh") return answered(`${"a".repeat(40)}  -`); // a range's line code, for GitLab
    if (cmd === "glab") return both ? glab(args, repo) : refusal("not a GitLab repository");
    if (asks.startsWith("repo view")) return new Promise((ok) => lookups.push({ "never ends": () => {}, "fails": () => ok(refusal("timed out")),
      "works": () => ok(answered({ nameWithOwner: `own/${repo}`, url: `https://github.com/own/${repo}`, defaultBranchRef: now.noDefault ? null : { name: "main" } })) }));
    const read = GH.find(([is]) => is.test(asks));
    if (read) return answered(read[1](repo, Number(asks.match(read[0])[1])));
    return new Promise((ok) => posts.push({ to: args[3] === "graphql" ? args.at(-1) : `${args[4]} ${args[5]}`, posted: () => ok(answered({})), refused: () => ok(refusal("refused")) }));
  };
}
const sendLink = (repo, number) => stand.herdr.setShared("pr-review.open", { repo: `/r/${repo}`, number, at: Date.now() + ++links });
const pressLink = (repo, number) => { sendLink(repo, number); draw(); };
const link = async (repo, number) => { pressLink(repo, number); await settle(); };
const ends = async (how, i = lookups.length - 1) => { lookups[i][how](); await settle(); };
const hideAndShow = async () => { hidden = true; draw(); hidden = false; draw(); await settle(); };
const refresh = () => tap("pr-refresh");
const again = () => tap("pr-retry");
// Holds the first git call that starts with these words, until the function this gives is called.
function holdGit(words) {
  const { exec } = stand.herdr;
  let release, found = false;
  const wait = new Promise((ok) => { release = ok; });
  stand.herdr.exec = async (...a) => {
    if (!found && noSafe(a[1]).join(" ").startsWith(words)) { found = true; await wait; }
    return exec(...a);
  };
  return async () => { release(); await settle(); };
}

// What's done, then every PR that opens, and what shows in the end (else the last one opened).
const LINKS = {
  "a new repo": [async () => { await link("c", 5); await ends("works"); }, ["c5"]],
  "a repo that's loaded": [() => link("b", 7), ["b7"]],
  "a slow lookup": [async () => { await link("c", 5); await poll(); await ends("works"); }, ["c5"]],
  "a slow lookup, by way of another repo": [async () => { await link("c", 5); await go("/r/b"); await go("/r/c"); await ends("works"); }, ["c5"]],
  "a slow lookup, which ends in another repo": [async () => { await link("c", 5); await go("/r/b"); await ends("works"); await go("/r/c"); }, ["c5"]],
  "a slow lookup, which ends while Changes shows": [async () => { await link("c", 5); await toChanges(); await ends("works"); await toPRs(); }, ["c5"]],
  "a link while Changes shows, to a repo whose lookup ends once Changes shows again": [async () => { await toChanges(); await link("c", 5); await toChanges(); await ends("works"); await toPRs(); }, ["c5"]],
  "a second link, once its repo has loaded": [async () => { await link("c", 5); await ends("works"); await link("c", 6); }, ["c5", "c6"]],
  "a second link, before its folder is read": [async () => { pressLink("c", 5); await link("c", 6); await ends("works"); }, ["c6"]],
  "a failed lookup, then Try again": [async () => { await link("c", 5); await ends("fails"); await again(); await ends("works"); }, ["c5"]],
  "a slow lookup, Refresh, then PR 7 opened before the slow one ends": [async () => { await link("c", 5); await refresh(); await ends("works"); await pick(3); await ends("works", 0); }, ["c5", "c7"]],
  "a second link, before the lookup ends": [async () => { await link("c", 5); await link("c", 6); await ends("works"); }, ["c6"]],
  "the same link twice": [async () => { await link("c", 5); await link("c", 5); await ends("works"); }, ["c5"]],
  "one link, the panel hidden and shown before the lookup ends": [async () => { await link("c", 5); await hideAndShow(); await ends("works"); }, ["c5"]],
  "a repo already loading without a link": [async () => { await go("/r/c"); await link("c", 5); await ends("works"); }, ["c5"]],
  "a failed lookup, the same link again, then Try again": [async () => { await link("c", 5); await ends("fails"); await link("c", 5); await again(); await ends("works"); }, ["c5"]],
  "a failed lookup, a second link, then Try again": [async () => { await link("c", 5); await ends("fails"); await link("c", 6); await again(); await ends("works"); }, ["c6"]],
  "two failed lookups, with Try again after each": [async () => { await link("c", 5); for (const how of ["fails", "fails"]) { await ends(how); await again(); } await ends("works"); }, ["c5"]],
  "a link while its failed repo shows, then Try again": [async () => { await go("/r/c"); await ends("fails"); await link("c", 5); await again(); await ends("works"); }, ["c5"]],
  "a link to a loaded repo while a failed one shows": [async () => { await go("/r/c"); await ends("fails"); await link("b", 7); }, ["b7"]],
  "the same link again, its PR closed since": [async () => { await link("c", 5); await ends("works"); esc(); await link("c", 5); }, ["c5", "c5"]],
  "the same link again, another PR opened since": [async () => { await link("c", 5); await ends("works"); await pick(3); await link("c", 5); }, ["c5", "c7", "c5"]],
  "two new repos, the first one's lookup ending first": [async () => { await link("c", 5); await link("d", 6); await ends("works", 0); await ends("works", 1); }, ["c5", "d6"]],
  "two new repos, the second one's lookup ending first": [async () => { await link("c", 5); await link("d", 6); await ends("works", 1); await ends("works", 0); }, ["d6", "c5"], "d6"],
  "Refresh during the first lookup, which works first": [async () => { await link("c", 5); await refresh(); await ends("works", 0); await ends("works", 1); }, ["c5"]],
  "Refresh during the first lookup, which fails first": [async () => { await link("c", 5); await refresh(); await ends("fails", 0); await ends("works", 1); }, ["c5"]],
  "Refresh during the first lookup, which fails last": [async () => { await link("c", 5); await refresh(); await ends("works", 1); await ends("fails", 0); }, ["c5"]],
  "Refresh during the first lookup, and the PR closed before that works": [async () => { await link("c", 5); await refresh(); await ends("works", 1); esc(); await ends("works", 0); }, ["c5"], "c"],
  "its folder's read dropped, then read again": [async () => { pressLink("c", 5); view.wantKey = "another"; await settle(); draw(); await settle(); await ends("works"); }, ["c5"]],
  "its folder's first read never ending, the panel hidden and shown": [async () => { holdGit("rev-parse"); await link("c", 5); await hideAndShow(); await ends("works"); }, ["c5"]],
};
const at = () => `${view.cur.name}${view.cur.entry ?? ""}`;
const troubles = () => [...view.repos.values()].flatMap((s) => [...s.diffs.values()]).flatMap((d) => [d.error, d.threadsError, d.loading && "loading"]).filter(Boolean);
for (const [what, [steps, want, shown = want.at(-1)]] of Object.entries(LINKS)) test(`link: ${what}: the latest link's PR opens once, with no error, and not again when the panel's hidden and shown`, async () => {
  useGh();
  await steps();
  const first = { went: [...went], at: at(), level: view.cur.level, troubles: troubles(), thrown };
  await hideAndShow();
  expect([first, { went, at: at() }]).toEqual([{ went: want, at: shown, level: "pr", troubles: [], thrown: [] }, { went: want, at: shown }]);
});

test("link: a second one once the forge is known, but not the default branch: its PR opens at once, and the first one's never does", async () => {
  useGh();
  now.noDefault = true;
  const named = holdGit("symbolic-ref");
  await link("c", 5);
  await ends("works");
  await link("c", 6);
  esc();
  await named();
  expect([went, at(), troubles()]).toEqual([["c6"], "c", []]);
});

test("link: Compare branches opened before either lookup ends: the first one to end uses up the link, so the other opens nothing", async () => {
  useGh();
  now.noDefault = true;
  const named = holdGit("symbolic-ref");
  await link("c", 5);
  await refresh();
  await ends("works", 0); // all but the default branch's name
  await pick(0); // the only one listed yet
  await ends("works", 1);
  esc();
  await named();
  await hideAndShow();
  expect([went, at()]).toEqual([["clocal"], "c"]);
});

test("link: Compare branches opened before the default branch is known, and another repo shows when it is: the link is used up there too, and opens nothing over it", async () => {
  useGh();
  now.noDefault = true;
  const named = holdGit("symbolic-ref");
  await link("c", 5);
  await ends("works"); // all but the default branch's name
  await pick(0);
  await go("/r/b");
  await named();
  await go("/r/c");
  await hideAndShow();
  expect([went, at(), thrown]).toEqual([["clocal"], "clocal", []]);
});

test("link: its folder can't be read at first: the link isn't used up, and its PR opens once the panel's hidden and shown", async () => {
  useGh();
  const { exec } = stand.herdr;
  let fails = true;
  stand.herdr.exec = async (...a) => (fails && a[1].includes("--show-toplevel") && a[2].cwd === "/r/c" ? refusal("unreadable") : exec(...a));
  await link("c", 5);
  const first = [view.cur.none, [...went]];
  fails = false;
  await hideAndShow();
  await ends("works");
  expect([first, went, at(), thrown]).toEqual([["This folder isn't a git repository.", []], ["c5"], "c5", []]);
});

test("link: the pane moves to another repo before the link's folder is read: that read, when it comes, changes nothing", async () => {
  useGh();
  const read = holdGit("rev-parse");
  pressLink("c", 5);
  await settle();
  await go("/r/b");
  const was = at();
  await read();
  expect([was, at(), went, view.repos.has("null|/r/c"), thrown]).toEqual(["b7", "b7", [], false, []]);
});

const NOTHING = { text: "", tag: null, talk: "", talkTag: null, reply: null };
for (const [from, move] of [["its repo shows", () => {}], ["another repo shows", away]]) for (const n of [7, 8]) {
  test(`link: PR 7 has half-written text, and ${from}: a link to PR ${n} ${n === 7 ? "keeps it" : "opens that, and clears it as before"}`, async () => {
    busyWith("a7");
    const was = mine(snap());
    await move();
    useGh();
    await link("a", n);
    expect([went, at(), mine(snap())]).toEqual([[`a${n}`], `a${n}`, n === 7 ? was : NOTHING]);
  });
}

// ---- text stays on its PR ----

const awayAndBack = async () => { await go("/r/b"); await go("/r/c"); };
const STAYS = { "the panel's hidden and shown": [hideAndShow], "another repo shows, then this one": [awayAndBack], "Refresh": [refresh], "all three": [hideAndShow, awayAndBack, refresh] }; // hidden first: another repo showing would drop the link's pin
for (const [what, changes] of Object.entries(STAYS)) test(`stays: a link opened PR 5, PR 7 was opened and written on, then ${what}: PR 7 stays open with its text`, async () => {
  useGh();
  await link("c", 5);
  await ends("works");
  await pick(3);
  busyWith("c7");
  const was = mine(snap());
  for (const change of changes) await change();
  expect([at(), mine(snap()), snap()["c.sel"]]).toEqual(["c7", was, "0,2,3"]);
});

// The review's steps: a link to PR 5 whose lookup hangs, Refresh, whose lookup works, then PR 7 opened.
async function onSeven() {
  useGh();
  await link("c", 5);
  await refresh();
  await ends("works");
  await pick(3);
}
// What opens each draft, what sends it, where that must go, and what its error is on.
const DRAFT = {
  reply: ["reply-c7-T1", "reply-send-c7-T1", "POST repos/own/c/pulls/7/comments/701/replies", "c7-T1"],
  edit: ["edit-701", "edit-save-701", "PATCH repos/own/c/pulls/comments/701", "c7-T1"],
  "talk edit": ["edit-705", "edit-save-705", "PATCH repos/own/c/issues/comments/705", "talk"],
};
function writeAll([open]) { half(); click(open); view.draft.state.type("my words"); click(`${open}-tag-nit`); }
async function sendAll([, button]) { for (const id of ["compose-post", "talk-post", button]) click(id); await settle(); }
const onPR7 = ([, , to]) => ["POST repos/own/c/pulls/7/comments", "POST repos/own/c/issues/7/comments", to];
async function answerAll(result) { posts.forEach((p) => p[result]()); await settle(); }
const onC = () => { const is = snap(); return { ...mine(is), errors: [is.composeError, is.talkError, is.actError], sel: is["c.sel"], at: at() }; };
const WHERE = { "it shows": [() => {}, () => {}], "another repo shows": [away, () => go("/r/c")], "Changes shows": [toChanges, toPRs] };

for (const [name, dr] of Object.entries(DRAFT)) for (const how of ["works", "fails", "never ends"]) for (const [where, [there, back]] of Object.entries(WHERE)) {
  const when = `the link's lookup ${how} while ${where}`, errors = ["refused", "refused", `${dr[3]}: refused`];
  test(`stays: PR 7 has text, tags, a ${name} and an error for each, then ${when}: they're all there, and go to PR 7`, async () => {
    await onSeven();
    writeAll(dr);
    const was = onC();
    await sendAll(dr);
    await answerAll("refused");
    await there();
    await ends(how, 0);
    await back();
    const is = onC();
    await sendAll(dr);
    expect([is, posts.map((p) => p.to), thrown]).toEqual([{ ...was, errors, at: "c7" }, [...onPR7(dr), ...onPR7(dr)], []]);
  });
  for (const result of ["posted", "refused"]) test(`stays: PR 7's comment, Conversation comment and ${name} are being sent, then ${when}, and they're ${result}: ${result === "posted" ? "none comes back" : "they're all there"}`, async () => {
    await onSeven();
    writeAll(dr);
    const was = onC();
    await sendAll(dr);
    await there();
    await ends(how, 0);
    await answerAll(result);
    await back();
    expect([onC(), posts.map((p) => p.to), notes.length, thrown])
      .toEqual([result === "posted" ? { ...NOTHING, errors: [null, null, null], sel: null, at: "c7" } : { ...was, errors, at: "c7" }, onPR7(dr), result === "posted" ? 0 : 3, []]);
  });
}

// What waits in a repo that doesn't show belongs to the PR open there, so it goes if another opens (an old click).
const GONE = { text: "", tag: null, composeError: null, talk: "", talkTag: null, talkError: null, draft: null, actError: null };
const waiting = () => { const is = snap(); return Object.fromEntries(Object.keys(GONE).map((k) => [k, is[`a parked ${k}`]])); };
const repoA = () => view.repos.get("null|/r/a");
const refuse1 = async (name) => { await press(name); await answer(true, WRITE[name].sent[0]); };
const OLD = {
  "branch": async () => {
    const { exec } = stand.herdr;
    stand.herdr.exec = async (...a) => (noSafe(a[1])[0] === "for-each-ref" ? answered("refs/heads/topic\t2026-12-01T09:00:00Z\n") : exec(...a));
    await tap("base-chip");
    return drawn("base-0");
  },
  "swap button": () => { view.cur.branch = "topic"; return drawn("swap-sides"); },
};
for (const [what, find] of Object.entries(OLD)) test(`stays: an old ${what}, clicked once another repo shows: Compare branches opens there without PR 7's text, and nothing here is cleared`, async () => {
  await pick(0);
  const old = await find();
  await pick(1);
  busyWith("a7");
  await away();
  const was = mine(snap());
  pressOld(old);
  await settle();
  const is = mine(snap());
  await go("/r/a");
  expect([is, at(), mine(snap()), thrown]).toEqual([was, "alocal", NOTHING, []]);
});

for (const name of DRAFTS) for (const [on, third] of [["a thread", "resolve"], ["the Conversation", "talk delete"]]) {
  test(`stays: PR 7's text, tags, ${name} and errors (the third on ${on}) wait in another repo, and PR 8 opens there: only a thread's error is left`, async () => {
    for (const write of ["line", "talk", third]) await refuse1(write);
    view.tag = view.talkTag = null; // each press takes a tag off again
    WRITE[name].ready();
    await go("/r/b");
    const a = repoA(), old = a.parked, copy = { ...old }, was = waiting(), { released: before } = snap();
    view.open(a, 8, cx);
    await settle();
    expect([Object.values(was).every(Boolean), waiting(), snap().released - before]).toEqual([true, { ...GONE, actError: third === "resolve" ? "a7-T1: refused" : null }, 1]);
    expect([a.parked === old, old, thrown]).toEqual([false, copy, []]);
  });
}

test("stays: what waits in another repo, and the same PR opens there again: nothing changes", async () => {
  for (const write of ["line", "talk", "resolve"]) await refuse1(write);
  busyWith("a7");
  await away();
  const old = repoA().parked, was = snap();
  for (const reload of [false, true]) view.open(repoA(), 7, cx, reload);
  await settle();
  expect([changed(was, snap()), repoA().parked === old]).toEqual([{}, true]);
});

test("stays: PR 8 opens in another repo, and the waiting draft's box can't be released: what waited has still gone", async () => {
  busyWith("a7");
  await away();
  repoA().parked.draft.state.release();
  expect(() => view.open(repoA(), 8, cx)).toThrow("used after its release");
  expect(waiting()).toEqual(GONE);
});

for (const name of ["line", "talk", ...DRAFTS]) for (const fail of [false, true]) {
  test(`stays: ${name} is being sent from another repo, PR 8 opens there, and it's ${fail ? "refused" : "posted"}: its text doesn't come back, and only a thread's error is kept`, async () => {
    await press(name);
    await away();
    view.open(repoA(), 8, cx);
    await settle();
    const was = snap(), error = fail && WRITE[name].on === "a7-T1" ? "a7-T1: refused" : null;
    await answer(fail);
    expect([changed(was, snap()), waiting(), notes, thrown]).toEqual([{ running: "", ...(error && { "a parked actError": error }) }, { ...GONE, actError: error }, fail ? [note(name)] : [], []]);
  });
}

// ---- forges: once a repo has one, it keeps it ----
// Repo c has a GitHub and a GitLab remote. Its first lookup is slow and Refresh's works, PR 7 is opened and written on,
// then the slow one fails on that forge and asks the other, which works.

const MR7 = "glab c: {} projects/1/merge_requests/7", glTo = (verb, rest) => `${MR7.replace("{}", verb)}/${rest}`;
const SENT_TO = {
  github: { line: "POST repos/own/c/pulls/7/comments", talk: "POST repos/own/c/issues/7/comments", reply: "POST repos/own/c/pulls/7/comments/701/replies",
    edit: "PATCH repos/own/c/pulls/comments/701", delete: "DELETE repos/own/c/pulls/comments/701", resolve: "id=c7-T1" },
  gitlab: { line: glTo("POST", "discussions"), talk: glTo("POST", "notes"), reply: glTo("POST", "discussions/c7-T1/notes"), edit: glTo("PUT", "notes/701"),
    delete: glTo("DELETE", "notes/701"), resolve: glTo("PUT", "discussions/c7-T1") },
};
// A thread's writes: what readies each, and what sends it. Then all six.
const ON_THREAD = { reply: [opened("reply-c7-T1"), "reply-send-c7-T1"], edit: [opened("edit-701"), "edit-save-701"], delete: [() => click("del-701"), "del-yes-701"], resolve: [() => {}, "res-c7-T1"] };
const SIX = { line: [half, "compose-post"], talk: [() => {}, "talk-post"], ...ON_THREAD };

for (const first of ["github", "gitlab"]) for (const whose of ["a link's", "its"]) for (const [where, [there, back]] of Object.entries(WHERE)) for (const [name, [ready, button]] of Object.entries(ON_THREAD)) {
  test(`forge: ${whose} first lookup, on ${first}, is slow and ends on the other forge while ${where}: a comment, a Conversation comment and a ${name} sent before that, and all six writes after it, go to ${first}'s PR 7, and nothing's lost`, async () => {
    useGh(first);
    if (whose === "its") await go("/r/c"); else await link("c", 5);
    await refresh();
    await ends("works");
    await pick(3);
    half();
    ready();
    const { info, api } = view.cur, was = onC();
    for (const id of ["compose-post", "talk-post", button]) click(id);
    await settle();
    await there();
    await ends("fails", 0); // so it asks the other forge
    await ends("works");
    await back();
    const kept = onC();
    await answerAll("posted");
    for (const [make, send] of Object.values(SIX)) { make(); click(send); await settle(); await answerAll("posted"); }
    const to = SENT_TO[first]; // GitLab reads a comment's version before it's sent, so the order isn't the presses'
    expect([kept, view.cur.info === info, view.cur.api === api, at(), posts.map((p) => p.to).toSorted(), thrown])
      .toEqual([was, true, true, "c7", [to.line, to.talk, to[name], ...Object.keys(SIX).map((write) => to[write])].toSorted(), []]);
  });
}

// ---- two lookups of one repo (its first, and Refresh's), their steps answered in every order ----

const FORGE = { github: await import("./github.js"), gitlab: await import("./gitlab.js") };
const PLANS = { "its first forge works": ["works"], "its first forge fails and the other works": ["fails", "works"], "both forges fail": ["fails", "fails"] };

// A link to a new repo, then Refresh. Each lookup's steps wait: its branch, each forge it asks, and the default
// branch's name when the forge gives none (named: false). Each answer says which lookup it's for. Where both wait,
// `order` says whose step is answered; past its end the first lookup's is, and the other choice is added to `more`.
// Gives the order taken, and everything that changed on a repo that had loaded or was wrong in the end.
async function twoLookups(repo, { first, named, plans }, order, more) {
  const { exec } = stand.herdr, { open } = view, waits = [[], []], asks = [0, 0], wrong = [], took = [], opened = [];
  let whose = 0, loaded = null, winner = null;
  const wait = (answer) => new Promise((ok) => { const i = whose; waits[i].push(() => ok(answer(i))); });
  const forge = (cmd, i) => {
    if (plans[i][asks[i]++] === "fails") return refusal("timed out");
    return answered(cmd === "gh" ? { nameWithOwner: `own/${repo}`, url: `https://github.com/own/${repo}`, defaultBranchRef: named ? { name: "main" } : null }
      : { id: 1, path_with_namespace: `grp/${repo}`, web_url: `https://gitlab.com/grp/${repo}`, default_branch: named ? "main" : null });
  };
  view.open = (_s, entry) => { opened.push(entry); };
  stand.herdr.exec = (cmd, args, how) => {
    const ask = noSafe(args).join(" ");
    if (ask === "branch --show-current") return wait((i) => answered(`branch-${i}\n`));
    if (ask === "remote get-url origin") return answered(`https://${first}.com/own/it`);
    if (ask.startsWith("symbolic-ref")) return wait((i) => answered(`origin/main-${i}\n`));
    if (ask.startsWith("repo view")) return wait((i) => forge(cmd, i));
    return cmd === "git" ? exec(cmd, args, how) : answered([]);
  };
  pressLink(repo, 5);
  await settle(); // the first lookup's branch waits
  whose = 1;
  view.refresh(cx);
  await settle(); // and Refresh's
  const s = view.cur;
  for (let step = 0; waits[0].length || waits[1].length; step++) {
    const both = waits[0].length && waits[1].length;
    whose = both ? order[step] ?? 0 : waits[0].length ? 0 : 1;
    if (both && step >= order.length) more.push([...took, 1]);
    took.push(whose);
    waits[whose].shift()();
    await settle();
    const is = { info: s.info, api: s.api, branch: s.branch, "default branch": s.info?.defaultBranch, error: s.error };
    if (loaded) wrong.push(...Object.keys(is).filter((k) => is[k] !== loaded[k] && !(k === "default branch" && loaded[k] == null)).map((k) => `at step ${step + 1}, its ${k} changed`));
    else if (s.info) winner = whose;
    if (s.info) loaded = is;
  }
  const on = winner != null && (plans[winner].length === 1) === (first === "github") ? "github" : "gitlab";
  const end = { loading: s.loading, api: s.api === FORGE[on], nwo: s.info?.nwo, branch: winner == null ? /^branch-\d$/.test(s.branch) : s.branch, main: s.info?.defaultBranch?.replace(/-\d$/, ""), error: winner == null && s.error, opened };
  const want = winner == null ? { loading: false, api: false, nwo: undefined, branch: true, main: undefined, error: "timed out", opened: [] }
    : { loading: false, api: true, nwo: `${on === "github" ? "own" : "grp"}/${repo}`, branch: `branch-${winner}`, main: "main", error: false, opened: [5] };
  if (!Bun.deepEquals(end, want)) wrong.push(`in the end: ${JSON.stringify(end)}`);
  if (thrown.length) wrong.push(`thrown: ${thrown.splice(0).join()}`);
  Object.assign(stand.herdr, { exec });
  view.open = open;
  return { took, wrong };
}

test("two lookups, their steps answered in every order: the repo keeps the forge, branch and default branch of the first that works, nothing later sets an error or leaves it loading, and its link opens once", async () => {
  useGh();
  const wrong = [];
  let runs = 0;
  for (const first of ["github", "gitlab"]) for (const named of [true, false]) for (const [one, a] of Object.entries(PLANS)) for (const [two, b] of Object.entries(PLANS)) {
    for (const todo = [[]]; todo.length;) {
      const got = await twoLookups(`x${runs++}`, { first, named, plans: [a, b] }, todo.pop(), todo);
      if (got.wrong.length) wrong.push(`${first} first${named ? "" : ", which gives no default branch"}. The first lookup: ${one}. Refresh's: ${two}. Steps answered: ${got.took.map((i) => ["first", "Refresh's"][i]).join(", ")}. ${got.wrong.join("; ")}`);
    }
  }
  expect([wrong.slice(0, 4), wrong.length, runs]).toEqual([[], 0, 896]);
});

test("two lookups whose last steps end in one tick, the one that works answered first: the later one's failure sets no error on the loaded repo", async () => {
  useGh("github");
  pressLink("same-tick", 5);
  await settle();
  view.refresh(cx);
  await settle();
  const [first, second] = lookups.slice(0, 2); // each asks gh first
  first.fails();
  second.fails();
  await settle();
  const [glabFirst, glabSecond] = lookups.slice(2, 4); // then glab
  glabFirst.works();
  glabSecond.fails();
  await settle();
  const s = view.cur;
  expect([lookups.length, Boolean(s.info), s.error ?? null, s.loading, thrown.splice(0)]).toEqual([4, true, null, false, []]);
});

// ---- a lookup that fails in any way ends with its error and Try again ----

const REMOTE = "No GitHub or GitLab remote for this repository.";
test("a lookup refused with nothing, text, or an error with no message: its reason shows with Try again, which works", async () => {
  useGh();
  const { exec } = stand.herdr, got = {}, want = {};
  let refused;
  stand.herdr.exec = async (cmd, args, how) => { if (refused && cmd !== "git" && args[0] === "repo") throw refused[0]; return exec(cmd, args, how); };
  const KINDS = { "null": [null, NONE], "undefined": [undefined, NONE], "text": ["offline", "offline"], "text about its remote": ["no git remotes found", REMOTE],
    "an Error": [new Error("timed out"), "timed out"], "an Error about its remote": [new Error("none of the git remotes point to a known host"), REMOTE], "an Error with no message": [new Error(""), NONE] };
  for (const [i, [kind, [value, text]]] of Object.entries(KINDS).entries()) { // each in a new repo
    refused = [value];
    await go(`/r/e${i}`);
    const shows = look(text), retry = Boolean(hands["pr-retry"]), { loading } = view.cur, before = lookups.length;
    refused = null;
    hands["pr-retry"]?.on_click({}, cx);
    await settle();
    if (lookups.length > before) await ends("works"); // Try again's lookup
    got[kind] = { shows, retry, loading, loaded: Boolean(view.cur.info), thrown: thrown.splice(0) };
    want[kind] = { shows: true, retry: true, loading: false, loaded: true, thrown: [] };
  }
  expect(got).toEqual(want);
});

test("link: in a narrow panel that shows the list, a link to a PR in a repo that's loaded shows that PR", async () => {
  useGh();
  view.width = 500;
  await tap("pr-back");
  const was = [at(), view.cur.level];
  await link("a", 8);
  expect([was, went, at(), view.cur.level]).toEqual([["a", "list"], ["a8"], "a8", "pr"]);
});

for (const [where, to] of [["its repo shows", []], ["another repo shows", ["/r/b", "/r/c"]]]) {
  test(`link: in a narrow panel, Compare branches opened and left before the default branch is known, and it is while ${where}: the waiting link's PR shows`, async () => {
    useGh();
    now.noDefault = true;
    const named = holdGit("symbolic-ref");
    await link("c", 5);
    view.width = 500;
    await ends("works");
    await tap("rail-0");
    await tap("pr-back");
    if (to.length) await go(to[0]);
    await named();
    if (to.length) await go(to[1]);
    expect([went, at(), view.cur.level, thrown]).toEqual([["clocal", "c5"], "c5", "pr", []]);
  });
}

// ---- a link's request: the panel clears it as soon as it's taken ----
// The panel shows a's PR 7. One link is to a's PR 8, the next to b's PR 7.

const WINDOW = { placed: true, overlay: "w1" };
const request = () => saved["pr-review.open"]?.at(-1)?.value ?? null; // what's really there, whatever a copy sees yet
// Time passes: every sleep that's due ends, and all that follows.
async function later(ms) {
  clock += ms;
  const due = naps.filter((nap) => nap.due <= clock);
  naps = naps.filter((nap) => nap.due > clock);
  due.forEach((nap) => nap.ok());
  await settle();
}
// Enough draws for shared() to catch up, and what each draw starts runs before the next: of every copy, or of the panel alone.
const redraw = async () => { for (let i = 0; i <= lag; i++) { draw(); copies.forEach((other) => other.render(cx)); await settle(); } };
const alone = async () => { for (let i = 0; i <= lag; i++) { draw(); await settle(); } };
const taken = () => { for (let i = 0; i <= lag; i++) draw(); }; // the panel alone again, and nothing it starts has run
// A link that only the panel takes. It's drawn again until it sees its own clearing.
const linkTo = async (repo, number) => { sendLink(repo, number); await alone(); await alone(); };
// Another copy of the view, with the same repos loaded: a second panel, or the window. Its own opens are in its went.
function copy(as = { panel: true }) {
  const { props } = stand.herdr;
  stand.herdr.props = () => as;
  const other = counted(new PrReview());
  other.init({}, cx);
  stand.herdr.props = props;
  const { open } = other;
  Object.assign(other, { width: 1400, went: [], open: (s, entry, ...more) => { other.went.push(`${s.name}${entry}`); return open.call(other, s, entry, ...more); } });
  for (const [key, s] of view.repos) other.repos.set(key, { ...s, diffs: new Map(), entry: null, parked: null, sel: null });
  copies.push(other);
  return other;
}
// Where a copy is, and how often it opened that PR.
const has = (v, pr) => ({ at: `${v.cur.name}${v.cur.entry ?? ""}`, opened: v.went.filter((x) => x === pr).length });
const ONCE = (pr) => ({ at: pr, opened: 1 });
// What's pressed, typed and read is another copy's, until the steps are done.
async function inCopy(other, steps) {
  const panel = view;
  view = other;
  try { return await steps(); } finally { view = panel; }
}
// A copy that's open already, with half-written text on a's PR 7. It's drawn 16 ms after the panel has taken a link
// and cleared it. Gives what's left of the request then, and that copy's text if all of it is as it was.
const drawnAfter = (as, repo, number) => async () => {
  const other = copy(as);
  await redraw();
  const was = await inCopy(other, async () => { await pick(1); busyWith("a7"); return mine(snap()); });
  await linkTo(repo, number);
  const left = request();
  await later(16);
  await redraw();
  return [left, has(view, `${repo}${number}`), has(other, "a7"), Bun.deepEquals(await inCopy(other, () => mine(snap())), was) && was.talk];
};
const KEPT = (pr) => [null, ONCE(pr), ONCE("a7"), TALK];

// What's done, and what's seen: the same whether shared() is up to date or 5 draws behind, and whichever of a draw's
// bodies starts first.
const REQUESTS = {
  "a window with half-written text on PR 7, drawn after the panel takes a link to PR 8: the request has gone, and it keeps its PR and text": [drawnAfter(WINDOW, "a", 8), KEPT("a8")],
  "a window with half-written text on PR 7, drawn after the panel takes a link to another repo: the request has gone, and it keeps its PR and text": [drawnAfter(WINDOW, "b", 7), KEPT("b7")],
  "a second panel with half-written text on PR 7, drawn after the first takes a link to PR 8: the request has gone, and it keeps its PR and text": [drawnAfter({ panel: true }, "a", 8), KEPT("a8")],
  "a second panel with half-written text on PR 7, drawn after the first takes a link to another repo: the request has gone, and it keeps its PR and text": [drawnAfter({ panel: true }, "b", 7), KEPT("b7")],
  "a second panel drawn in the same pass as the first: the link's PR opens once in each, and a third one opened after doesn't take it": [async () => {
    const second = copy();
    await redraw();
    sendLink("a", 8);
    await redraw();
    const both = [has(view, "a8"), has(second, "a8")];
    await redraw();
    const third = copy();
    await redraw();
    return [both, request(), has(view, "a8"), has(second, "a8"), third.went];
  }, [[ONCE("a8"), ONCE("a8")], null, ONCE("a8"), ONCE("a8"), []]],
  "a panel reloaded, and a window opened, once the link is taken: neither opens its PR": [async () => {
    await linkTo("a", 8);
    await later(16);
    const [panel, win] = [copy(), copy(WINDOW)];
    await redraw();
    return [panel.went, win.went, has(view, "a8"), request()];
  }, [[], [], ONCE("a8"), null]],
  "a link while the panel's hidden, with a window open: the window opens its PR and leaves the request, and the panel opens it when it's shown": [async () => {
    const win = copy(WINDOW);
    await redraw();
    hidden = true;
    sendLink("a", 8);
    await redraw();
    const then = [has(win, "a8"), went.length, request()?.number];
    hidden = false;
    await alone();
    return [then, has(view, "a8"), request()];
  }, [[ONCE("a8"), 0, 8], ONCE("a8"), null]],
  "Open in window in the link's second, PR 7 opened and written on since, then the panel hidden and shown within three draws: PR 7 and its text stay, and the window opens it": [async () => {
    await linkTo("a", 8);
    await pick(1);
    busyWith("a7");
    const was = mine(snap());
    await later(500);
    view.popOut();
    const win = copy(WINDOW);
    view.render(cx);
    hidden = true;
    view.render(cx);
    hidden = false;
    view.render(cx);
    await settle();
    await redraw();
    await redraw();
    return [at(), Bun.deepEquals(mine(snap()), was) && was.talk, request()?.number, has(win, "a7")];
  }, ["a7", TALK, 7, ONCE("a7")]],
  "Open in window within a second of a link, with text on its PR: what the window is sent stays, and so does the text": [async () => {
    await linkTo("a", 8);
    view.talkBox.type(TALK);
    await later(500);
    view.popOut();
    const win = copy(WINDOW);
    await redraw();
    await later(500);
    await redraw();
    return [request()?.number, win.cur.entry, [...new Set(win.went)], at(), view.talkBox.value()];
  }, [8, 8, ["a8"], "a8", TALK]],
  "the clock set back a second, ten seconds and an hour between links: each one's PR still opens, and each is cleared as it's taken": [async () => {
    await linkTo("a", 8);
    const left = [request()];
    for (const [back, repo, number] of [[1000, "b", 7], [10000, "a", 8], [3600000, "b", 7]]) {
      clock -= back;
      await linkTo(repo, number);
      left.push(request());
    }
    return [[...went], left];
  }, [["a8", "b7", "a8", "b7"], [null, null, null, null]]],
  "a second link before the panel's drawn: only its PR opens, and it's cleared as it's taken": [async () => {
    sendLink("a", 8);
    sendLink("b", 7);
    await alone();
    return [has(view, "b7"), went.includes("a8"), request()];
  }, [ONCE("b7"), false, null]],
  "a second link once the first is cleared: each PR opens once, and each is cleared as it's taken": [async () => {
    await linkTo("a", 8);
    const first = [has(view, "a8"), request()];
    await later(500);
    await linkTo("b", 7);
    return [first, has(view, "b7"), has(view, "a8").opened, request()];
  }, [[ONCE("a8"), null], ONCE("b7"), 1, null]],
  "the same link pressed again, with text on its PR: the text stays, and the second request is cleared as it's taken": [async () => {
    await linkTo("a", 8);
    view.talkBox.type(TALK);
    await later(500);
    await linkTo("a", 8);
    return [request(), at(), view.talkBox.value()];
  }, [null, "a8", TALK]],
  "Open in window from Changes, with half-written text on PR 7 behind it: the window opens on Changes, its PR 7 opens once, when Pull requests is picked there, and the panel's text stays": [async () => {
    busyWith("a7");
    const was = mine(snap());
    await toChanges();
    view.popOut();
    const win = copy({ ...WINDOW, tab: "changes" });
    await redraw();
    const first = [win.tab, [...win.went]];
    await inCopy(win, toPRs);
    await redraw();
    return [first, has(win, "a7"), view.tab, Bun.deepEquals(mine(snap()), was) && was.talk];
  }, [["changes", []], ONCE("a7"), "changes", TALK]],
  // The three below are what's left of the old clearing: it doesn't look at what it clears.
  "a known limit: a second link once the first is taken, before its clearing has started, is cleared with it, and its PR never opens": [async () => {
    sendLink("a", 8);
    taken();
    sendLink("b", 7);
    await settle();
    await redraw();
    return [request(), at(), went.includes("b7")];
  }, [null, "a8", false]],
  "a known limit: the same while the panel's hidden: the second link's PR doesn't open when the panel shows": [async () => {
    sendLink("a", 8);
    taken();
    hidden = true;
    draw();
    sendLink("b", 7);
    await settle();
    hidden = false;
    await redraw();
    return [request(), at(), went.includes("b7")];
  }, [null, "a8", false]],
  "a known limit: Open in window once a link is taken, before its clearing has started: PR 7, which the window is sent, is cleared too, and never opens there": [async () => {
    sendLink("a", 8);
    taken();
    view.popOut();
    const win = copy(WINDOW);
    await settle();
    await redraw();
    return [request(), win.went.includes("a7")];
  }, [null, false]],
};
const EVERY = [[0, false], [0, true], [5, false], [5, true]]; // how far shared() is behind, and whether a draw's bodies start last first
for (const [what, [steps, want]] of Object.entries(REQUESTS)) test(`request: ${what}`, async () => {
  const got = [];
  for (const [i, [behind, lastFirst]] of EVERY.entries()) {
    if (i) await fresh(); // the first is set up already
    [lag, backwards] = [behind, lastFirst];
    useGh();
    view.went = went;
    got.push([...await steps(), thrown]);
  }
  expect(got).toEqual(EVERY.map(() => [...want, []]));
});

