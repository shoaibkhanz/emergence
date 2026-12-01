// What Changes' tests share (changes-view.test.js, changes-git.test.js): PR review through its real init(), with
// stand-ins for Herdr's modules (mods/stand-ins.js), what Herdr and Git answer, and how to use what's drawn. Not a test.
import { setSystemTime } from "bun:test";
import { stand, colors, initCx, textBox } from "../stand-ins.js";
import { byId, inside, tick, val, words } from "../sidebar-setup.js";
import { READ } from "./git-read.js";
const { InputState, TextareaState } = await import("gpui-base");
const { default: PrReview } = await import("./main.js");

export const NOW = Date.parse("2026-12-01T12:00:00Z");
export const STATUS = [...READ, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames"];
export const WORKTREES = [...READ, "worktree", "list", "--porcelain"];
export const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" }), failed = (stderr, code = 128) => ({ code, stdout: "", stderr });
export const kindOf = (args) => args.find((a) => ["status", "diff", "worktree", "rev-parse"].includes(a));
export const listed = (...files) => ["# branch.oid abc", "# branch.head main", ...files.map(([xy, path]) =>
  (xy === "?" ? `? ${path}` : xy === "U" ? `u UU N... 1 1 1 1 a a a ${path}` : `1 ${xy} N... 1 1 1 a a ${path}`)), ""].join("\0");
export const patch = (path, ...lines) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,${lines.length} @@\n${lines.map((l) => `+${l}\n`).join("")}`;
export const FILES = [[".M", "a.js"], [".M", "lib/b.js"], ["?", "new.js"]];
export const TREES = [["/r/shop", "main"], ["/r/shop/.claude/worktrees/tax", "feat/tax"], ["/r/shop-2", null], ["/r/gone", "old", "prunable gone"], ["/r/bare.git", null, "bare"]]
  .map(([path, branch, more]) => [`worktree ${path}`, branch ? `branch refs/heads/${branch}` : "detached", more].filter(Boolean).join("\n")).join("\n\n");

// What Herdr answers, and what it's asked. git: what each kind of command answers. As in Herdr, a command or a watch
// started before the copy's first frame (framed) never answers. That frame comes once the code that made the copy is done.
// holds: how long the sleeps are that wait for wake(), besides 150 ms.
export let w, view, cx, real;
export const ran = (kind) => w.runs.filter((r) => kindOf(r.args) === kind);
export async function start({ width = 1200, ...more } = {}) {
  w = { cwd: "/r/shop", space: "s1", saved: {}, body: "prs", hidden: false, visible: true, agents: [], panes: [], runs: [], watches: [], sleeps: [], holds: [], framed: false, exec: null, ...more };
  const world = w;
  setTimeout(() => { world.framed = true; }, 0);
  w.git = { "rev-parse": ({ cwd }) => ok(`${/^\/r\/[^/]+(\/\.claude\/worktrees\/[^/]+)?/.exec(cwd)[0]}\n`), status: () => ok(listed(...FILES)),
    worktree: () => ok(TREES), diff: ({ args }) => ok(patch(args.at(-1), "x")), ...more.git };
  cx = Object.assign(initCx(), { stop_propagation() {}, sleep: (ms) => new Promise((wake) => (ms === 16 && !w.holds.includes(16) ? setTimeout(wake, 0) : w.sleeps.push({ ms, wake }))) });
  stand.herdr = {
    props: () => (w.window ? { placed: true, overlay: "o1" } : { panel: true }), shared: (k) => w.saved[k], setShared: (k, v) => { w.saved[k] = v; },
    layout: () => ({ id: "root", children: [{ id: "panel", ...(w.hidden && { hidden: true }), children: [{ id: "panel-body", active: w.body }] }] }),
    focused: () => w.cwd && { cwd: w.cwd, space: w.space }, spaces: () => [{ id: "s1", machine: null }, { id: "far", machine: "box" }],
    panes: () => w.panes, agents: () => w.agents, theme: () => colors, settings: () => ({ zoom: 1 }), window: () => ({ visible: w.visible }),
    nextCommand: () => new Promise(() => {}), run() {}, openOverlay: () => "o2", closeOverlay() {},
    watchFolder: (path) => { let done; const { framed } = w, watch = new Promise((r) => { done = framed ? r : () => {}; }); w.watches.push(Object.assign(watch, { path, live: true, end: (v) => { watch.live = false; done(v); }, cancel: () => watch.end([]) })); return watch; },
    exec: async (_program, args, options) => { w.runs.push({ args, ...options }); if (!w.framed) await new Promise(() => {}); return w.exec ? w.exec(args, options) : w.git[kindOf(args)]({ args, ...options }); },
  };
  view = Object.create(PrReview.prototype);
  view.init({}, cx);
  Object.assign(view, { width, zoom: 1 });
}
export const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
export const draw = () => view.drawChanges(colors, cx);
export async function open(options) { await start(options); view.showChanges(true, cx); draw(); await settle(); }
export const c = () => view.changesPane, d = () => c().cur.diffs.get("changes"), picked = () => d().files[d().fi];
export async function click(id, e = {}) { val(byId(draw(), id), "on_click")(e, cx); draw(); await settle(); }
export async function pick(path) { val(byId(draw(), "changes-files"), "on_item_click")(path, cx); draw(); await settle(); }
export async function key(k, more = {}) { const used = view.changesKey({ key: k, keystroke: k, modifiers: {}, ...more }, cx); draw(); await settle(); return used; }
export async function wake(ms) { w.sleeps.splice(0).forEach((s) => (s.ms === ms ? s.wake() : w.sleeps.push(s))); await settle(); }
export async function changed() { w.watches.findLast((x) => x.live).end(["/r/shop/a.js"]); await settle(); }
export const later = async (ms) => { setSystemTime(Date.now() + ms); cx.every(1000); await settle(); };
export const says = () => words(draw());
export const rowsOf = () => inside(byId(draw(), "changes-files")).map((row) => words(row));
export const hold = () => { let answer; const p = new Promise((r) => { answer = r; }); return Object.assign(p, { answer }); };

// For each test file's beforeEach and afterEach.
export function begin() {
  real = { window: globalThis.window, input: InputState.new, textarea: TextareaState.new };
  globalThis.window = { viewport_size: () => ({ width: 2000, height: 1000 }) }; // GPUI's
  setSystemTime(NOW);
  InputState.new = TextareaState.new = () => Object.assign(textBox(cx ?? initCx()), { release() {}, set_selected_range() {} });
}
export function end() { setSystemTime(); globalThis.window = real.window; InputState.new = real.input; TextareaState.new = real.textarea; }
