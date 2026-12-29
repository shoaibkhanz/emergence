// What Changes' tests share (changes-view.test.js, changes-read.test.js, changes-git.test.js): PR review through its real
// init(), with stand-ins for Herdr's modules (mods/stand-ins.js), what Herdr and Git answer (or real Git, realGit), and
// how to use what's drawn. Not a test.
import { setSystemTime } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, realpathSync, readdirSync, readFileSync, lstatSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stand, colors, initCx, textBox, paintPath } from "../stand-ins.js";
import { byId, inside, tick, val, words } from "../sidebar-setup.js";
import { READ } from "./git-read.js";
const { InputState, TextareaState } = await import("gpui-base");
const { default: PrReview } = await import("./main.js");
const { fileTree } = await import("./file-list.js");

export const NOW = Date.parse("2026-12-01T12:00:00Z");
export const STATUS = [...READ, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames"];
export const WORKTREES = [...READ, "worktree", "list", "--porcelain"];
export const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" }), failed = (stderr, code = 128) => ({ code, stdout: "", stderr });
// "count": how many files another worktree has changed.
export const kindOf = (args) => (args.includes("status") && !args.includes("--branch") ? "count" : args.find((a) => ["status", "diff", "worktree", "rev-parse"].includes(a)));
export const listed = (...files) => ["# branch.oid abc", "# branch.head main", ...files.map(([xy, path]) =>
  (xy === "?" ? `? ${path}` : xy === "U" ? `u UU N... 1 1 1 1 a a a ${path}` : `1 ${xy} N... 1 1 1 a a ${path}`)), ""].join("\0");
export const patch = (path, ...lines) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,${lines.length} @@\n${lines.map((l) => `+${l}\n`).join("")}`;
export const FILES = [[".M", "a.js"], [".M", "lib/b.js"], ["?", "new.js"]];
export const TREES = [["/r/shop", "main"], ["/r/shop/.claude/worktrees/tax", "feat/tax"], ["/r/shop-2", null], ["/r/gone", "old", "prunable gone"], ["/r/bare.git", null, "bare"]]
  .map(([path, branch, more]) => [`worktree ${path}`, branch ? `branch refs/heads/${branch}` : "detached", more].filter(Boolean).join("\n")).join("\n\n");

// What Herdr answers, and what it's asked. git: what each kind of command answers. As in Herdr, a command or a watch
// started before the copy's first frame (framed) never answers. That frame comes once the code that made the copy is done.
// holds: how long the sleeps are that wait for wake(), besides those over 16 ms. late: a list to keep tasks in, to start later.
// over: the test has ended (end()). As in Herdr once a copy is closed, its commands and sleeps never answer: every copy
// reaches the one stand.herdr, so a read still running would go on in the next test's world.
export let w, view, cx, real;
const never = () => new Promise(() => {});
export const ran = (kind) => w.runs.filter((r) => kindOf(r.args) === kind);
export async function start({ width = 1200, ...more } = {}) {
  w = { cwd: "/r/shop", space: "s1", saved: {}, body: "prs", hidden: false, visible: true, agents: [], panes: [], runs: [], watches: [], sleeps: [], holds: [], framed: false, over: false, exec: null, ...more };
  const world = w;
  setTimeout(() => { world.framed = true; }, 0);
  w.git = { "rev-parse": ({ cwd }) => ok(`${/^\/r\/[^/]+(\/\.claude\/worktrees\/[^/]+)?/.exec(cwd)[0]}\n`), status: () => ok(listed(...FILES)),
    worktree: () => ok(TREES), count: () => ok(""), diff: ({ args }) => ok(patch(args.at(-1), "x")), ...more.git };
  cx = Object.assign(initCx(), { stop_propagation() {}, spawn: (task) => (w.late ? void w.late.push(() => task(cx)) : task(cx)), sleep: (ms) => new Promise((wake) => ([0, 16].includes(ms) && !world.holds.includes(ms) ? setTimeout(() => world.over || wake(), 0) : world.sleeps.push({ ms, wake }))) });
  stand.herdr = {
    props: () => (w.window ? { placed: true, overlay: "o1" } : { panel: true }), shared: (k) => w.saved[k], setShared: (k, v) => { w.saved[k] = v; },
    layout: () => ({ id: "root", children: [{ id: "panel", ...(w.hidden && { hidden: true }), children: [{ id: "panel-body", active: w.body }] }] }),
    focused: () => w.cwd && { cwd: w.cwd, space: w.space }, spaces: () => [{ id: "s1", machine: null }, { id: "far", machine: "box" }],
    panes: () => w.panes, agents: () => w.agents, theme: () => colors, settings: () => ({ zoom: 1 }), appHome: () => "/h", window: () => ({ visible: w.visible }),
    nextCommand: () => new Promise(() => {}), run() {}, openOverlay: () => "o2", closeOverlay() {},
    watchFolder: (path) => { let done; const { framed } = w, watch = new Promise((r) => { done = framed ? r : () => {}; }); w.watches.push(Object.assign(watch, { path, live: true, end: (v) => { watch.live = false; done(v); }, cancel: () => watch.end([]) })); return watch; },
    exec: async (program, args, options) => { world.runs.push({ args, ...options }); if (!world.framed) await never(); try { return await (world.exec ? world.exec(args, options, program) : world.git[kindOf(args)]({ args, ...options })); } finally { await tick(); if (world.over) await never(); } },
  };
  view = Object.create(PrReview.prototype);
  view.init({}, cx);
  Object.assign(view, { width, zoom: 1 });
}
export const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
// As in Herdr, notify() throws in a draw, or in a task it starts until that task's first real wait. Commands and sleeps
// take a tick here, so they're real waits. An await that's over sooner isn't. spawn's own timer is set before any of the task's.
// Each one refused is kept too, in case the code catches it: end() fails the test for it.
const refused = [];
const refuse = (error) => { refused.push(error); throw error; };
export const drawingCx = (over = () => false) => Object.assign(Object.create(cx), {
  notify: () => (over() ? cx.notify() : refuse(new Error("notify() while drawing"))),
  spawn: (f) => {
    let waited = over();
    setTimeout(() => { waited = true; }, 0);
    return cx.spawn(() => {
      const task = f(drawingCx(() => waited));
      task?.catch?.((e) => { if (!refused.includes(e)) throw e; }); // else bun stops the test there, and what's left of it runs in the next one
      return task;
    });
  },
});
export const draw = () => view.drawChanges(colors, drawingCx());
export async function open(options) { await start(options); view.showChanges(true, cx); draw(); await settle(); }
export const c = () => view.changesPane, d = () => c().cur.diffs.get("changes"), picked = () => d().files[d().fi];
export async function click(id, e = {}) { val(byId(draw(), id), "on_click")(e, cx); draw(); await settle(); }
// A file's row in Changes' list, and a press on it. A long list's rows are drawn as they scroll into view: the list takes the press.
export const rowOf = (root, path) => {
  const files = view.changesPane.cur.diffs.get("changes").files, at = fileTree(files).findIndex((r) => !r.dir && files[r.fi].file === path);
  return byId(root, `tree-${at}`);
};
export function pressFile(root, path) {
  const long = byId(root, "changes-files");
  if (long) val(long, "on_item_click")(path, cx); else val(rowOf(root, path), "on_click")({}, cx);
}
export async function pick(path) { pressFile(draw(), path); draw(); await settle(); }
export async function key(k, more = {}) { const used = view.changesKey({ key: k, keystroke: k, modifiers: {}, ...more }, cx); draw(); await settle(); return used; }
export async function wake(ms) { w.sleeps.splice(0).forEach((s) => (s.ms === ms ? s.wake() : w.sleeps.push(s))); await settle(); }
export async function changed() { w.watches.findLast((x) => x.live).end(["/r/shop/a.js"]); await settle(); }
export const later = async (ms) => { setSystemTime(Date.now() + ms); cx.every(1000); await settle(); };
export const says = () => words(draw());
export const rowsOf = () => { const root = draw(), long = byId(root, "changes-files"); return long ? inside(long).map((row) => words(row)) : d().order.map((fi) => words(rowOf(root, d().files[fi].file))); };
export const hold = () => { let answer; const p = new Promise((r) => { answer = r; }); return Object.assign(p, { answer }); };

// Real Git, in throwaway repos only. They're all in one temporary folder, which is also HOME: its .gitconfig is the
// global config. There's no system config, and no other GIT_* variable. Call remove() once the tests are done.
// Every HOME's config has NO_MAINTENANCE: on a Mac, background maintenance can crash in a folder the test has deleted.
export const NO_MAINTENANCE = "[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n";
export function realGit() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "changes-git-")));
  // Who runs it: their own HOME in there, if not this one.
  const run = (cwd, args, who = home) => {
    if (![cwd, who].every((dir) => `${dir}/`.startsWith(`${home}/`))) throw new Error(`outside the test's folder: ${cwd}, ${who}`);
    const r = Bun.spawnSync(["git", ...args], { cwd, env: { PATH: process.env.PATH, HOME: who, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }, stdin: "ignore", timeout: 15000 });
    return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  };
  const git = (cwd, ...args) => { const r = run(cwd, args); if (r.code) throw new Error(`git ${args.join(" ")}: ${r.stderr}`); return r.stdout; };
  const put = (dir, files) => { for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text); } };
  const config = (more = "") => put(home, { ".gitconfig": `[user]\n\tname = t\n\temail = t@example.invalid\n[init]\n\tdefaultBranch = main\n${NO_MAINTENANCE}${more}` });
  config();
  // Each program a test's config names only adds its own name to this file. Git runs it in a shell.
  const log = join(home, "ran"), program = (name) => `echo ${name} >> '${log}'; cat`;
  const ran = () => (existsSync(log) ? [...new Set(readFileSync(log, "utf8").trim().split("\n"))].sort() : []);
  return { home, run, git, put, config, program, ran, forget: () => rmSync(log, { force: true }), remove: () => rmSync(home, { recursive: true, force: true }),
    repo: (name) => { const dir = join(home, name); mkdirSync(dir, { recursive: true }); git(dir, "init", "-q"); return dir; },
    commit: (dir, message = "1") => { git(dir, "add", "-A"); git(dir, "commit", "-qm", message); } };
}

// Every file, link and folder in a folder, .git's too: what's in it, and when it was last changed. A folder's time shows
// a file that came and went. Reading a split index changes its sharedindex file's time, so that one's is left out (M6).
// Links aren't followed (as readdir's own `recursive` does here).
export const everything = (dir, folder = "") => readdirSync(join(dir, folder)).sort().flatMap((name) => {
  const path = join(folder, name), at = join(dir, path), s = lstatSync(at);
  const is = s.isSymbolicLink() ? readlinkSync(at) : s.isFile() ? Bun.hash(readFileSync(at)).toString() : "folder";
  return [[path, is, name.startsWith("sharedindex.") ? null : s.mtimeMs], ...(s.isDirectory() ? everything(dir, path) : [])];
});

// For each test file's beforeEach and afterEach.
export function begin() {
  real = { window: globalThis.window, input: InputState.new, textarea: TextareaState.new };
  globalThis.window = { viewport_size: () => ({ width: 2000, height: 1000 }), paint_path: paintPath }; // GPUI's
  setSystemTime(NOW);
  InputState.new = TextareaState.new = () => Object.assign(textBox(cx ?? initCx()), { release() {}, set_selected_range() {} });
}
export function end() {
  if (w) w.over = true;
  setSystemTime(); globalThis.window = real.window; InputState.new = real.input; TextareaState.new = real.textarea;
  stand.visible = null;
  const [first] = refused.splice(0);
  if (first) throw first;
}
