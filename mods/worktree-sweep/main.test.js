// The bulk delete dialog's checks, with stand-ins for Herdr's modules (mods/stand-ins.js): with real Git, in a folder
// whose committed files also make it a Git folder (shared/hostile_repo.py; Spaces doesn't list one, but an old list
// could), and in ordinary worktrees; and what it shows and sends for each answer (no Git, and nothing is deleted: exec
// and shared are stand-ins).
import { test, expect } from "bun:test";
import { dirname, join } from "node:path";
import { writeFileSync } from "node:fs";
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
    expect(await programsRun(check, true, ssh)).toEqual({ ran: ["status", "rev-list"], refused: [] }); // they would, without the option
    expect(await programsRun(check, false, ssh)).toEqual({ ran: [], refused: ["status", "rev-list"] });
    expect([view.counts, view.only]).toEqual([{ k: null }, { k: null }]);
    expect(plan(items, view.ticked, view.counts, false)).toEqual({ remove: [], skip: items });
  }
}, 30000);

test("in ordinary worktrees, on a branch and detached, both checks give their real answers", async () => {
  let view;
  expect(await programsRun(async (kit, exec) => {
    const clone = dirname(kit), at = (name) => join(dirname(clone), "home", name), git = (cwd, ...args) => exec("git", args, { cwd });
    for (const [name, ...how] of [["feat", "-b", "feat"], ["loose", "--detach"]]) {
      await git(clone, "worktree", "add", "-q", ...how, at(name));
      await git(at(name), "commit", "-q", "--allow-empty", "-m", `work in ${name}`);
    }
    writeFileSync(join(at("loose"), "new.txt"), "new\n");
    const dialog = opened([["feat", "feat"], ["loose", null]].map(([key, branch]) => ({ key, on: null, path: at(key), label: key, branch })), exec);
    view = dialog.view;
    await dialog.done;
  })).toEqual({ ran: [], refused: [] });
  expect([view.counts, view.only]).toEqual([{ feat: 0, loose: 1 }, { feat: 1, loose: 1 }]);
}, 30000);

const FAILED = [new Error("a machine away"), ...NO_COUNT];
const CLEAN = { code: 0, stdout: "" }, CHANGED = { code: 0, stdout: " M f\n" }, BROKEN = { code: 128, stdout: "" };
// The dialog for `checks`, one item each: [status's answer, the commits check's (an Error: rejected), detached].
function checked(checks) {
  const items = checks.map(([, , detached], i) => ({ key: `k${i}`, on: null, path: `/nowhere/${i}`, label: `w${i}`, branch: detached ? null : `w${i}` }));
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

test("the rows, the line under them and the question: known counts, commits on no branch, and how many checks failed", async () => {
  const known = await shown([[CLEAN, count(0)], [CLEAN, count(1)], [CLEAN, count(3)]]), HINT = "Space ticks, ↑/↓ move, O opens one to look, ↵ deletes the ticked.";
  for (const text of ["clean", "1 not merged", "3 not merged", "3 ticked · 2 with commits only on their branches", `${HINT} Branches stay.`]) expect(known.list).toContain(text);
  expect(known.list).not.toContain("commits not checked");
  expect(known.asking).toContain("Delete 3 worktrees? 2 have commits only on their branches, which keep them. Their folders go; their branches stay.");
  const loose = await shown([[CLEAN, count(1), true], [CHANGED, count(2), true], [CLEAN, count(1)]]);
  for (const text of ["1 on no branch", "1 change", "1 not merged", HINT,
    "3 ticked · 2 with commits on no branch · 1 with uncommitted changes · 1 with commits only on its branch"]) expect(loose.list).toContain(text);
  expect(loose.asking).toContain("Delete 3? 1 leaves commits on no branch (2 if permanent). Delete skips 1 with changes. 1 has commits only on its branch, which keeps them.");
  expect([...loose.list, ...loose.asking].filter((text) => /branch(es)? stay/i.test(text))).toEqual([]);
  for (const r of FAILED) {
    const one = await shown([[CLEAN, r]]);
    for (const text of ["commits not checked", "1 ticked · 1 not checked for commits"]) expect(one.list).toContain(text);
    expect(one.list).not.toContain("clean");
    expect(one.asking).toContain("Delete 1? 1 not checked for commits. Their folders go; their branches stay.");
    const mixed = await shown([[CLEAN, r], [CLEAN, count(2)], [CLEAN, count(0)]]);
    for (const text of ["commits not checked", "2 not merged", "clean", "3 ticked · 1 not checked for commits · 1 with commits only on its branch"]) expect(mixed.list).toContain(text);
    expect(mixed.asking).toContain("Delete 3? 1 not checked for commits. 1 has commits only on its branch, which keeps them. Their folders go; their branches stay.");
    const both = await shown([[BROKEN, r], [CHANGED, r], [CLEAN, count(1)]]); // status failed too: its own words in the row, as before
    for (const text of ["couldn't check", "1 change", "1 not merged", "3 ticked · 2 changed or unchecked · 2 not checked for commits · 1 with commits only on its branch"]) expect(both.list).toContain(text);
    expect(both.asking).toContain("Delete 3? Delete skips 2 changed or unchecked. 2 not checked for commits. 1 has commits only on its branch, which keeps them.");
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

test("neither the commits check, whatever it says, nor a detached worktree changes a button, selection, skip or --force", async () => {
  // The buttons and the selected one, then what each delete button sends: [key, --force] for each removed, and the skipped.
  const outcome = async (status, only, ...detached) => {
    const { view } = checked([[CLEAN, only, detached[0]], [status, only, detached[1]]]);
    await Bun.sleep(1); // not `done`: one check never finishes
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
  for (const only of [count(0), count(1), count(3), new Promise(() => {}), ...FAILED]) for (const one of [false, true]) for (const two of [false, true]) {
    expect(await outcome(CLEAN, only, one, two)).toEqual(clean);
    for (const status of [CHANGED, BROKEN]) expect(await outcome(status, only, one, two)).toEqual(changed);
  }
});
