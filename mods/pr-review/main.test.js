// PR review's full size, through its real widen(), with stand-ins for Herdr's modules (mods/stand-ins.js). As in Herdr,
// layout() doesn't change when widen() runs a command: lands() moves it by hand, when Herdr would have caught up.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand } from "../stand-ins.js";
const { default: PrReview } = await import("./main.js");

const START = Date.now(), LATER = 5000; // LATER: long after layout() has caught up
let sidebar, panel, saved, calls, view, realWindow;
const lands = (to) => { if ("sidebar" in to) sidebar = to.sidebar; if ("panel" in to) panel = to.panel; };
const clock = (ms) => setSystemTime(START + ms);
const press = () => { calls = []; view.widen(); return calls; };
const resize = (px) => ["layout.resize", { id: "panel", px }];
const HIDE = ["tabs-plus.hide"], SHOW = ["tabs-plus.show"];
const OPEN = { size: { px: 300 } }, HIDDEN = { size: { px: 300 }, hidden: true };
const FULL = 1675; // 2000 - 25 - the sidebar's 300, which the terminal keeps

beforeEach(() => {
  realWindow = globalThis.window;
  globalThis.window = { viewport_size: () => ({ width: 2000, height: 1000 }) }; // GPUI's
  clock(0);
  sidebar = OPEN; panel = 860; saved = {}; calls = [];
  stand.herdr = {
    layout: () => ({ id: "root", children: [...(sidebar ? [{ id: "sidebar", ...sidebar }] : []), { id: "panel", size: { px: panel } }] }),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    run: (...a) => { calls.push(a); if (a[1]?.id === "panel") calls.wide = saved["pr-review.wide"]; }, // what tabs-plus reads as the panel resizes
  };
  view = Object.assign(Object.create(PrReview.prototype), { zoom: 1 });
});
afterEach(() => { setSystemTime(); globalThis.window = realWindow; });

describe("full size and back", () => {
  test("an open sidebar is hidden, the terminal keeps its width, and back puts both back", () => {
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    expect(calls.wide).toBe(true);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    expect([...press()]).toEqual([resize(860), SHOW]);
    expect(calls.wide).toBe(false);
  });
  test("at 120% the window's width is in layout px", () => {
    view.zoom = 1.2;
    expect([...press()]).toEqual([HIDE, resize(1667 - 25 - 300)]);
  });
  test("one already hidden stays hidden: the terminal gets the width it opens at (268 when the saved one is too narrow)", () => {
    for (const [width, term] of [[330, 330], [48, 268], [undefined, 268]]) {
      lands({ sidebar: HIDDEN, panel: 860 }); saved["sidebar.width"] = width;
      expect([...press()]).toEqual([resize(2000 - 25 - term)]);
      lands({ panel: 2000 - 25 - term }); clock(Date.now() - START + LATER);
      expect([...press()]).toEqual([resize(860)]);
      clock(Date.now() - START + LATER);
    }
  });
  test("a folded one is left to tabs-plus, on the way there and back", () => {
    for (const px of [199, 48]) {
      lands({ sidebar: { size: { px } }, panel: 860 }); saved["sidebar.width"] = 330;
      expect([...press()]).toEqual([resize(2000 - 25 - 330)]);
      lands({ sidebar: { size: { px }, hidden: true }, panel: 1645 }); clock(Date.now() - START + LATER); // tabs-plus hid it
      expect([...press()]).toEqual([resize(860)]);
      clock(Date.now() - START + LATER);
    }
  });
  test("a layout with no sidebar, or one that has lost it since, only resizes the panel", () => {
    sidebar = undefined;
    expect([...press()]).toEqual([resize(2000 - 25 - 268)]);
    lands({ panel: 1707 }); clock(LATER);
    expect([...press()]).toEqual([resize(860)]);
    lands({ sidebar: OPEN, panel: 860 }); clock(2 * LATER);
    press();
    lands({ sidebar: undefined, panel: FULL }); // gone straight after our hide, then (below) long after
    expect([...press()]).toEqual([resize(860)]);
    lands({ sidebar: OPEN, panel: 860 }); clock(3 * LATER);
    press();
    lands({ sidebar: undefined, panel: FULL }); clock(4 * LATER);
    expect([...press()]).toEqual([resize(860)]);
  });
});

describe("at full size, the person showed the sidebar: back only resizes the panel", () => {
  beforeEach(() => {
    saved["sidebar.shown"] = START - 9000;
    press();
    lands({ sidebar: HIDDEN, panel: FULL });
  });
  const shows = () => { saved["sidebar.shown"] = Date.now(); sidebar = OPEN; }; // ⌘B: tabs-plus' showSidebar
  test("with ⌘B", () => { clock(LATER); shows(); expect([...press()]).toEqual([resize(860)]); });
  test("with ⌘B, at once", () => { clock(100); shows(); clock(200); expect([...press()]).toEqual([resize(860)]); });
  test("another way, which writes no sidebar.shown", () => { clock(LATER); sidebar = OPEN; expect([...press()]).toEqual([resize(860)]); });
  test("and is dragging it narrow, so tabs-plus is about to hide it", () => { clock(LATER); sidebar = { size: { px: 199 } }; expect([...press()]).toEqual([resize(860)]); });
  test("and hid it again: now it's theirs", () => { clock(LATER); shows(); clock(LATER + 2000); sidebar = HIDDEN; expect([...press()]).toEqual([resize(860)]); });
});

describe("pressed again before layout() catches up", () => {
  // What layout() may say at the next press: none of the last one's changes, or only the panel's (the sidebar's go
  // through tabs-plus, so they can land later), or only the sidebar's.
  const cases = { neither: {}, "only the panel": { panel: 860 }, "only the sidebar": { sidebar: OPEN } };
  for (const [name, landed] of Object.entries(cases)) {
    test(`full, back, full, with ${name} back yet: the old width and the sidebar still come back`, () => {
      press();
      lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
      press();
      lands(landed); clock(LATER + 200);
      expect([...press()]).toEqual([HIDE, resize(FULL)]); // our show is still on its way: it must be hidden again
      saved["sidebar.shown"] = Date.now(); // tabs-plus handles that show, then the hide: not the person showing it
      lands({ sidebar: HIDDEN, panel: FULL }); clock(2 * LATER);
      expect([...press()]).toEqual([resize(860), SHOW]);
    });
  }
  for (const [name, landed] of Object.entries({ neither: {}, "only the panel": { panel: FULL }, "only the sidebar": { sidebar: HIDDEN } })) {
    test(`full, back, with ${name} at full size yet: the sidebar it's hiding is shown again`, () => {
      press();
      lands(landed); clock(200);
      expect([...press()]).toEqual([resize(860), SHOW]);
    });
  }
  test("full, back, full, back, all before layout() moves at all", () => {
    expect([press(), press(), press(), press()].map((c) => [...c])).toEqual([[HIDE, resize(FULL)], [resize(860), SHOW], [HIDE, resize(FULL)], [resize(860), SHOW]]);
  });
  test("full, back, full, with the first full size landing only before the third press", () => {
    press(); press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(200);
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    clock(LATER);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("full, back, full: our late show isn't the person's, but one they make later, and hide again, still is", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    press(); clock(LATER + 200);
    press();
    saved["sidebar.shown"] = Date.now(); clock(2 * LATER); // ours, then our hide
    saved["sidebar.shown"] = Date.now(); sidebar = OPEN; clock(3 * LATER); // ⌘B
    sidebar = HIDDEN; clock(4 * LATER); // and ⌘B again
    expect([...press()]).toEqual([resize(860)]);
  });
  test("later on, layout() is believed: a panel dragged and a sidebar hidden since are kept", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    press();
    lands({ sidebar: HIDDEN, panel: 700 }); clock(2 * LATER);
    expect([...press()]).toEqual([resize(2000 - 25 - 268)]);
    lands({ panel: 1707 }); clock(3 * LATER);
    expect([...press()]).toEqual([resize(700)]);
  });
});
