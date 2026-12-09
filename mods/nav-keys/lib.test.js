import { test, expect } from "bun:test";
import { go, sidebarOpen } from "./lib.js";

// A stand-in Herdr: pane.go moves the focus to `moves[dir]` when there is a pane that way, and leaves it otherwise.
function herdr({ at = "p2", moves = {}, sidebar = true } = {}) {
  const ran = [];
  let pane = at;
  return {
    ran,
    run: (name, args) => { ran.push(args ? [name, args] : [name]); if (name === "pane.go" && moves[args.direction]) pane = moves[args.direction]; },
    focused: () => ({ pane }),
    sleep: async () => {},
    sidebar: () => sidebar,
  };
}

test("go: ctrl-h with a pane to the left moves there, and the sidebar is left alone", async () => {
  const h = herdr({ moves: { left: "p1" } });
  await go("left", h);
  expect(h.ran).toEqual([["pane.go", { direction: "left" }]]);
});

test("go: ctrl-h at the left edge (pane.go left the focus where it was) gives Spaces the keyboard, the sidebar open", async () => {
  const h = herdr();
  await go("left", h);
  expect(h.ran).toEqual([["pane.go", { direction: "left" }], ["spaces-plus.focus"]]);
});

test("go: at the left edge with the sidebar hidden or folded, nothing more happens (Spaces isn't shown to take keys)", async () => {
  const h = herdr({ sidebar: false });
  await go("left", h);
  expect(h.ran).toEqual([["pane.go", { direction: "left" }]]);
});

test("go: only left reaches the sidebar; ctrl-j, ctrl-k and ctrl-l at an edge stay where they are", async () => {
  for (const dir of ["down", "up", "right"]) {
    const h = herdr();
    await go(dir, h);
    expect(h.ran).toEqual([["pane.go", { direction: dir }]]);
  }
});

test("sidebarOpen: the layout's sidebar block shows Spaces when present, not hidden and at least 200 px", () => {
  expect(sidebarOpen({ id: "sidebar", size: { px: 268 } })).toBe(true);
  expect(sidebarOpen({ id: "sidebar" })).toBe(true); // no width given: Herdr's own, open
  expect(sidebarOpen({ id: "sidebar", hidden: true, size: { px: 268 } })).toBe(false);
  expect(sidebarOpen({ id: "sidebar", size: { px: 48 } })).toBe(false); // folded
  expect(sidebarOpen(undefined)).toBe(false); // a layout without one (main)
});

test("go: from no pane (a side chat's terminal block, a terminal in a window) ctrl-h never jumps to Spaces", async () => {
  const h = herdr({ at: null });
  await go("left", h);
  expect(h.ran).toEqual([["pane.go", { direction: "left" }]]);
});
