import { test, expect } from "bun:test";
import { panelOnSwitch, CARRY_MS, sidebarState, openWidth, needsLabel, gitKey, fullSize } from "./lib.js";

const ENABLED = ["files", "changes", "graph", "prs"];

test("panelOnSwitch: a space shows the panel it had, closed if it never had one", () => {
  expect(panelOnSwitch({ stored: "prs", enabled: ENABLED, carry: null, now: 0 })).toBe("prs");
  expect(panelOnSwitch({ stored: undefined, enabled: ENABLED, carry: null, now: 0 })).toBe(null);
  expect(panelOnSwitch({ stored: "usage", enabled: ENABLED, carry: null, now: 0 })).toBe(null); // not in this layout
});

// Clicking an agent in the Agents panel went to its space and the panel shut, as that space never had one open.
test("panelOnSwitch: a jump made from a panel brings that panel along", () => {
  const carry = { id: "graph", at: 1000 };
  expect(panelOnSwitch({ stored: undefined, enabled: ENABLED, carry, now: 1500 })).toBe("graph");
  expect(panelOnSwitch({ stored: "prs", enabled: ENABLED, carry, now: 1500 })).toBe("graph");
  expect(panelOnSwitch({ stored: "prs", enabled: ENABLED, carry, now: 1000 + CARRY_MS + 1 })).toBe("prs"); // an old one doesn't
  expect(panelOnSwitch({ stored: null, enabled: ["files"], carry, now: 1500 })).toBe(null); // a panel this layout lacks
});

test("sidebarState: hidden wins over width; an old rail or dots width is folded; no sidebar is hidden", () => {
  expect(sidebarState({ size: { px: 268 } })).toBe("open");
  expect(sidebarState({ size: { px: 268 }, hidden: true })).toBe("hidden");
  expect(sidebarState({ size: { px: 48 } })).toBe("folded");
  expect(sidebarState({ size: { px: 20 } })).toBe("folded");
  expect(sidebarState({})).toBe("open");
  expect(sidebarState(null)).toBe("hidden");
});
test("sidebarState: anything narrower than OPEN_MIN (200) is folded, a dragged edge included", () => {
  expect(sidebarState({ size: { px: 199 } })).toBe("folded");
  expect(sidebarState({ size: { px: 160 } })).toBe("folded");
  expect(sidebarState({ size: { px: 200 } })).toBe("open");
});
test("openWidth: the saved open width, never a folded or broken one", () => {
  expect(openWidth(320)).toBe(320);
  expect([48, 20, 199, NaN, undefined, "300"].map(openWidth)).toEqual([268, 268, 268, 268, 268, 268]);
});
test("needsLabel", () => { expect([0, 1, 2].map(needsLabel)).toEqual(["", "1 needs you", "2 need you"]); });

test("gitKey: opens, switches, and closes only on the tab that's showing", () => {
  expect(gitKey({ showing: false, tab: "changes", want: "prs" })).toBe("open");
  expect(gitKey({ showing: false, tab: "prs", want: "prs" })).toBe("open");
  expect(gitKey({ showing: true, tab: "changes", want: "prs" })).toBe("switch");
  expect(gitKey({ showing: true, tab: "prs", want: "prs" })).toBe("close");
  expect(gitKey({ showing: true, tab: "log", want: null })).toBe("close"); // the button
  expect(gitKey({ showing: false, tab: "log", want: null })).toBe("open");
});

test("fullSize: hides an open sidebar, and leaves one already hidden alone", () => {
  expect(fullSize({ node: { size: { px: 300 } }, saved: 268, window: 2000, zoom: 1 })).toEqual({ hide: true, px: 1675 });
  expect(fullSize({ node: { size: { px: 330 }, hidden: true }, saved: 300, window: 2000, zoom: 1 })).toEqual({ hide: false, px: 1675 });
  expect(fullSize({ node: { size: { px: 300 } }, saved: 268, window: 2000, zoom: 1.2 }).px).toBe(1342); // 1667 layout px
});
test("fullSize: folded, gone or with no width (sidebarState calls that open) counts as hidden; the terminal gets the width it opens at", () => {
  for (const node of [{ size: { px: 199 } }, undefined, null, {}]) expect(fullSize({ node, saved: 330, window: 2000, zoom: 1 })).toEqual({ hide: false, px: 1645 });
  expect(fullSize({ node: {}, saved: 48, window: 2000, zoom: 1 })).toEqual({ hide: false, px: 1707 });
});
