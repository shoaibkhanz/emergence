import { test, expect, describe } from "bun:test";
import { seed, decide, settle, listKey, overSignal, movedOn } from "./keyboard-lib.js";

const base = { id: "excalidraw", panel: true, shown: true, held: false, opened: null, back: null, over: null };
const run = (state, sig, now) => decide(state, { ...base, ...sig }, now);

test("decide: opened for this id, fresh, focuses after 50; other id, stale or seen: nothing", () => {
  const s0 = seed(base);
  const a = run(s0, { opened: { id: "excalidraw", at: 990 } }, 1000);
  expect(a.focus).toEqual({ after: 50, check: "none" });
  expect(run(a.state, { opened: { id: "excalidraw", at: 990 } }, 1100).focus).toBe(null); // seen
  expect(run(s0, { opened: { id: "graph", at: 990 } }, 1000).focus).toBe(null);
  expect(run(s0, { opened: { id: "excalidraw", at: 990 } }, 3991).focus).toBe(null); // 3001 ms old
});

test("decide: back focuses a shown panel after 80; never a sidebar list", () => {
  const s0 = seed(base);
  expect(run(s0, { back: 990 }, 1000).focus).toEqual({ after: 80, check: "none" });
  expect(run(seed({ ...base, panel: false }), { panel: false, back: 990 }, 1000).focus).toBe(null);
});

test("decide: a hidden panel neither acts on nor consumes opened/back", () => {
  const s0 = seed(base);
  const hidden = run(s0, { shown: false, back: 990, opened: { id: "excalidraw", at: 990 } }, 1000);
  expect(hidden.focus).toBe(null);
  expect(run(hidden.state, { back: 990 }, 1200).focus).toEqual({ after: 80, check: "none" }); // shown, still fresh
});

test("decide: back and over present at creation are ignored; an old opened too", () => {
  const sig = { ...base, back: 995, over: { at: 996, open: false } };
  expect(decide(seed(sig), sig, 1000).focus).toBe(null);
  const old = { ...base, opened: { id: "excalidraw", at: 990 } };
  expect(decide(seed(old), old, 4000).focus).toBe(null);
});

test("decide: a fresh opened that created this copy counts (Herdr makes a panel's copy when it's first shown)", () => {
  const sig = { ...base, opened: { id: "excalidraw", at: 990 } };
  expect(decide(seed(sig), sig, 1000).focus).toEqual({ after: 50, check: "none" });
});

test("decide: dialog-return uses the previous frame's held; went or not held: nothing", () => {
  let s = seed(base);
  s = run(s, { held: true }, 1000).state;                                  // frame 1: the keyboard is here
  s = run(s, { held: false, over: { at: 1010, open: true } }, 1010).state; // frame 2: a dialog took it
  const closed = run(s, { over: { at: 1500, open: false } }, 1500);
  expect(closed.focus).toEqual({ after: 80, check: "no-dialog" });          // the wiring re-checks no dialog is open
  expect(closed.state.resume).toBe(true);                                   // cleared by settle(), after the check
  expect(run(s, { over: { at: 1500, open: false, went: true } }, 1500).focus).toBe(null);
  let t = run(seed(base), { held: false }, 1000).state;
  t = run(t, { over: { at: 1010, open: true } }, 1010).state;
  expect(run(t, { over: { at: 1500, open: false } }, 1500).focus).toBe(null); // it wasn't here
});

test("decide: a menu closing straight into a confirm keeps the way back until the confirm closes", () => {
  let s = seed({ ...base, panel: false });
  s = run(s, { panel: false, held: true }, 1000).state;
  s = run(s, { panel: false, over: { at: 1010, open: true } }, 1010).state;  // the menu
  s = run(s, { panel: false, over: { at: 1100, open: false } }, 1100).state; // it closes…
  s = run(s, { panel: false, over: { at: 1120, open: true } }, 1120).state;  // …into a confirm, before the settle
  expect(run(s, { panel: false, over: { at: 1500, open: false } }, 1500).focus).toEqual({ after: 80, check: "no-dialog" });
  expect(settle(s).resume).toBe(false);
});

test("decide: a sidebar list returns after dialogs too", () => {
  let s = seed({ ...base, panel: false, id: "spaces-plus" });
  s = run(s, { panel: false, held: true }, 1000).state;
  s = run(s, { panel: false, held: true, over: { at: 1010, open: true } }, 1010).state;
  expect(run(s, { panel: false, over: { at: 1500, open: false } }, 1500).focus).toEqual({ after: 80, check: "no-dialog" });
});

test("decide: a sidebar list takes a fresh opened with its id, and ignores an old one, another id and any back", () => {
  const list = { id: "spaces-plus", panel: false };
  const s0 = seed({ ...base, ...list });
  const a = run(s0, { ...list, opened: { id: "spaces-plus", at: 990 } }, 1000);
  expect(a.focus).toEqual({ after: 50, check: "no-dialog" });
  expect(run(a.state, { ...list, opened: { id: "spaces-plus", at: 990 } }, 1100).focus).toBe(null); // seen
  expect(run(s0, { ...list, opened: { id: "spaces-plus", at: 990 } }, 3991).focus).toBe(null); // old
  expect(run(s0, { ...list, opened: { id: "inbox", at: 990 } }, 1000).focus).toBe(null);
  expect(run(s0, { ...list, back: 990 }, 1000).focus).toBe(null);
});

// sidebar.shown: tabs-plus writes it (a time) each time it shows the sidebar. A list's first draw with a new value starts
// again from what is true now: what it saw while hidden (a dialog closing) was never seen by it.
describe("decide: a list shown again forgets what it missed", () => {
  const list = { id: "spaces-plus", panel: false };
  const held = (sig) => ({ ...list, ...sig });
  const heldWithDialog = () => {
    let s = seed(held({ since: 100 }));
    s = run(s, held({ since: 100, held: true }), 1000).state;
    return run(s, held({ since: 100, held: false, over: { at: 1010, open: true } }), 1010).state; // a dialog from this list
  };

  test("1: the dialog closed while the list was hidden: the next show returns nothing", () => {
    const s = heldWithDialog();
    const r = run(s, held({ since: 2000, over: { at: 1500, open: false } }), 61000);
    expect(r.focus).toBe(null);
    expect(r.state.resume).toBe(false);
    expect(run(r.state, held({ since: 2000, over: { at: 1500, open: false } }), 61100).focus).toBe(null);
  });
  test("control: without a new since, the same close does return focus", () => {
    expect(run(heldWithDialog(), held({ since: 100, over: { at: 1500, open: false } }), 1500).focus).toEqual({ after: 80, check: "no-dialog" });
  });
  test("2: a dialog open on the first draw after showing, then closing: no focus", () => {
    // It held the keyboard on its last draw (no dialog yet), was hidden, and a dialog is open on the first draw after the show.
    const s = run(seed(held({ since: 100 })), held({ since: 100, held: true }), 1000).state;
    const a = run(s, held({ since: 2000, over: { at: 1900, open: true } }), 2000);
    expect(a.focus).toBe(null);
    expect(a.state.resume).toBe(false);
    expect(run(a.state, held({ since: 2000, over: { at: 2500, open: false } }), 2500).focus).toBe(null);
  });
  test("3: opened and a new since in one draw: the named list takes the keyboard", () => {
    const s = seed(held({ since: 100 }));
    expect(run(s, held({ since: 2000, opened: { id: "spaces-plus", at: 1990 } }), 2000).focus).toEqual({ after: 50, check: "no-dialog" });
    expect(run(s, held({ since: 2000, opened: { id: "inbox", at: 1990 } }), 2000).focus).toBe(null);
  });
  test("4: a normal dialog return with no new since still works", () => {
    let s = seed(held({ since: 100 }));
    s = run(s, held({ since: 100, held: true }), 1000).state;
    s = run(s, held({ since: 100, over: { at: 1010, open: true } }), 1010).state;
    expect(run(s, held({ since: 100, over: { at: 1500, open: false } }), 1500).focus).toEqual({ after: 80, check: "no-dialog" });
  });
  test("a copy loaded after a show doesn't treat it as new", () => {
    const s = seed(held({ since: 2000, over: { at: 5, open: false } }));
    expect(run(s, held({ since: 2000 }), 2100).state.ovAt).toBe(5);
    expect(s.shownAt).toBe(2000);
  });
  test("5: panels ignore it", () => {
    let s = seed({ ...base, since: 100 });
    s = run(s, { held: true, since: 100 }, 1000).state;
    s = run(s, { since: 100, over: { at: 1010, open: true } }, 1010).state;
    expect(run(s, { since: 2000, over: { at: 1500, open: false } }, 1500).focus).toEqual({ after: 80, check: "no-dialog" });
  });
});

test("listKey: hjkl move; other keys unchanged", () => {
  expect(["j", "k", "h", "l"].map(listKey)).toEqual(["down", "up", "left", "right"]);
  expect(listKey("x", false)).toBe("x");
  expect(listKey("ctrl-j", false)).toBe("ctrl-j");
});

test("overSignal: what a dialog writes (shared/dialog.js) is what decide reads: back unless it moved you on", () => {
  let s = seed(base);
  s = run(s, { held: true }, 1000).state;
  s = run(s, { held: false, over: overSignal(true, false, 1010) }, 1010).state;
  expect(overSignal(true, true, 1010)).toEqual({ at: 1010, open: true }); // opening never says went
  expect(run(s, { over: overSignal(false, false, 1500) }, 1500).focus).toEqual({ after: 80, check: "no-dialog" });
  expect(run(s, { over: overSignal(false, true, 1500) }, 1500).focus).toBe(null);
});

test("movedOn: one of Herdr's dialogs (dialog-return's from) moved you on: another space shown, or a space more", () => {
  const from = { space: "s1", count: 3 };
  expect(movedOn(from, { space: "s1", count: 3 })).toBe(false); // closed: Esc, Cancel
  expect(movedOn(from, { space: "s2", count: 3 })).toBe(true); // an open worktree selected (after the dialog closed)
  expect(movedOn(from, { space: "s1", count: 4 })).toBe(true); // a space made but not shown
  expect(movedOn(from, { space: "s1", count: 2 })).toBe(false); // one closed elsewhere
});
