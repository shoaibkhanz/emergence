// The real inbox and its folds, sizing a column that rounds as Herdr's does at a zoom: the model in fit.test.js (whose
// cases have nothing folded), with cards, folds, mins and a clock. Each section's want changes when a test publishes it.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Inbox } = await import("./main.js");

const WANT = { spaces: [31, 250], ports: [73, 103], "side-chats": [41, 71] }; // folded, open
const IDS = Object.keys(WANT), ZOOMS = [0.9, 1, 1.2];
const snap = (windowPx) => Math.round(windowPx * 2) / 2;

// A sidebar whose four sections share `height` window px. At the default height, with its 5 cards, Ports has no slack:
// it's what its rows want (or, folded, its heading and Working), and every open section gets what it wants.
function sidebar({ zoom = 1, height = snap(700 * zoom), cards = 5, folded = [], sizes = {}, saved = {}, mins = {} } = {}) {
  const s = { sizes: { spaces: 250, ports: 103, "side-chats": 71, ...sizes }, saved, log: [], view: Object.create(Inbox.prototype) };
  const cx = initCx(), tabs = Array.from({ length: cards }, (_, i) => ({ id: `t${i}` }));
  const agents = tabs.map(({ id }) => ({ address: id, tab: id, status: "blocked" }));
  let coming = {};
  s.fold = (...ids) => { s.saved = { ...s.saved, "sidebar.folds": Object.fromEntries(ids.map((id) => [id, true])) }; };
  s.publish = () => { s.saved = { ...s.saved, ...Object.fromEntries(IDS.map((id) => [`${id}.want`, WANT[id][s.saved["sidebar.folds"]?.[id] ? 0 : 1]])) }; };
  s.layOut = () => {
    const drawn = IDS.map((id) => [id, snap(s.sizes[id] * zoom)]);
    s.saved = { ...s.saved, ...Object.fromEntries(drawn.map(([id, h]) => [`${id}.h`, Math.round(h / zoom)])) };
    s.view.ownH = Math.round((height - drawn.reduce((sum, [, h]) => sum + h, 0)) / zoom);
  };
  s.draw = () => s.view.render(cx);
  s.land = () => { s.sizes = { ...s.sizes, ...coming }; coming = {}; };
  s.frame = () => { const asked = s.log.length; s.draw(); s.land(); s.layOut(); return s.log.length - asked; }; // -> how many sizes it asked for
  s.frames = (n) => { for (let i = 0; i < n; i++) s.frame(); };
  s.rests = () => { for (let i = 0; i < 12 && s.frame(); i++); return s.frame() + s.frame() + s.frame() === 0; };
  s.move = (id, px) => { s.sizes = { ...s.sizes, [id]: px }; s.layOut(); };
  s.wait = (ms) => { setSystemTime(Date.now() + ms); s.frame(); };
  s.asks = (id) => s.log.filter(([to]) => to === id).map(([, px]) => px);
  stand.herdr = {
    layout: () => ({ id: "sidebar", size: { px: 268 }, children: IDS.map((id) => ({ id, size: { px: s.sizes[id] }, ...(id in mins && { min: mins[id] }) })) }),
    shared: (k) => s.saved[k], setShared: (k, v) => { s.saved = { ...s.saved, [k]: v }; },
    run: (cmd, a) => { if (cmd === "layout.resize") { coming = { ...coming, [a.id]: a.px }; s.log = [...s.log, [a.id, a.px]]; } },
    theme: () => colors, settings: () => ({ zoom }), spaces: () => [{ id: "s", tabs }], panes: () => [], machines: () => [], agents: () => agents,
    terminals: () => [], keys: () => [], nextCommand: () => new Promise(() => {}), setAgentOrder() {},
  };
  s.fold(...folded);
  s.publish();
  s.saved = { ...s.saved, ...saved };
  s.view.init({}, cx);
  s.layOut();
  return s;
}

beforeEach(() => { setSystemTime(Date.now()); }); // only wait() moves the clock
afterEach(() => { setSystemTime(); });

// Not with Ports folded: it still takes the measured slack, and is sent its exact size, so it can loop (lib resizeTo).
describe("the column comes to rest at zoom 0.9 and 1.2, with 0 to 5 cards, at 24 heights, folded:", () => {
  for (const folded of [[], ["inbox"], ["spaces"], ["side-chats"], ["inbox", "spaces"], ["inbox", "side-chats"], ["spaces", "side-chats"], ["inbox", "spaces", "side-chats"]]) {
    test(folded.join(" and ") || "nothing", () => {
      const loops = [];
      for (const zoom of [0.9, 1.2]) for (let cards = 0; cards <= 5; cards++) for (let height = 780; height < 840; height += 2.5) {
        if (!sidebar({ zoom, height, cards, folded }).rests()) loops.push({ zoom, cards, height });
      }
      expect(loops).toEqual([]);
    });
  }
});

describe("a folded section a pixel off goes back to exactly its height, asked for once however often it's drawn:", () => {
  for (const zoom of ZOOMS) for (const id of IDS) for (const min of [undefined, 90]) {
    test(`${id} at zoom ${zoom}${min ? ", its node's min 90" : ""}`, () => {
      const s = sidebar({ zoom, folded: [id], mins: min ? { [id]: min } : {} }), exact = min ?? WANT[id][0];
      expect([s.rests(), s.sizes[id]]).toEqual([true, exact]);
      s.wait(1500);
      for (const off of [1, -1]) {
        s.log = [];
        s.move(id, exact + off);
        for (let i = 0; i < 5; i++) s.draw(); // on its way
        expect(s.asks(id)).toEqual([exact]);
        s.land(); s.layOut();
        expect([s.rests(), s.sizes[id], s.asks(id), s.saved["sidebar.sized"]]).toEqual([true, exact, [exact], undefined]);
      }
    });
  }
});

for (const zoom of ZOOMS) test(`folded and unfolded at zoom ${zoom}: the right sizes, then no more asks, and nothing saved`, () => {
  const s = sidebar({ zoom });
  s.rests();
  for (const folded of [["spaces"], ["spaces", "inbox"], ["inbox"], ["side-chats"], ["spaces", "side-chats"], ["ports"], []]) {
    s.fold(...folded);
    s.frames(2); // the wants come a little later
    s.publish();
    expect(s.rests()).toBe(true);
    for (const id of ["spaces", "side-chats", ...(folded.includes("ports") || !folded.length ? ["ports"] : [])]) { // else Ports has slack
      if (folded.includes(id)) expect([id, s.sizes[id]]).toEqual([id, WANT[id][0]]);
      else expect(Math.abs(s.sizes[id] - WANT[id][1])).toBeLessThanOrEqual(1);
    }
    s.wait(500); s.wait(1500);
    expect([s.rests(), s.saved["sidebar.sized"]]).toEqual([true, undefined]);
  }
});

describe("a slow drag with another section folded is never pulled back 2 px, and is saved within a pixel:", () => {
  const drag = (s, id, way, rest = s.sizes[id]) => {
    const start = s.sizes[id];
    for (let i = 1; i <= 9; i++) {
      const at = start + way * i; // where the pointer is
      s.move(id, at);
      s.frames(3);
      expect(Math.abs(s.sizes[id] - at)).toBeLessThanOrEqual(1);
      if (i > 1) expect(Math.abs((s.saved["sidebar.sized"]?.[id] ?? rest) - at)).toBeLessThanOrEqual(1); // what it would come back at
    }
  };
  const OTHER = { spaces: "side-chats", ports: "spaces", "side-chats": "spaces" };
  for (const zoom of ZOOMS) for (const id of IDS) for (const way of [1, -1]) {
    const folded = OTHER[id], name = `${id} at zoom ${zoom}, ${way > 0 ? "taller" : "shorter"}`;
    test(`${name}: ${folded}'s own dragged size stays as it was`, () => {
      const s = sidebar({ zoom, folded: [folded], saved: { "sidebar.sized": { [folded]: 120 } } });
      s.rests();
      drag(s, id, way);
      expect([s.saved["sidebar.sized"][folded], s.sizes[folded]]).toEqual([120, WANT[folded][0]]);
    });
    test(`${name}, just after a turn`, () => {
      const s = sidebar({ zoom });
      s.rests();
      s.fold(folded); s.frames(2); s.publish(); s.rests();
      s.wait(1100);
      drag(s, id, way);
    });
    for (const off of [1, -1]) test(`${name}, from ${off > 0 ? "a pixel over" : "a pixel under"}`, () => {
      const s = sidebar({ zoom, folded: [folded] });
      s.rests();
      const rest = s.sizes[id];
      s.move(id, rest + off); // too little to be a drag, or to be put back
      s.frames(3);
      expect(s.sizes[id]).toBe(rest + off);
      drag(s, id, way, rest);
    });
  }
});

describe("a size that's skipped leaves no trace:", () => {
  test("a drag of 2 px from a saved size a pixel short is saved", () => {
    const s = sidebar({ folded: ["side-chats"], sizes: { spaces: 249 } });
    expect([s.rests(), s.sizes.spaces, s.asks("spaces")]).toEqual([true, 249, []]);
    s.move("spaces", 251); s.frame();
    expect(s.saved["sidebar.sized"]).toEqual({ spaces: 251 });
  });
  test("it doesn't make a turn longer", () => {
    const s = sidebar();
    s.rests();
    s.fold("side-chats"); s.publish(); s.rests();
    s.saved = { ...s.saved, "spaces.want": 251 };
    s.wait(800); // a pixel more than Spaces has: skipped
    expect([s.sizes.spaces, s.asks("spaces")]).toEqual([250, []]);
    s.wait(300);
    s.move("spaces", 240); s.frame();
    expect(s.saved["sidebar.sized"]).toEqual({ spaces: 240 });
  });
  test("folded before its new want comes, it's still asked for its exact size, with another resize on its way", () => {
    const s = sidebar({ sizes: { ports: 104 } });
    for (const want of [110, 103]) { s.saved = { ...s.saved, "ports.want": want }; s.draw(); }
    expect(s.asks("ports")).toEqual([110]); // 103 was skipped
    s.fold("ports"); s.draw();
    expect(s.asks("ports")).toEqual([110, 103]);
  });
});

for (const zoom of ZOOMS) test(`hidden and shown, or started with saved sizes, at zoom ${zoom}: nothing is saved as a drag`, () => {
  const sized = { spaces: 220, ports: 120, "side-chats": 90 };
  for (const saved of [{}, { "sidebar.sized": sized }]) for (const folded of [[], ["spaces"], ["side-chats", "inbox"]]) {
    const s = sidebar({ zoom, folded, saved, sizes: { spaces: 221, ports: 119, "side-chats": 91 } });
    expect(s.rests()).toBe(true);
    s.fold("spaces", "side-chats"); s.publish();
    s.draw(); s.land(); // hidden as they land: nothing is drawn or measured
    setSystemTime(Date.now() + 60000);
    s.fold(...folded); s.publish(); // changed while hidden
    s.layOut(); // shown
    expect([s.rests(), s.saved["sidebar.sized"]]).toEqual([true, saved["sidebar.sized"]]);
    s.wait(1500);
    expect([s.rests(), s.saved["sidebar.sized"]]).toEqual([true, saved["sidebar.sized"]]);
  }
});

test("Ports and Side chats at 1 px that should be 0 are sent 0, once", () => {
  const s = sidebar({ sizes: { spaces: 387, ports: 1, "side-chats": 1 }, saved: { "spaces.want": 450, "ports.want": 0, "side-chats.want": 0 } });
  expect([s.rests(), s.sizes, s.log]).toEqual([true, { spaces: 387, ports: 0, "side-chats": 0 }, [["ports", 0], ["side-chats", 0]]]);
});
