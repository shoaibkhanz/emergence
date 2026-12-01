// The bulk delete dialog's checks in a folder whose committed files also make it a Git folder (shared/hostile_repo.py; its
// made-up worktrees can be listed here), with stand-ins for Herdr's modules (mods/stand-ins.js) and real Git.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
import { plan } from "./lib.js";
const { default: WorktreeSweep } = await import("./main.js");

// Only status: its other check (onlyHereArgs) isn't protected, as a failure there would drop a warning.
test("changes are counted without running the folder's filter, and a failed count is skipped, never clean", async () => {
  let view, items;
  const count = async (kit, exec) => {
    const tasks = [], cx = { focus_handle: () => ({ focus() {} }), timer: { after() {}, every() {} }, notify() {}, spawn: (f) => tasks.push(f(cx)) };
    items = [{ key: "k", on: null, path: kit, label: "kit", branch: "main" }];
    stand.herdr = { exec, props: () => ({ items, ticked: ["k"] }), shared: () => undefined, setShared() {} };
    view = new WorktreeSweep();
    view.init({}, cx);
    await Promise.all(tasks);
  };
  expect(await programsRun(count, true)).toContain("status"); // it would, without the option
  expect(await programsRun(count)).not.toContain("status");
  expect(view.counts).toEqual({ k: null });
  expect(plan(items, view.ticked, view.counts, false)).toEqual({ remove: [], skip: items });
}, 30000);
