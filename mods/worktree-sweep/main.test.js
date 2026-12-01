// The bulk delete dialog's checks, with stand-ins for Herdr's modules (mods/stand-ins.js): with real Git, in a folder
// whose committed files also make it a Git folder (shared/hostile_repo.py; its made-up worktrees can be listed here),
// and what it shows and sends for each answer (no Git, and nothing is deleted: exec and shared are stand-ins).
import { test, expect } from "bun:test";
import { stand, colors, count, NO_COUNT } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
import { plan } from "./lib.js";
const { default: WorktreeSweep } = await import("./main.js");

let sent;
// The dialog with `items` all ticked; `done` once its checks are.
function opened(items, exec) {
  const tasks = [], cx = { focus_handle: () => ({ focus() {} }), timer: { after() {}, every() {} }, notify() {}, spawn: (f) => tasks.push(f(cx)) };
  stand.herdr = { exec, props: () => ({ items, ticked: items.map((it) => it.key) }), shared: () => undefined, theme: () => colors,
    setShared: (key, value) => { if (key === "spaces.sweep") sent = value; } };
  const view = new WorktreeSweep();
  view.init({}, cx);
  return { view, done: Promise.all(tasks) };
}

test("the folder's programs never run, and a failed check is skipped or said, never clean", async () => {
  let view, items;
  const check = async (kit, exec) => {
    items = [{ key: "k", on: null, path: `${kit}/refs`, label: "kit", branch: "main" }]; // not kit itself: Spaces' test says why
    const dialog = opened(items, exec);
    view = dialog.view;
    await dialog.done;
  };
  for (const ssh of [false, true]) {
    expect(await programsRun(check, true, ssh)).toEqual(["status", "rev-list"]); // they would, without the option
    expect(await programsRun(check, false, ssh)).toEqual([]);
    expect([view.counts, view.only]).toEqual([{ k: null }, { k: null }]);
    expect(plan(items, view.ticked, view.counts, false)).toEqual({ remove: [], skip: items });
  }
}, 30000);

const FAILED = [new Error("a machine away"), ...NO_COUNT];
const CLEAN = { code: 0, stdout: "" }, CHANGED = { code: 0, stdout: " M f\n" }, BROKEN = { code: 128, stdout: "" };
// The dialog for `checks`, one item each: [status's answer, the commits check's] (an Error: rejected).
function checked(checks) {
  const items = checks.map((_c, i) => ({ key: `k${i}`, on: null, path: `/nowhere/${i}`, label: `w${i}`, branch: `w${i}` }));
  return opened(items, async (_cmd, args) => {
    const r = checks[Number(args[args.indexOf("-C") + 1].split("/").pop())][args.includes("status") ? 0 : 1];
    if (r instanceof Error) throw r;
    return r;
  });
}
const drawn = (view) => { stand.said.length = 0; view.render(); return [...stand.said]; };
// What it draws before and after ↵ asks.
async function shown(checks) {
  const { view, done } = checked(checks);
  await done;
  const list = drawn(view);
  view.ask();
  return { list, asking: drawn(view) };
}

test("the rows, the line under them and the question: known counts as before, and how many checks failed", async () => {
  const known = await shown([[CLEAN, count(0)], [CLEAN, count(1)], [CLEAN, count(3)]]);
  for (const text of ["clean", "1 not merged", "3 not merged", "3 ticked · 2 with commits only on their branches"]) expect(known.list).toContain(text);
  expect(known.list).not.toContain("commits not checked");
  expect(known.asking).toContain("Delete 3 worktrees? Their folders go; their branches stay. 2 have commits only there.");
  for (const r of FAILED) {
    const one = await shown([[CLEAN, r]]);
    for (const text of ["commits not checked", "1 ticked · 1 not checked for commits only there"]) expect(one.list).toContain(text);
    expect(one.list).not.toContain("clean");
    expect(one.asking).toContain("Delete 1 worktree? Their folders go; their branches stay. 1 not checked for commits only there.");
    const mixed = await shown([[CLEAN, r], [CLEAN, count(2)], [CLEAN, count(0)]]);
    for (const text of ["commits not checked", "2 not merged", "clean", "3 ticked · 1 not checked for commits only there; 1 has some"]) expect(mixed.list).toContain(text);
    expect(mixed.asking).toContain("Delete 3 worktrees? Their branches stay. 1 not checked for commits only there; 1 has some.");
    const both = await shown([[BROKEN, r], [CHANGED, r], [CLEAN, count(1)]]); // status failed too: its own words, as before
    for (const text of ["couldn't check", "1 change", "1 not merged", "3 ticked · 2 with uncommitted changes · 2 not checked for commits only there; 1 has some"]) expect(both.list).toContain(text);
    expect(both.asking).toContain("Delete 3? 2 have uncommitted changes: Delete skips them. 2 not checked for commits only there.");
  }
});

test("until a check finishes, it shows what it did before", async () => {
  const { view } = checked([[CLEAN, new Promise(() => {})]]);
  await Bun.sleep(1);
  expect(view.counts).toEqual({ k0: 0 });
  for (const text of ["clean", "1 ticked"]) expect(drawn(view)).toContain(text);
  view.ask();
  expect(drawn(view)).toContain("Delete 1 worktree? Their folders go; their branches stay.");
});

test("a failed commits check changes no button, selection, skip or --force", async () => {
  // The buttons and the selected one, then what each delete button sends: [key, --force] for each removed, and the skipped.
  const outcome = async (status, only) => {
    const { view, done } = checked([[CLEAN, only], [status, only]]);
    await done;
    view.ask();
    const asking = view.asking, sends = {};
    for (const [, what] of asking.list.filter(([, w]) => w !== "back")) {
      view.press(what);
      sends[what] = { remove: sent.remove.map((it) => [it.key, it.force]), skip: sent.skip };
    }
    return { asking, sends };
  };
  const clean = { asking: { list: [["Back", "back"], ["Delete 2", "delete"]], sel: 0 }, sends: { delete: { remove: [["k0", false], ["k1", false]], skip: [] } } };
  const changed = { asking: { list: [["Delete permanently, including 1 with changes", "force"], ["Back", "back"], ["Delete 1 clean", "delete"]], sel: 1 },
    sends: { force: { remove: [["k0", false], ["k1", true]], skip: [] }, delete: { remove: [["k0", false]], skip: ["w1"] } } };
  for (const only of [count(0), count(1), count(3), ...FAILED]) {
    expect(await outcome(CLEAN, only)).toEqual(clean);
    for (const status of [CHANGED, BROKEN]) expect(await outcome(status, only)).toEqual(changed);
  }
});
