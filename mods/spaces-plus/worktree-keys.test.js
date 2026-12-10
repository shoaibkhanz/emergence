// Spaces' n, o and r keys (worktree-keys.js), drawn with stand-ins for Herdr's modules (mods/stand-ins.js): what each
// opens or runs on each kind of row, and when they do nothing.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx, textBox, booking } from "../stand-ins.js";
const { default: Spaces } = await import("./main.js");

const key = (folder, on = null) => JSON.stringify([on, folder]);
const SHOP = key("/r/shop/.git"), TAX = key("/w/tax");
const IDS = ["shop", "checkout", "hotfix", "notes"];
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", "-c", "safe.bareRepository=explicit"];
let saved, ran, opened, said, list, view, cx, next, execs, answers, agentsNow;

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
beforeEach(() => {
  saved = {}; ran = []; opened = []; said = []; execs = []; agentsNow = [];
  answers = { "symbolic-ref": ok("refs/heads/feat/checkout\n"), "for-each-ref": ok("refs/heads/spike\nrefs/heads/feat/checkout\nrefs/remotes/origin/feat/checkout\n") };
  list = IDS.map((id) => ({ id, name: id, folder: `/r/${id}`, active: id === "shop", status: "idle", tabs: [] }));
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  stand.bars = [];
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px: 268 } }] }), settings: () => ({ zoom: 1.2 }), window: () => null,
    panes: () => [], machines: () => [], agents: () => agentsNow, theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => list, hc: async () => ({}),
    nextCommand: () => new Promise((r) => { next = r; }), shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    run: (...a) => { ran.push(a); }, openOverlay: (o) => { opened.push(o); }, notify: (n) => said.push(n.title),
    exec: async (cmd, args, o) => { execs.push([cmd, args, o]); const sub = args.find((a) => a in answers); const r = answers[sub]; if (r instanceof Error) throw r; return r; } };
  cx = Object.assign(initCx(), { stop_propagation() {}, focus_handle: () => ({ is_focused: () => cx.focus, focus: () => { cx.focus = true; } }) });
  cx.timer.after = booking(() => []);
  stand.input = textBox(cx);
  view = Object.create(Spaces.prototype);
  view.init({}, cx);
  const git = (name, branch, more = {}) => ({ name, branch, ahead: 0, behind: 0, repo: SHOP, top: `/r/${name}`, linked: false, ...more });
  Object.assign(view, {
    foldedSpaces: new Set(), folded: new Set(), othersOpen: new Set(["shop"]), reconnecting: {}, machines: [],
    git: {
      [key("/r/shop")]: git("shop", "spike"),
      [key("/r/checkout")]: git("shop", "feat/checkout", { linked: true, top: "/r/checkout" }),
      [key("/r/hotfix")]: git("billing", "fix/totals", { linked: true, repo: key("/r/billing/.git"), top: "/r/hotfix" }),
      [key("/r/notes")]: null,
    },
    trees: { [SHOP]: { list: [{ path: "/r/shop", branch: "spike" }, { path: "/r/checkout", branch: "feat/checkout" }, { path: "/w/tax", branch: "feat/tax" }], track: {} } },
  });
});

const press = (cur, k, held = false) => { cx.focus = true; view.cur = cur; view.render(cx); view.key(k, cx, held); };
const settle = () => new Promise((r) => setTimeout(r, 0));
// Herdr's worktree dialog rides in a layout overlay with dialog-return (0 px), which says when it closes: the keyboard
// comes back to Spaces (Herdr's dialog never hands it back).
const worktreeDialogs = () => opened.filter((o) => o.layout).map((o) => [o.kind, o.width, o.height,
  o.layout.children.map((b) => [b.content.mod, b.size?.px ?? null, b.content.props ?? null])]);
const renames = () => opened.filter((o) => o.mod === "rename-branch");

test("n and o open Herdr's worktree dialog for the row's repo, from its main checkout, on every row under it, with dialog-return beside it", () => {
  for (const cur of ["s:shop", "s:checkout", `p:${TAX}`, "o:shop", "c:shop"]) {
    for (const [k, action] of [["n", "new"], ["o", "open"]]) {
      opened = [];
      press(cur, k);
      expect([cur, k, worktreeDialogs()]).toEqual([cur, k, [["dialog", 560, 480,
        [["worktree", null, { space: "shop", folder: "/r/shop", action }], ["dialog-return", 0, null]]]]]);
    }
  }
});

test("n and o on a row with no repo open nothing", () => {
  press("s:notes", "n");
  press("s:notes", "o");
  expect(opened).toEqual([]);
});

// Herdr's own Rename space box (its prompt mod, 380 by 216 at zoom 1), with dialog-return beside it: Esc or Save gives
// the keyboard back to Spaces. A named space's box starts with its name; an unnamed one's is empty, as Herdr's is.
const spaceRename = (id, value = "") => ["dialog", 380, 216, [["prompt", null, { title: "rename space", hint: "empty: named after its folder",
  value, command: { name: "space.rename", args: { id } } }], ["dialog-return", 0, null]]];

test("r on a main checkout or a space with no repo opens Herdr's Rename space box with dialog-return; on greyed rows, nothing", () => {
  list = list.map((s) => s.id === "notes" ? { ...s, name: "my notes", named: true } : s);
  press("s:shop", "r");
  press("s:notes", "r");
  expect([ran, worktreeDialogs()]).toEqual([[], [spaceRename("shop"), spaceRename("notes", "my notes")]]);
  opened = [];
  for (const cur of [`p:${TAX}`, "o:shop", "c:shop"]) press(cur, "r");
  expect([ran, opened]).toEqual([[], []]);
});

test("r on an open linked worktree reads HEAD and the refs there, then opens the rename dialog", async () => {
  press("s:checkout", "r");
  await settle();
  expect(execs).toEqual([
    ["git", [...READ, "-C", "/r/checkout", "symbolic-ref", "-q", "HEAD"], { on: null }],
    ["git", [...READ, "-C", "/r/checkout", "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"], { on: null }]]);
  expect(renames().map((o) => [o.kind, o.key, o.width, o.height, o.props])).toEqual([["window", "rename-branch", 440, 265,
    { on: null, path: "/r/checkout", branch: "feat/checkout", branches: ["spike", "feat/checkout"], pushed: "origin/feat/checkout",
      agent: false, spaces: ["checkout"], kept: false }]]);
});

test("r: an agent in that space, idle too, is passed on", async () => {
  agentsNow = [{ space: "checkout", status: "idle" }];
  press("s:checkout", "r");
  await settle();
  expect(renames()[0].props.agent).toBe(true);
});

test("r: HEAD moved to main renames only the space; detached or unreadable says so; another branch is used", async () => {
  answers["symbolic-ref"] = ok("refs/heads/main\n");
  press("s:checkout", "r");
  await settle();
  expect([ran, worktreeDialogs(), renames()]).toEqual([[], [spaceRename("checkout")], []]);
  opened = [];
  answers["symbolic-ref"] = { code: 1, stdout: "", stderr: "" };
  press("s:checkout", "r");
  await settle();
  expect([said, renames()]).toEqual([["checkout isn't on a branch now."], []]);
  said = [];
  answers["symbolic-ref"] = { code: 128, stdout: "", stderr: "x" };
  press("s:checkout", "r");
  await settle();
  expect([said, renames()]).toEqual([["Couldn't read the branch in checkout."], []]);
  answers["symbolic-ref"] = ok("refs/heads/feat/other\n");
  press("s:checkout", "r");
  await settle();
  expect(renames().map((o) => o.props.branch)).toEqual(["feat/other"]);
});

test("r: refs it can't read still open the dialog, with no branches and no pushed warning", async () => {
  answers["for-each-ref"] = new Error("away");
  press("s:checkout", "r");
  await settle();
  expect(renames().map((o) => [o.props.branches, o.props.pushed, o.height])).toEqual([[[], null, 203]]);
});

test("r pressed again before the first has read Git opens one dialog", async () => {
  press("s:checkout", "r");
  press("s:checkout", "r");
  await settle();
  expect(renames().length).toBe(1);
  press("s:checkout", "r"); // the first has finished: a new r works
  await settle();
  expect(renames().length).toBe(2);
});

test("n, o and r do nothing while the filter box is open or the key is held; folded, they only open the section", async () => {
  view.openBox(); // as Filter's click opens it
  for (const k of ["n", "o", "r"]) press("s:checkout", k);
  expect(view.filtering).toBe(true);
  view.closeBox();
  for (const k of ["n", "o", "r"]) { saved["sidebar.folds"] = { spaces: true }; press("s:checkout", k); } // folded, a key only opens it (as ↑↓←→↵)
  saved["sidebar.folds"] = {};
  for (const k of ["n", "o", "r"]) press("s:checkout", k, true);
  await settle();
  expect([opened, ran, execs]).toEqual([[], [], []]);
});

test("the dialog's spaces-plus.renamed reads Git again for every space", async () => {
  const asked = [];
  view.refreshGit = (keys) => asked.push(keys);
  next("renamed");
  await settle();
  expect(asked).toEqual([Object.keys(view.git)]);
});

test("r uses the key's cx only while the key is handled: after Git answers it asks nothing of it (stale by then)", async () => {
  press("s:checkout", "r");
  const late = [];
  cx.notify = () => late.push("notify");
  await settle();
  expect([late, renames().length]).toEqual([[], 1]);
});

test("r opens no dialog once the keyboard has left the list, or the cursor has moved, while Git was read", async () => {
  press("s:checkout", "r");
  cx.focus = false; // typed on into a terminal
  await settle();
  expect(renames()).toEqual([]);
  press("s:checkout", "r");
  view.cur = "s:shop";
  await settle();
  expect(renames()).toEqual([]);
  press("s:checkout", "r");
  await settle();
  expect(renames().length).toBe(1);
});

test("r: HEAD moved to main once the keyboard has left the list asks nothing either", async () => {
  answers["symbolic-ref"] = ok("refs/heads/main\n");
  press("s:checkout", "r");
  cx.focus = false;
  await settle();
  expect([ran, renames()]).toEqual([[], []]);
});
