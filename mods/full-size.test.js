// PR review's full size when tabs-plus shows the sidebar: the real tabs-plus (its init(), commands and draws) and the
// real widen() and its button, with stand-ins for Herdr's modules (mods/stand-ins.js). Every run() and setShared()
// counts at once, in order, but layout() and shared() can each be some draws behind (late), as in Herdr.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand, colors, initCx } from "./stand-ins.js";
import { byId, val, tick } from "./sidebar-setup.js";
const { default: Tabs } = await import("./tabs-plus/main.js");
const { default: PrReview } = await import("./pr-review/main.js");

globalThis.localStorage ??= { getItem: () => null, setItem() {} };

const START = Date.now(), DRAW = 16, SETTLED = 12; // ms a draw, and draws for everything to land
const SIDE = 300, OWN = 860, DRAGGED = 700; // px: the sidebar, PRs' usual width, and what it was dragged to just before full size
const FULL = 2000 - 25 - SIDE, FULL_TIP = "Full size, beside the agent", BACK_TIP = "Back to the panel";
const LATE = [0, 1, 3].flatMap((layout) => [0, 1, 3].map((shared) => ({ layout, shared })));
// now: how things really are. past: how they were at each draw. wrote: each key shared and command run, in order.
// lost: nothing a command asks for happens.
let now, past, late, width, tabs, pr, cx, next, ran, wrote, lost, realWindow;
const seen = (behind) => (behind ? past.at(-behind) ?? past[0] : now);
const put = (id, to) => { now = { ...now, [id]: { ...now[id], ...to } }; };
const clock = (ms) => setSystemTime(Date.now() + ms);

const COMMANDS = {
  "layout.hide": ({ id }) => id in now && put(id, { hidden: true }),
  "layout.show": ({ id }) => id in now && put(id, { hidden: false }),
  "layout.resize": ({ id, px }) => put(id, { px }),
  "layout.select": ({ child }) => put("body", { active: child }),
};
const layout = () => {
  const { sidebar, panel, body } = seen(late.layout), node = (id, n, more) => ({ id, size: { px: n.px }, ...(n.hidden && { hidden: true }), ...more });
  return { id: "root", children: [node("sidebar", sidebar),
    node("panel", panel, { children: [{ id: "panel-body", active: body.active, children: [{ id: "files" }, { id: "prs" }] }] })] };
};

async function start(over = {}) {
  setSystemTime(START);
  now = { sidebar: { px: SIDE }, panel: { px: DRAGGED }, body: { active: "prs" }, space: { id: "s1" }, shared: { "sidebar.width": SIDE, "pr-review.wide": false }, ...over };
  past = [now]; late = { layout: 0, shared: 0 }; width = 2000; ran = []; wrote = []; lost = false;
  stand.herdr = { layout, shared: (k) => seen(late.shared).shared[k], setShared: (k, v) => { wrote.push(k); put("shared", { [k]: v }); },
    run: (name, args) => { ran.push(args ? [name, args] : [name]); wrote.push(name); if (!lost) COMMANDS[name]?.(args); if (name.startsWith("tabs-plus.")) sent.push(name.slice(10)); },
    nextCommand: () => new Promise((r) => { next = r; }), setAgentOrder() {}, notify() {}, theme: () => colors, panes: () => [], machines: () => [],
    spaces: () => [{ id: "s1", tabs: [] }, { id: "s2", tabs: [] }].map((s) => ({ ...s, active: s.id === now.space.id })),
    focused: () => ({ pane: "p1" }), window: () => ({ platform: "linux" }), settings: () => ({ zoom: 1 }), keys: () => [],
    agents: () => [{ address: "a", status: "blocked", tab: "t" }], terminals: () => [] };
  const sent = (start.sent = []);
  cx = Object.assign(initCx(), { sleep: () => new Promise(() => {}) });
  tabs = Object.create(Tabs.prototype);
  tabs.init({}, cx);
  Object.assign(tabs, { widths: {}, panels: { s1: "prs", s2: "files" } });
  pr = Object.assign(Object.create(PrReview.prototype), { zoom: 1, panel: true });
  await draw();
}
// The commands sent to tabs-plus arrive: each in turn, with no draw between.
const arrive = async () => { while (start.sent.length) { next(start.sent.shift()); await tick(); } };
const command = async (name) => { start.sent.push(name); await arrive(); };
const button = () => byId(pr.header(colors, null, "list"), "pr-widen");
const tip = () => val(button(), "tooltip");
const draw = async () => { past = [...past, now]; tabs.render(cx); await arrive(); clock(DRAW); return tip(); };
const settle = async (check = () => {}) => { const tips = []; for (let i = 0; i < SETTLED; i++) { check(); tips.push(await draw()); check(); } return tips; };
const press = async () => { val(button(), "on_click")({}, cx); await arrive(); };
const full = async () => { await press(); const tips = await settle(); clock(1000); return tips; };
const resizes = () => ran.filter(([name, a]) => name === "layout.resize" && a.id === "panel").map(([, a]) => a.px);
const terminal = () => width - 25 - now.panel.px - (now.sidebar.hidden ? 0 : now.sidebar.px);
const ownIn = (w) => Math.min(OWN, w - SIDE - 25 - 200); // with the sidebar open
// What remember() would save as the PRs width now, changing nothing.
const wouldSave = () => {
  const root = layout(), panel = root.children[1], copy = Object.assign(Object.create(Tabs.prototype), tabs, { widths: {} });
  copy.remember(panel, panel.children[0]);
  return copy.widths.prs;
};
const neverFull = () => expect([undefined, ownIn(width), OWN]).toContain(wouldSave());
const WAYS = { "⌘B, or the show button": "rail", "⌘⇧I, or \"N needs you\"": "attention" };

beforeEach(async () => {
  realWindow = globalThis.window;
  globalThis.window = { viewport_size: () => ({ width, height: 1000 }) };
  await start();
});
afterEach(() => { setSystemTime(); globalThis.window = realWindow; });

describe.each(LATE)("layout() $layout and shared() $shared draws late", (behind) => {
  const begin = async (over) => { await start(over); late = behind; };

  test("full size and back: only widen() sizes the panel, the button never says the wrong thing, and no one takes the keyboard", async () => {
    for (const hidden of [false, true]) {
      await begin({ sidebar: { px: SIDE, hidden } });
      for (const _ of "12") { // the second time, shared() has an old false from the first
        ran = []; wrote = [];
        expect(new Set(await full())).toEqual(new Set([BACK_TIP]));
        expect([now.panel.px, now.sidebar.hidden, now.shared["pr-review.wide"], resizes()]).toEqual([FULL, true, true, [FULL]]);
        await press();
        expect([tip(), ...await settle()]).toEqual(Array(SETTLED + 1).fill(FULL_TIP));
        expect([now.panel.px, now.sidebar.hidden, now.shared["pr-review.wide"], resizes()]).toEqual([DRAGGED, hidden, false, [FULL, DRAGGED]]);
        expect([ran.filter(([c]) => c === "pane.focus"), wrote.includes("emergence.opened")]).toEqual([[], false]);
        clock(1000);
      }
    }
  });

  test.each(Object.entries(WAYS))("%s: the panel comes back once, whatever size the window is now, and its full width is never saved", async (_way, name) => {
    for (const w of [2000, 2600, 1800, 1500, 1200]) for (const hidden of [false, true]) {
      await begin({ sidebar: { px: SIDE, hidden } });
      await full();
      width = w;
      await draw();
      ran = [];
      await command(name);
      neverFull();
      const tips = await settle(neverFull);
      expect([w, now.sidebar.hidden, now.panel.px, now.shared["pr-review.wide"]]).toEqual([w, false, ownIn(w), false]);
      expect([w, ...resizes()]).toEqual([w, ownIn(w)]); // asked for once, and never another width
      expect(tips.lastIndexOf(BACK_TIP)).toBeLessThan(behind.shared); // until shared() has it, then always FULL_TIP
      ran = [];
      await settle(neverFull);
      expect(resizes()).toEqual([]); // and it's over
    }
  });

  test("closed, switched, or another space, straight after: its full width isn't saved, and the other panel has its own", async () => {
    for (const w of [2000, 2600]) for (const what of ["prs", "files", "space"]) for (let draws = 0; draws < 9; draws++) {
      await begin();
      await full();
      width = w;
      await command("rail");
      for (let i = 0; i < draws; i++) await draw();
      if (what === "space") now = { ...now, space: { id: "s2" } };
      else await command(what);
      await settle(neverFull);
      expect([undefined, ownIn(w)]).toContain(tabs.widths.prs);
      if (what === "prs") {
        expect([w, draws, now.panel.hidden]).toEqual([w, draws, true]);
        await command("prs"); // opened again
        await settle(neverFull);
        expect([w, draws, now.panel.hidden, now.panel.px]).toEqual([w, draws, false, ownIn(w)]);
      } else expect([w, what, draws, now.body.active, now.panel.px]).toEqual([w, what, draws, "files", 368]);
    }
  });

  test("the sidebar opened and closed again, however soon: it stays closed, and the panel keeps its usual width", async () => {
    for (const w of [2000, 2600]) for (let draws = 0; draws < 8; draws++) {
      await begin();
      await full();
      width = w;
      await command("rail");
      for (let i = 0; i < draws; i++) await draw();
      const closes = !layout().children[0].hidden; // with layout() behind, ⌘B finds it hidden, and shows it again
      await command("rail");
      const tips = await settle(neverFull);
      expect([w, draws, now.sidebar.hidden, now.panel.px, tips.at(-1)]).toEqual([w, draws, closes, OWN, FULL_TIP]);
      if (!closes) continue;
      clock(1000);
      ran = []; // the next full size and back: as they are now
      await full();
      expect([now.panel.px, now.sidebar.hidden]).toEqual([w - 25 - SIDE, true]);
      await press();
      await settle();
      expect([now.panel.px, now.sidebar.hidden]).toEqual([OWN, true]);
    }
  });

  test("a press after that, however soon: never no room for the terminal, and going back never goes to the full width", async () => {
    for (let draws = 0; draws < 8; draws++) {
      await begin();
      await full();
      await command("rail");
      for (let i = 0; i < draws; i++) await draw();
      await press();
      await settle();
      expect([draws, terminal() >= 200]).toEqual([draws, true]);
      clock(1000);
      if (tip() === FULL_TIP) await full(); // it went back, or was too soon to count
      expect([draws, now.panel.px, now.sidebar.hidden, tip()]).toEqual([draws, FULL, true, BACK_TIP]);
      await press();
      await settle();
      expect([OWN, DRAGGED]).toContain(now.panel.px);
      expect([draws, now.sidebar.hidden, tip()]).toEqual([draws, false, FULL_TIP]);
    }
  });

  test("with another panel showing: it keeps its width, and PRs opens at its own", async () => {
    await begin();
    await full();
    await command("files");
    await settle();
    ran = [];
    await command("rail");
    expect(new Set((await settle()).slice(behind.shared))).toEqual(new Set([FULL_TIP]));
    expect([resizes(), now.panel.px, now.shared["pr-review.wide"], tabs.widths.prs]).toEqual([[], 368, false, undefined]);
    await command("prs");
    await settle();
    expect([now.panel.px, tabs.widths.files, tabs.widths.prs]).toEqual([OWN, 368, undefined]);
  });
});

test.each(Object.entries(WAYS))("%s ends it after sharing sidebar.shown, and before any command; with none to end, it shares nothing about it", async (_way, name) => {
  const before = () => wrote.slice(0, wrote.findIndex((w) => w.startsWith("layout.")));
  await full();
  wrote = [];
  await command(name);
  expect(before()).toEqual(["sidebar.shown", "pr-review.wide", "emergence.opened"]);
  await settle();
  await command("hide");
  wrote = [];
  await command(name);
  expect(before()).toEqual(["sidebar.shown", "emergence.opened"]);
});

test("tabs-plus.show, run by itself, ends it too", async () => {
  await full();
  await command("show");
  await settle(neverFull);
  expect([now.sidebar.hidden, now.panel.px, tip(), ran.filter(([c]) => c === "pane.focus")]).toEqual([false, OWN, FULL_TIP, []]);
});

test("Herdr loses the resize: after 1 s, the check for too wide a panel asks again", async () => {
  await full();
  await command("rail");
  ran = [];
  lost = true;
  await settle();
  expect([now.panel.px, resizes()]).toEqual([FULL, [OWN]]);
  lost = false;
  clock(1000);
  await settle(neverFull);
  expect(now.panel.px).toBe(OWN);
});

test("Herdr covered, so nothing is drawn: opened and closed by command, the panel still has its usual width", async () => {
  late = { layout: 0, shared: 3 };
  await full();
  await command("rail");
  await command("rail");
  expect([now.sidebar.hidden, now.panel.px]).toEqual([true, OWN]);
});

test("the next press after that, once it's back, goes to full size, and back again to the width and sidebar as they were", async () => {
  await full();
  await command("rail");
  await settle();
  put("panel", { px: 640 }); // dragged since
  await draw();
  expect(tip()).toBe(FULL_TIP);
  await full();
  expect([now.panel.px, now.sidebar.hidden, tip()]).toEqual([FULL, true, BACK_TIP]);
  await press();
  await settle();
  expect([now.panel.px, now.sidebar.hidden, tip()]).toEqual([640, false, FULL_TIP]);
});

test("ended within 500 ms of going full: the button says so, and a press counts from 500 ms", async () => {
  await press();
  for (let i = 0; i < 4; i++) await draw();
  await command("rail");
  expect((await settle()).at(-1)).toBe(FULL_TIP);
  ran = [];
  setSystemTime(START + DRAW + 499);
  await press();
  expect(ran).toEqual([]);
  setSystemTime(START + DRAW + 500);
  await press();
  expect(resizes()).toEqual([FULL]);
});

test("the panel dragged at full size, and another panel as wide as it: only PRs comes back, and only once", async () => {
  await full();
  put("panel", { px: 1300 });
  await settle();
  await command("rail");
  await settle();
  expect(now.panel.px).toBe(OWN);
  put("panel", { px: 1300 }); // dragged there by hand: a choice
  await settle();
  expect([now.panel.px, wouldSave()]).toEqual([1300, 1300]);
});

test("PRs' usual width is the full one, and the window has grown: it's left alone, and never asked for again and again", async () => {
  tabs.widths = { prs: FULL };
  await full();
  width = 2600;
  ran = [];
  await command("rail");
  await settle();
  expect([now.panel.px, resizes()]).toEqual([FULL, []]);
  clock(1000);
  await press();
  expect(resizes()).toEqual([2600 - 25 - SIDE]); // the button still works
});

describe("a reload at full size is as it was", () => {
  test("tabs-plus: still full size, and back works", async () => {
    await full();
    tabs = Object.create(Tabs.prototype);
    tabs.init({}, cx);
    Object.assign(tabs, { widths: {}, panels: { s1: "prs" } });
    await settle();
    expect([now.panel.px, wouldSave(), tip()]).toEqual([FULL, undefined, BACK_TIP]);
    await press();
    await settle();
    expect([now.panel.px, now.sidebar.hidden]).toEqual([DRAGGED, false]);
  });
  test("PR review, which ends it as it starts: the width stays, and so does the sidebar until it's shown", async () => {
    await full(); // one ended by the sidebar first, which must leave nothing behind
    await command("rail");
    await settle();
    clock(1000);
    await full();
    stand.herdr.setShared("pr-review.wide", false); // its init()
    pr = Object.assign(Object.create(PrReview.prototype), { zoom: 1, panel: true });
    await settle();
    expect([now.panel.px, now.sidebar.hidden, wouldSave(), tip()]).toEqual([FULL, true, FULL, FULL_TIP]);
    await command("rail");
    await settle();
    expect([now.panel.px, now.sidebar.hidden]).toEqual([OWN, false]);
  });
});
