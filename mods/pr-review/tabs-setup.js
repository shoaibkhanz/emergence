// What the tabs' tests share (tabs.test.js, tabs-header.test.js), on top of Changes' own (changes-setup.js): GitHub's
// answers too, whole draws, several copies, and shared() behind. Not a test.
import { setSystemTime } from "bun:test";
import { stand } from "../stand-ins.js";
import { READ } from "./git-read.js";
import { w, view, cx, ok, failed, kindOf, start, settle, end as endChanges } from "./changes-setup.js";
import { byId, calls, inside, tick, val, words } from "../sidebar-setup.js";
const { InputState, TextareaState, ScrollHandle, VirtualListScrollHandle } = await import("gpui-base");
const { default: PrReview } = await import("./main.js");

export const pr = (number, title) => ({ number, title, state: "OPEN", isDraft: false, author: { login: "ann" }, additions: 1, deletions: 0,
  updatedAt: "2026-12-01T11:00:00Z", headRefName: `feat/${number}`, baseRefName: "main", headRefOid: "head" });
// Long and wide, so it scrolls both ways.
const file = (path) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,60 @@\n${`+${"long ".repeat(60)}\n`.repeat(60)}`;
const GH = {
  "repo view": { nameWithOwner: "a/b", defaultBranchRef: { name: "main" } }, "pr list": [pr(7, "Fix the tax"), pr(8, "Add a search")],
  "pr view 7": pr(7, "Fix the tax"), "pr view 8": pr(8, "Add a search"), "pr view 7 --json commits": { commits: [] }, "pr view 8 --json commits": { commits: [] },
  "pr diff": file("a.js") + file("b.js"),
  "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: "2026-12-01T10:00:00Z", author: { login: "ann" },
    comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] } } } } },
};
export const ONE_COMMIT = { "pr view 7 --json commits": { commits: [{ oid: "1234567", messageHeadline: "One", authors: [], committedDate: "2026-12-01T10:00:00Z" }] } };

// What each forge command answers (the longest start counts), then Git. An Error fails it. It takes a tick (drawingCx).
async function answer(args, options) {
  await tick();
  const line = args.join(" "), key = Object.keys(w.gh).filter((k) => line.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (key) { const a = await w.gh[key]; return a instanceof Error ? failed(a.message, 1) : ok(typeof a === "string" ? a : JSON.stringify(a)); }
  if (line.startsWith("branch ")) return ok("main\n");
  if (line.startsWith("remote ")) return ok("git@github.com:a/b.git\n");
  return kindOf(args) ? w.git[kindOf(args)]({ args, ...options }) : failed("no answer");
}

// sent: each run(). opened, closed: overlays. seen: what shared() answers from (null: the values as they are now).
export const did = { sent: [], opened: [], closed: [], seen: null };
export const frame = () => { did.seen = { ...w.saved }; };

// The first copy, drawn. behind: shared() answers as it was at the last frame(), as it can in Herdr.
export async function go({ saved = {}, gh = {}, behind = false, ...more } = {}) {
  Object.assign(did, { sent: [], opened: [], closed: [], seen: null });
  await start({ saved: { ...saved }, gh: { ...GH, ...gh }, exec: answer, ...more });
  const { sleep } = cx;
  cx.sleep = async (ms) => { await tick(); return sleep(ms); };
  Object.assign(stand.herdr, { run: (...a) => { did.sent.push(a); }, openOverlay: (o) => { did.opened.push(o); return "o2"; },
    closeOverlay: (id) => { did.closed.push(id); }, shared: (k) => (did.seen ?? w.saved)[k] });
  if (behind) frame();
  await show();
}

// As in Herdr, notify() throws in a draw, or in a task it starts until that task's first real wait. Commands and sleeps
// take a tick here, so they're real waits. An await that's over sooner isn't. spawn's own timer is set before any of the task's.
// Each one refused is kept too, in case the code catches it: end() fails the test for it.
const refused = [];
const refuse = (error) => { refused.push(error); throw error; };
const drawingCx = (over) => Object.assign(Object.create(cx), {
  notify: () => (over() ? cx.notify() : refuse(new Error("notify() while drawing"))),
  spawn: (f) => {
    let waited = over();
    setTimeout(() => { waited = true; }, 0);
    const task = f(drawingCx(() => waited));
    task?.catch?.((e) => { if (!refused.includes(e)) throw e; }); // else bun stops the test there, and what's left of it runs in the next one
    return task;
  },
});
// For afterEach, instead of Changes' own.
export function end() {
  const [first] = refused.splice(0);
  endChanges();
  if (first) throw first;
}

// Nor can drawing make a text box or a scroll handle.
export function draw(v = view) {
  const kinds = [InputState, TextareaState, ScrollHandle, VirtualListScrollHandle], makes = kinds.map((kind) => kind.new);
  kinds.forEach((kind) => { kind.new = () => { throw new Error("made while drawing: make it in init()"); }; });
  try { return v.render(drawingCx(() => false)); } finally { kinds.forEach((kind, i) => { kind.new = makes[i]; }); }
}
export const show = async (v = view) => { for (let i = 0; i < 2; i++) { draw(v); await settle(); } };

// Another copy: a panel's, or a window's with the props it was opened with.
export async function copy(props, { width = 1200, drawn = true } = {}) {
  const v = Object.create(PrReview.prototype), was = stand.herdr.props;
  stand.herdr.props = () => props;
  v.init({}, cx);
  stand.herdr.props = was;
  Object.assign(v, { width, zoom: 1 });
  if (drawn) await show(v);
  return v;
}

export const press = async (id, v = view) => { val(byId(draw(v), id), "on_click")({ modifiers: {} }, cx); await show(v); };
export const pick = (tab, v = view) => press(`git-tab-${tab}`, v);
export const pickFile = async (path) => { val(byId(draw(), "changes-files"), "on_item_click")(path, cx); await show(); }; // in Changes
export const ask = (tab, more) => { w.saved["git.tab"] = { tab, at: Date.now(), ...more }; };
export const link = (number, more) => { w.saved["pr-review.open"] = { repo: "/r/shop", machine: null, number, at: Date.now(), ...more }; };
export const later = async (ms, v = view) => {
  for (let t = 1000; t <= ms; t += 1000) {
    setSystemTime(Date.now() + 1000);
    cx.every(1000);
    if (t % 5000 === 0) { cx.every(5000); await settle(); }
  }
  await show(v);
};

// A key as Herdr sends it; whether it was stopped.
export function key(k, modifiers = {}) {
  let stopped = false;
  const pressed = Object.assign(Object.create(cx), { stop_propagation: () => { stopped = true; } });
  calls(byId(draw(), "pr-review"), "on_key_down").at(-1)[1]({ key: k, keystroke: k, modifiers }, pressed);
  return stopped;
}

export const says = (v = view) => words(draw(v));
export const header = (v = view) => inside(byId(draw(v), "pr-review"))[0];
// What's been asked since the nth command: of the forge, and by Changes.
export const forge = (n = 0) => w.runs.slice(n).map((r) => r.args.join(" ")).filter((line) => Object.keys(GH).some((k) => line.startsWith(k)));
export const ours = (n = 0) => w.runs.slice(n).filter((r) => r.args[0] === READ[0]);
