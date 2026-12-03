// PR review's full size, through its real widen(), with stand-ins for Herdr's modules (mods/stand-ins.js). As in Herdr,
// layout() doesn't change when widen() runs a command: lands() moves it by hand, when Herdr would have caught up.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand } from "../stand-ins.js";
const { default: PrReview } = await import("./main.js");

const START = Date.now(), LATER = 5000; // LATER: long after layout() has caught up
let sidebar, panel, saved, calls, wrote, view, realWindow; // calls: what the last press ran; wrote: the keys it shared
const lands = (to) => { if ("sidebar" in to) sidebar = to.sidebar; if ("panel" in to) panel = to.panel; };
const clock = (ms) => setSystemTime(START + ms);
const press = () => { calls = []; wrote = []; view.widen(); return calls; };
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
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; wrote.push(k); },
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
    lands({ sidebar: undefined, panel: FULL }); clock(3 * LATER);
    expect([...press()]).toEqual([resize(860)]);
  });
});

describe("at full size, the person showed the sidebar: back only resizes the panel", () => {
  beforeEach(() => {
    saved["sidebar.shown"] = START - 9000;
    press();
    lands({ sidebar: HIDDEN, panel: FULL });
  });
  test("another way, which writes no sidebar.shown", () => { clock(500); sidebar = OPEN; expect([...press()]).toEqual([resize(860)]); });
  test("and is dragging it narrow, so tabs-plus is about to hide it", () => { clock(500); sidebar = { size: { px: 199 } }; expect([...press()]).toEqual([resize(860)]); });
});

describe("the person showed the sidebar, which ends full size: the next press goes to full size", () => {
  beforeEach(() => {
    saved["sidebar.shown"] = START - 9000;
    press();
    lands({ sidebar: HIDDEN, panel: FULL });
  });
  const shows = () => { saved["sidebar.shown"] = Date.now(); saved["pr-review.wide"] = false; lands({ sidebar: OPEN, panel: 860 }); }; // ⌘B: tabs-plus' showSidebar
  test("with ⌘B", () => { clock(LATER); shows(); expect([...press()]).toEqual([HIDE, resize(FULL)]); });
  test("with ⌘B, at once", () => { clock(100); shows(); clock(500); expect([...press()]).toEqual([HIDE, resize(FULL)]); });
  test("and hid it again: now it's theirs", () => { clock(LATER); shows(); clock(LATER + 2000); sidebar = HIDDEN; expect([...press()]).toEqual([resize(2000 - 25 - 268)]); });
});

describe("a press within 500 ms of the last one that counted is ignored", () => {
  const ignored = () => { const wide = saved["pr-review.wide"]; expect([...press()]).toEqual([]); expect(wrote).toEqual([]); expect(saved["pr-review.wide"]).toBe(wide); };
  test("after going full: at 499 ms it stays full size, at 500 ms it goes back", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(499);
    ignored();
    expect(view.wideFrom).toBeTruthy();
    clock(500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("after going back: at 499 ms it stays back, at 500 ms it goes full, and the next back restores the panel and the sidebar", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER);
    press();
    saved["sidebar.shown"] = Date.now(); lands({ sidebar: OPEN, panel: 860 }); clock(LATER + 499);
    ignored();
    expect(view.wideFrom).toBeFalsy();
    clock(LATER + 500);
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(LATER + 1000);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("an ignored press doesn't restart the 500 ms", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(400);
    ignored();
    clock(500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("full, back, full, back, 500 ms apart: our own show isn't taken for the person's", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(500);
    press();
    saved["sidebar.shown"] = Date.now(); lands({ sidebar: OPEN, panel: 860 }); clock(1000); // tabs-plus handled our show
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(1500);
    expect([...press()]).toEqual([resize(860), SHOW]);
  });
  test("the first press counts whatever the clock says, and so does one after the clock was set back", () => {
    setSystemTime(new Date(100));
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
    lands({ sidebar: HIDDEN, panel: FULL }); clock(0);
    expect([...press()]).toEqual([resize(860), SHOW]);
    lands({ sidebar: OPEN, panel: 860 }); clock(-LATER);
    expect([...press()]).toEqual([HIDE, resize(FULL)]);
  });
});

describe("any other press goes by layout() alone", () => {
  test("a panel dragged and a sidebar hidden since the last back are kept", () => {
    press();
    lands({ sidebar: HIDDEN, panel: FULL }); clock(500);
    press();
    lands({ sidebar: HIDDEN, panel: 700 }); clock(1000);
    expect([...press()]).toEqual([resize(2000 - 25 - 268)]);
    lands({ panel: 1707 }); clock(1500);
    expect([...press()]).toEqual([resize(700)]);
  });
});
