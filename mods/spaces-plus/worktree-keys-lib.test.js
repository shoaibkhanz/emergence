// The n, o and r keys' decisions (worktree-keys-lib.js), on rows built by addWorktrees as the list builds them.
import { test, expect } from "bun:test";
import { addWorktrees } from "./lib.js";
import { mainTop, checkoutOf, renameTarget, parseRefs, pushedAs, renameHeight } from "./worktree-keys-lib.js";

// shop: main checkout at /r/shop (space "shop"), linked worktree /r/checkout open in space "checkout", /w/tax greyed.
// hotfix: a linked worktree of billing, whose main checkout isn't open. notes: no repo.
const SHOP = JSON.stringify([null, "/r/shop/.git"]), BILLING = JSON.stringify([null, "/r/billing/.git"]);
const g = (top, branch, linked, repo = SHOP) => ({ repo, branch, linked, top });
const ws = {
  shop: { id: "shop", name: "shop" }, checkout: { id: "checkout", name: "checkout" },
  hotfix: { id: "hotfix", name: "hotfix" }, notes: { id: "notes", name: "notes" },
};
const gits = {
  shop: g("/r/shop", "spike", false), checkout: g("/r/checkout", "feat/checkout", true),
  hotfix: g("/r/hotfix", "fix/totals", true, BILLING), notes: null,
};
const TREES = { [SHOP]: { list: [{ path: "/r/shop", branch: "spike" }, { path: "/r/checkout", branch: "feat/checkout" },
  { path: "/w/tax", branch: "feat/tax" }], track: {} } };
const ordered = () => [
  { w: ws.shop, i: 0, g: gits.shop, tree: null }, { w: ws.checkout, i: 1, g: gits.checkout, tree: "└─" },
  { w: ws.hotfix, i: 2, g: gits.hotfix, tree: null }, { w: ws.notes, i: 3, g: null, tree: null },
];
const rows = addWorktrees(ordered(), TREES, new Set(), {}, new Set(["shop"]));
const at = (key) => rows.find((r) => r.key === key);
const TAX = `p:${JSON.stringify([null, "/w/tax"])}`;
const all = (extra = []) => [...Object.keys(ws).map((id) => ({ w: ws[id], g: gits[id] })), ...extra];

test("mainTop: the main checkout of a repo's git folder; a bare repo's is its first space's own top", () => {
  expect(mainTop(gits.checkout)).toBe("/r/shop");
  expect(mainTop(gits.hotfix)).toBe("/r/billing");
  expect(mainTop({ repo: JSON.stringify([null, "/r/b.git"]), top: "/r/b-main", linked: true, branch: "main" })).toBe("/r/b-main");
});

test("checkoutOf: every row under a repo gives its heading's space and main checkout; a row with no repo, none", () => {
  for (const key of ["s:shop", "s:checkout", TAX, "o:shop", "c:shop"]) expect([key, checkoutOf(at(key), rows)]).toEqual([key, { space: "shop", folder: "/r/shop" }]);
  expect(checkoutOf(at("s:hotfix"), rows)).toEqual({ space: "hotfix", folder: "/r/billing" });
  expect(checkoutOf(at("s:notes"), rows)).toBe(null);
});

test("renameTarget: an open linked worktree on a branch renames its branch and the spaces that follow its name", () => {
  expect(renameTarget(at("s:checkout"), all(), [])).toEqual({ kind: "branch", on: null, path: "/r/checkout", branch: "feat/checkout",
    spaces: ["checkout"], kept: false, agent: false });
});

test("renameTarget: a second space on that worktree, even one the filter hides, follows unless the person named it", () => {
  const pay = { w: { id: "pay", name: "pay", named: true }, g: gits.checkout };
  expect(renameTarget(at("s:checkout"), all([pay]), [])).toMatchObject({ spaces: ["checkout"], kept: true });
  const same = { w: { id: "two", name: "feat/checkout", named: true }, g: gits.checkout };
  expect(renameTarget(at("s:checkout"), all([same]), [])).toMatchObject({ spaces: ["checkout", "two"], kept: false });
  const folder = { w: { id: "three", name: "checkout", named: true }, g: gits.checkout }; // named after its folder
  expect(renameTarget(at("s:checkout"), all([folder]), [])).toMatchObject({ spaces: ["checkout", "three"], kept: false });
  const away = { w: { id: "box", name: "x", named: true, machine: "box" }, g: gits.checkout }; // same path, another machine
  expect(renameTarget(at("s:checkout"), all([away]), [])).toMatchObject({ spaces: ["checkout"], kept: false });
});

test("renameTarget: any agent in one of its spaces, working or idle, is noted", () => {
  for (const status of ["working", "idle", "done"]) expect(renameTarget(at("s:checkout"), all(), [{ space: "checkout", status }]).agent).toBe(true);
  expect(renameTarget(at("s:checkout"), all(), [{ space: "shop", status: "working" }]).agent).toBe(false);
});

test("renameTarget: main, master, detached, a main checkout or no repo rename only the space; other rows, nothing", () => {
  for (const branch of ["main", "master", "(detached)", null]) {
    const r = { ...at("s:checkout"), g: { ...gits.checkout, branch } };
    expect([branch, renameTarget(r, all(), [])]).toEqual([branch, { kind: "space", id: "checkout" }]);
  }
  expect(renameTarget(at("s:shop"), all(), [])).toEqual({ kind: "space", id: "shop" });
  expect(renameTarget(at("s:notes"), all(), [])).toEqual({ kind: "space", id: "notes" });
  for (const key of [TAX, "o:shop", "c:shop"]) expect([key, renameTarget(at(key), all(), [])]).toEqual([key, null]);
});

test("parseRefs: local branches and remote ones, without a remote's HEAD", () => {
  expect(parseRefs("refs/heads/a\nrefs/heads/feat/x\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/feat/x\n"))
    .toEqual({ branches: ["a", "feat/x"], remotes: ["origin/feat/x"] });
  expect(parseRefs("")).toEqual({ branches: [], remotes: [] });
});

test("pushedAs: the remote branch with the same name, whole names only", () => {
  expect(pushedAs(["origin/main", "up/feat/x"], "feat/x")).toBe("up/feat/x");
  expect(pushedAs(["origin/feat/xy"], "feat/x")).toBe(null);
  expect(pushedAs([], "feat/x")).toBe(null);
});

test("renameHeight: as tall as its rows (172 of frame, 31 a one-line note; pushed is two notes): no empty band", () => {
  expect(renameHeight({})).toBe(203);
  expect(renameHeight({ pushed: "origin/x", agent: false, kept: false })).toBe(265);
  expect(renameHeight({ pushed: "o/x", agent: true, kept: true })).toBe(327);
});
