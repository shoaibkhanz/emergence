// Spaces drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, count, NO_COUNT } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
const { default: Spaces } = await import("./main.js");

let px;
beforeEach(() => {
  stand.bars = [];
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px } }] }), theme: () => colors, spaces: () => [],
    shared: () => undefined, setShared() {}, settings: () => ({ zoom: 1.2 }), window: () => null };
});
function draw(width) {
  px = width;
  stand.bars = [];
  const view = Object.create(Spaces.prototype);
  Object.assign(view, { kb: { tick() {} }, fh: { is_focused: () => false }, list: {}, foldedSpaces: new Set(), grouped: () => [], shareCursor() {} });
  view.render({});
  return stand.bars;
}

test("the list's scrollbar shows only while the sidebar is open: folded (rail or dots), it ran down over the squares", () => {
  expect(draw(268)).toEqual(["spaces-list"]);
  expect(draw(48)).toEqual([]);
  expect(draw(20)).toEqual([]);
});

// ---- In a folder whose committed files also make it a Git folder (shared/hostile_repo.py), with real Git ----

function spacesIn(exec) {
  const said = [], asked = [], view = Object.create(Spaces.prototype);
  Object.assign(stand.herdr, { exec, notify: (n) => said.push(n.title), openOverlay: (o) => asked.push({ ...o.props, height: o.height }) });
  Object.assign(view, { git: {}, checked: {}, unsure: new Set(), trees: {}, kb: {}, watch() {} });
  return { view, said, asked };
}

test("a repo's committed Git folder: looking at it runs none of its programs", async () => {
  const look = (kit, exec) => spacesIn(exec).view.check(JSON.stringify([null, kit]), {});
  expect(await programsRun(look)).toEqual([]);
  expect(await programsRun(look, true)).toEqual(["rev-list", "for-each-ref", "for-each-ref"]); // they would, without the option
}, 30000);

const UNCHECKED = "Couldn't check for commits that are only here.";

test("a repo's committed Git folder: delete and archive run none of its programs, and a failed check never looks safer", async () => {
  let shown; // in kit/refs: in kit itself, Git 2.54 stops at its HEAD file ("ambiguous argument") before rev-list reads anything
  const ask = (kind) => async (kit, exec) => { shown = spacesIn(exec); await shown.view.ask(kind, { on: null, path: `${kit}/refs`, label: "kit", space: null, branch: "main" }, {}); };
  for (const ssh of [false, true]) {
    for (const kind of ["delete", "archive"]) expect(await programsRun(ask(kind), true, ssh)).toEqual(["status", "rev-list"]); // they would, without the option
    expect(await programsRun(ask("delete"), false, ssh)).toEqual([]);
    expect({ said: shown.said, asked: shown.asked }).toEqual({ said: ["Couldn't check kit"], asked: [] });
    expect(await programsRun(ask("archive"), false, ssh)).toEqual([]);
    expect(shown.asked.map((p) => [p.extra.warn, p.note])).toEqual([["Delete permanently loses any uncommitted changes. Can't be undone.", UNCHECKED]]);
  }
}, 30000);

// ---- What delete and archive say about commits that are only here (exec is a stand-in: no Git, nothing is deleted) ----

// What asking says and opens, for these answers (an Error: rejected).
async function askWith(kind, only, { space = null, status = { code: 0, stdout: "" } } = {}) {
  const { view, said, asked } = spacesIn(async (_cmd, args) => {
    const r = args.includes("status") ? status : only;
    if (r instanceof Error) throw r;
    return r;
  });
  await view.ask(kind, { on: null, path: "/nowhere/x", label: "x", space, branch: "feat/x" }, {});
  return { said, asked };
}
const THREE = "3 commits are only on feat/x: not pushed or merged. The branch keeps them.";
const UNKNOWN = [new Error("a machine away"), ...NO_COUNT].map((r) => [r, UNCHECKED]);

test("delete and archive: a count shows as before, a failed check says so, and nothing else in the dialog changes", async () => {
  const none = {
    delete: { height: 242, action: "Delete", danger: true, command: { name: "spaces-plus.delete" }, extra: null },
    archive: { height: 292, action: "Archive", danger: false, command: { name: "spaces-plus.archive" }, extra: { action: "Delete permanently",
      warn: "Delete permanently removes the folder now. Can't be undone.", command: { name: "spaces-plus.force-delete" } } },
  };
  const notes = [[count(1), "1 commit is only on feat/x: not pushed or merged. The branch keeps it."], [count(3), THREE], ...UNKNOWN];
  for (const kind of ["delete", "archive"]) for (const space of [null, "s1"]) {
    const [zero] = (await askWith(kind, count(0), { space })).asked;
    expect(zero).toMatchObject({ ...none[kind], note: null, height: none[kind].height + (space ? 28 : 0) });
    for (const [only, note] of notes) expect((await askWith(kind, only, { space })).asked).toEqual([{ ...zero, note, height: zero.height + 40 }]);
  }
});

test("delete and archive: a failed status, or changes, still stop delete, and archive says both", async () => {
  const failed = { code: 128, stdout: "", stderr: "fatal" }, changed = { code: 0, stdout: " M a\n" };
  for (const [only, note] of [[count(0), null], [count(3), THREE], ...UNKNOWN]) {
    expect(await askWith("delete", only, { status: failed })).toEqual({ said: ["Couldn't check x"], asked: [] });
    expect(await askWith("delete", only, { status: changed })).toEqual({ said: ["x has uncommitted changes"], asked: [] });
    for (const [status, lost] of [[failed, "any uncommitted changes"], [changed, "its 1 uncommitted change"]]) {
      expect((await askWith("archive", only, { status })).asked.map((p) => [p.extra.warn, p.note])).toEqual([[`Delete permanently loses ${lost}. Can't be undone.`, note]]);
    }
  }
});
