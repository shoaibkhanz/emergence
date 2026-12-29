// The rename dialog, drawn with stand-ins for Herdr's modules (mods/stand-ins.js): what it reads, runs and shows, with
// stand-in answers and, at the end, with real Git in a temporary repo.
import { test, expect, mock, beforeEach } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, realpathSync, readFileSync, rmSync } from "node:fs";
import { gitEnv } from "../../shared/hostile-repo.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand, colors, initCx, textBox, booking } from "../stand-ins.js";

// The stand-ins keep only text, so this mod's own copy of dialog.js keeps each button's on_click, by its id.
const real = { ...await import("./dialog.js") }, clicks = {};
mock.module("./dialog.js", () => ({ ...real, dialogButton(t, id, label, on, danger, onClick) {
  clicks[id] = onClick;
  return real.dialogButton(t, id, label, on, danger, onClick);
} }));
const { default: RenameBranch } = await import("./main.js");

const PROPS = { on: null, path: "/r/checkout", branch: "feat/x", branches: ["main", "feat/x", "feat/taken"], pushed: null,
  agent: false, spaces: ["checkout", "two"], kept: false };
let did, execs, afters, box, cx, answers;

// exec's stand-in: each git command's answer by its subcommand (symbolic-ref, branch), default success.
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
function open(props = PROPS, exec = null) {
  did = []; execs = []; afters = [];
  answers = { "symbolic-ref": ok("refs/heads/feat/x\n"), branch: ok() };
  cx = Object.assign(initCx(), { stop_propagation() {}, focus_handle: () => ({ focus() {}, is_focused: () => false }) });
  cx.timer.after = booking(() => afters);
  box = stand.input = textBox(cx);
  box.set_selected_range = (r) => box.log.push(["select", r]);
  stand.said = [];
  stand.herdr = { props: () => ({ overlay: "o1", ...props }), theme: () => colors, home: () => "/home/me", setShared() {},
    closeOverlay: () => did.push("closed"), run: (name, args) => did.push(args ? [name, args] : [name]),
    notify: (n) => did.push(["notify", n.title]),
    exec: exec ?? (async (cmd, args, o) => { execs.push([cmd, args, o]); const sub = args.find((a) => a in answers); return answers[sub]; }) };
  const view = new RenameBranch();
  view.init({}, cx);
  return view;
}
const shows = (view, text) => { stand.said = []; view.render(cx); return stand.said.some((s) => s.includes(text)); };
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", "-c", "safe.bareRepository=explicit"];

beforeEach(() => { for (const k of Object.keys(clicks)) delete clicks[k]; });

test("it opens with the branch's name, all of it selected once: the keyboard taken again later doesn't select it again", () => {
  open();
  expect(box.value()).toBe("feat/x");
  for (const t of afters.splice(0)) t.fn(cx); // holdKeyboard's 150 and 600 ms focus
  expect(box.log.filter(([k]) => k === "select")).toEqual([["select", { start: 0, end: 6 }]]);
  expect(box.held).toBe(true);
});

test("↵ checks HEAD, renames the branch, then the spaces that follow it, says so, and tells Spaces", async () => {
  const view = open();
  box.type("feat/y");
  box.submit();
  await view.renaming;
  expect(execs).toEqual([
    ["git", [...READ, "-C", "/r/checkout", "symbolic-ref", "-q", "HEAD"], { on: null }],
    ["git", ["-c", "safe.bareRepository=explicit", "-C", "/r/checkout", "branch", "-m", "--end-of-options", "feat/x", "feat/y"], { on: null }]]);
  expect(did).toEqual([["space.rename", { id: "checkout", name: "feat/y" }], ["space.rename", { id: "two", name: "feat/y" }],
    ["notify", "Renamed feat/x → feat/y"], ["spaces-plus.renamed"], "closed"]);
});

test("the branch moved since r: nothing is renamed, and it says what the branch is now", async () => {
  const view = open();
  answers["symbolic-ref"] = ok("refs/heads/other\n");
  box.type("feat/y");
  await view.rename(cx);
  expect(execs.map(([, a]) => a.at(-3))).toEqual(["symbolic-ref"]);
  expect(did).toEqual([]);
  // Two lines of their own: a long branch name is cut short on the first, and what to do always shows on the second.
  expect(shows(view, "↵")).toBe(false); // Rename isn't filled: pressing again can't help, until the name changes
  box.type("z");
  expect(shows(view, "↵")).toBe(true);
  box.set_value("feat/y");
  await view.rename(cx);
  shows(view, ""); // draws it
  expect(stand.said.filter((s) => s === "The branch is now other." || s === "Close and try again.")).toEqual(["The branch is now other.", "Close and try again."]);
});

test("detached, or a HEAD it can't read: nothing is renamed", async () => {
  for (const [head, text] of [[{ code: 1, stdout: "", stderr: "" }, "It isn't on a branch now."], [{ code: 128, stdout: "", stderr: "x" }, "Couldn't read the branch."]]) {
    const view = open();
    answers["symbolic-ref"] = head;
    box.type("feat/y");
    await view.rename(cx);
    expect([text, did, shows(view, text)]).toEqual([text, [], true]);
  }
});

test("git refuses: its message shows, nothing else is renamed or run, and the dialog stays", async () => {
  const view = open();
  answers.branch = { code: 128, stdout: "", stderr: "fatal: x\n" };
  box.type("feat/y");
  await view.rename(cx);
  expect(did).toEqual([]);
  expect(shows(view, "fatal: x")).toBe(true);
});

test("a machine away: it says so, and nothing is renamed", async () => {
  const view = open({ ...PROPS, on: "box" }, async () => { throw new Error("gone"); });
  box.type("feat/y");
  await view.rename(cx);
  expect(did).toEqual([]);
  expect(shows(view, "Couldn't reach box.")).toBe(true);
});

test("a name it can't use: ↵ and Rename do nothing, and it says why; a double-click's rest never renames", async () => {
  const view = open();
  box.type("-D");
  box.submit();
  await view.renaming;
  view.render(cx);
  clicks.b1({ click_count: 1 }, cx);
  await view.renaming;
  expect([execs, did]).toEqual([[], []]);
  expect(shows(view, "A branch name can't start with -.")).toBe(true);
  box.type("feat/y");
  view.render(cx);
  clicks.b1({ click_count: 2 }, cx);
  await view.renaming;
  expect([execs, did]).toEqual([[], []]);
  clicks.b1({ click_count: 1 }, cx);
  await view.renaming;
  expect(did.at(-1)).toBe("closed");
});

test("its lines: the folder always; pushed, an agent and a kept name only when so", () => {
  // What it means first: a long remote is cut short, not that.
  const PUSHED = "The remote keeps the old name: origin/feat/x", PR = "Any pull request for it stops showing here.";
  const AGENT = "An agent here still knows the old name.", KEPT = "Your space name stays.";
  let view = open();
  expect([shows(view, "The folder keeps its name."), shows(view, "Pushed as"), shows(view, PR), shows(view, AGENT), shows(view, KEPT)]).toEqual([true, false, false, false, false]);
  view = open({ ...PROPS, pushed: "origin/feat/x", agent: true, kept: true });
  expect([shows(view, PUSHED), shows(view, PR), shows(view, AGENT), shows(view, KEPT)]).toEqual([true, true, true, true]);
});

test("what it says about the name sits under it, above the notes, on a line that's always there", () => {
  const view = open({ ...PROPS, kept: true });
  box.set_value("main");
  stand.said = [];
  view.render(cx);
  const at = (t) => stand.said.findIndex((s) => s.includes(t));
  expect(at("That's already a branch.") < at("The folder keeps its name.") && at("Your space name stays.") < at("Cancel")).toBe(true);
});

test("Esc and Cancel close it, running nothing; Herdr's close hands the keyboard back", () => {
  let view = open();
  view.key({ key: "escape" }, cx);
  expect([did, execs]).toEqual([["closed"], []]);
  view = open();
  view.render(cx);
  clicks.b0({ click_count: 1 });
  expect([did, execs]).toEqual([["closed"], []]);
  let over = null;
  stand.herdr.setShared = (k, v) => { over = v; };
  view.close();
  expect(over?.open).toBe(false);
});

test("a space rename that fails (Herdr's run throws) after git renamed: the others, the notice, Spaces and the close still happen", async () => {
  const view = open();
  const herdrRun = stand.herdr.run;
  stand.herdr.run = (name, args) => { if (args?.id === "checkout") throw new Error("no layout"); return herdrRun(name, args); };
  box.type("feat/y");
  box.submit();
  await view.renaming;
  expect(did).toEqual([["space.rename", { id: "two", name: "feat/y" }],
    ["notify", "Renamed feat/x → feat/y; a space kept its old name"], ["spaces-plus.renamed"], "closed"]);
});

test("its title names the worktree's folder, so you can see r was on the right row", () => {
  expect(shows(open(), "Rename branch in checkout")).toBe(true);
});

// Real Git in a temp folder of its own (removed by done()): `git` for the test, `exec` standing in for Herdr's. Its own
// HOME and none of Git's variables (shared/hostile-repo.js gitEnv): a pre-push hook sets GIT_DIR, which would point every
// command here at this repo (it once committed onto the branch being pushed, switched it to "-f" and made the repo bare).
const realGit = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rename-branch-"))), env = gitEnv(dir);
  mkdirSync(env.HOME);
  const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", env });
  return { dir, git: (...a) => run("git", a), exec: async (cmd, args) => { const r = run(cmd, args); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; },
    done: () => rmSync(dir, { recursive: true, force: true }) };
};

test("with real Git and GIT_DIR pointing elsewhere (a pre-push hook sets it): only the test's own repo changes", async () => {
  const decoy = realpathSync(mkdtempSync(join(tmpdir(), "rename-decoy-")));
  spawnSync("git", ["init", "-q", "-b", "main", decoy], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: decoy } });
  const config = readFileSync(join(decoy, ".git", "config"), "utf8"), was = process.env.GIT_DIR;
  process.env.GIT_DIR = join(decoy, ".git");
  const { dir, git, exec, done } = realGit();
  try {
    const main = join(dir, "main"), wt = join(dir, "wt");
    git("init", "-q", "-b", "main", main);
    git("-C", main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
    git("-C", main, "worktree", "add", "-q", "-b", "feat/x", wt);
    const view = open({ ...PROPS, path: wt }, exec);
    box.type("feat/y");
    await view.rename(cx);
    expect(git("-C", wt, "symbolic-ref", "HEAD").stdout).toBe("refs/heads/feat/y\n");
  } finally {
    if (was === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = was;
    done();
  }
  expect([readFileSync(join(decoy, ".git", "config"), "utf8"), existsSync(join(decoy, ".git", "worktrees"))]).toEqual([config, false]);
  rmSync(decoy, { recursive: true, force: true });
});

test("with real Git: the worktree's branch is renamed and its folder stays", async () => {
  const { dir, git, exec, done } = realGit(), main = join(dir, "main"), wt = join(dir, "wt");
  try {
    git("init", "-q", "-b", "main", main);
    git("-C", main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
    git("-C", main, "worktree", "add", "-q", "-b", "feat/x", wt);
    const view = open({ ...PROPS, path: wt }, exec);
    box.type("feat/y");
    await view.rename(cx);
    expect(git("-C", wt, "symbolic-ref", "HEAD").stdout).toBe("refs/heads/feat/y\n");
    expect(existsSync(wt)).toBe(true);
    expect(did.at(-1)).toBe("closed");
  } finally { done(); }
});

test("an error shows after Git answers: the redraw comes from a spawned context, never the handler's (stale after an await)", async () => {
  for (const via of ["enter", "click"]) {
    const view = open();
    answers.branch = { code: 128, stdout: "", stderr: "fatal: x\n" };
    box.type("feat/y");
    view.render(cx);
    let stale = false;
    const later = { notified: 0, notify() { later.notified++; } };
    Object.assign(cx, { notify() { if (stale) throw new Error("stale context"); }, spawn: (f) => f(later) }); // cx: the handler's
    if (via === "enter") box.submit(); else clicks.b1({ click_count: 1 }, cx);
    stale = true;
    await view.renaming;
    expect([via, later.notified > 0, shows(view, "fatal: x")]).toEqual([via, true, true]);
  }
});

test("with real Git: an old name starting with - is a name, not an option: it can't force over another branch", async () => {
  const { dir, git, exec, done } = realGit(), main = join(dir, "main"), wt = join(dir, "wt");
  try {
    git("init", "-q", "-b", "main", main);
    git("-C", main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
    git("-C", main, "worktree", "add", "-q", "-b", "other", wt);
    git("-C", main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "main moves on");
    git("-C", main, "update-ref", "refs/heads/-f", "main");
    git("-C", wt, "symbolic-ref", "HEAD", "refs/heads/-f");
    const before = git("-C", main, "rev-parse", "other").stdout;
    const view = open({ ...PROPS, path: wt, branch: "-f", branches: ["main", "-f"] }, exec); // the list is old: it lacks other
    box.type("other");
    await view.rename(cx);
    expect(git("-C", main, "rev-parse", "other").stdout).toBe(before);
    expect(git("-C", wt, "symbolic-ref", "HEAD").stdout).toBe("refs/heads/-f\n");
    expect(did).toEqual([]);
  } finally { done(); }
});
