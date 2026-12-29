// The confirm, drawn with stand-ins for Herdr's modules (mods/stand-ins.js): what a click on each button does. No Git,
// and nothing runs: run and closeOverlay are stand-ins.
import { test, expect, mock } from "bun:test";
import { stand, colors } from "../stand-ins.js";

// The stand-ins keep only text, so this mod's own copy of dialog.js keeps each button's on_click, by its id. No other
// mod loads that copy, so nothing has to be put back.
const real = { ...await import("./dialog.js") }, clicks = {};
mock.module("./dialog.js", () => ({ ...real, dialogButton(t, id, label, on, danger, onClick) {
  clicks[id] = onClick;
  return real.dialogButton(t, id, label, on, danger, onClick);
} }));
const { default: ConfirmSafe } = await import("./main.js");

test("a double-click never confirms: each button ignores a click counted above 1; a first, late or uncounted click works", () => {
  const command = { name: "spaces-plus.delete" }, extra = { action: "Delete permanently", warn: "It loses changes.", command: { name: "spaces-plus.force-delete" } };
  // Its props, and what each button runs, left to right (null: Cancel).
  const dialogs = [[{ action: "Delete", danger: true, command }, [null, command]], [{ action: "Archive", command, extra }, [extra.command, null, command]],
    [{ action: null, danger: true, command, extra }, [extra.command, null]]]; // no action: only Cancel and the extra
  for (const [props, runs] of dialogs) for (const [i, ran] of runs.entries()) {
    // No count, or 0: a click that isn't the mouse's, such as a key's or a screen reader's.
    for (const late of [{ click_count: 1 }, { click_count: 0 }, {}, undefined]) {
      const did = [];
      stand.herdr = { props: () => props, theme: () => colors, home: () => "/home/me", setShared() {}, closeOverlay: () => did.push("closed"), run: (name) => did.push(name) };
      const view = new ConfirmSafe();
      view.init({}, { focus_handle: () => ({ focus() {} }), timer: { after() {} } });
      view.render();
      for (const n of [2, 3, 9]) clicks[`b${i}`]({ click_count: n }); // the rest of a double-click that began before the dialog opened
      expect([i, did]).toEqual([i, []]);
      clicks[`b${i}`](late);
      expect([i, late, did]).toEqual([i, late, ["closed", ...(ran ? [ran.name] : [])]]);
    }
  }
});

test("a worktree's delete: it opens at once, then says the folder's size when du answers there; a failed du says nothing", async () => {
  for (const [on, answer, says] of [[null, { code: 0, stdout: "831000\t/x\n" }, "The folder, 851 MB"], ["box", { code: 1, stdout: "" }, "The folder on box"]]) {
    let go, task;
    const ran = [];
    stand.herdr = { props: () => ({ title: "Delete fix/x?", path: "/x", action: "Delete", facts: { on, branch: "fix/x", changes: 0, only: 0 } }),
      theme: () => colors, home: () => "/home/me", setShared() {},
      exec: (cmd, args, o) => { ran.push([cmd, ...args, o.on]); return new Promise((done) => { go = done; }); } };
    const view = new ConfirmSafe();
    view.init({}, { focus_handle: () => ({ focus() {} }), timer: { after() {} }, notify() {}, spawn: (f) => { task = f({ notify() {} }); } });
    const drawn = () => { stand.said.length = 0; view.render(); return [...stand.said]; };
    expect(drawn()).toContain(on ? "The folder on box" : "The folder"); // before du answers
    expect(drawn()).toContain("The branch fix/x");
    go(answer);
    await task;
    expect([ran, drawn().includes(says)]).toEqual([[["du", "-sk", "--", "/x", on]], true]);
  }
});
