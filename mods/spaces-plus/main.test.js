// Spaces drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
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
  Object.assign(stand.herdr, { exec, notify: (n) => said.push(n.title), openOverlay: (o) => asked.push(o.props) });
  Object.assign(view, { git: {}, checked: {}, unsure: new Set(), trees: {}, kb: {}, watch() {} });
  return { view, said, asked };
}

test("a repo's committed Git folder: looking at it runs none of its programs", async () => {
  const look = (kit, exec) => spacesIn(exec).view.check(JSON.stringify([null, kit]), {});
  expect(await programsRun(look)).toEqual([]);
  expect(await programsRun(look, true)).toEqual(["rev-list", "for-each-ref", "for-each-ref"]); // they would, without the option
}, 30000);

// Only status: its other check (onlyHereArgs) isn't protected, as a failure there would drop a warning.
test("a repo's committed Git folder: delete and archive don't run its filter, and a failed count never looks safer", async () => {
  let shown;
  const ask = (kind) => async (kit, exec) => { shown = spacesIn(exec); await shown.view.ask(kind, { on: null, path: kit, label: "kit", space: null, branch: "main" }, {}); };
  for (const kind of ["delete", "archive"]) expect(await programsRun(ask(kind), true)).toContain("status"); // it would, without the option
  expect(await programsRun(ask("delete"))).not.toContain("status");
  expect({ said: shown.said, asked: shown.asked }).toEqual({ said: ["Couldn't check kit"], asked: [] });
  expect(await programsRun(ask("archive"))).not.toContain("status");
  expect(shown.asked.map((p) => p.extra.warn)).toEqual(["Delete permanently loses any uncommitted changes. Can't be undone."]);
}, 30000);
