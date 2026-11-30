// tabs-plus's panel keys and buttons with stand-ins for Herdr's modules (mods/stand-ins.js): both open a panel, and
// only Side's key (⌘⇧S) may start anything.
import { test, expect, beforeEach, describe } from "bun:test";
import { stand, colors } from "../stand-ins.js";
import { OVER } from "./keyboard-lib.js";
const { default: Tabs } = await import("./main.js");

// saved: what shared()/setShared() use. calls: every run() as [name] or [name, args]. orders: every setAgentOrder().
// sidebar: the layout's sidebar node (none by default). queue: the commands nextCommand hands out.
let ran, set, panel, body, saved, calls, orders, told, sidebar, queue, agentList, terminalList;
const cx = { spawn: (f) => f(cx), timer: { every() {} }, sleep: () => new Promise(() => {}), notify() {} };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
beforeEach(() => {
  ran = []; set = []; saved = {}; calls = []; orders = []; told = []; sidebar = undefined; queue = []; agentList = []; terminalList = [];
  panel = { id: "panel", hidden: true, size: { px: 400 } };
  body = { id: "panel-body", active: "files", children: ["files", "usage", "side"].map((id) => ({ id })) };
  stand.said = [];
  stand.herdr = { run: (name, args) => { ran.push([name, ...Object.values(args ?? {})].join(" ")); calls.push(args ? [name, args] : [name]); },
    setShared: (k, v) => { saved[k] = v; set.push([k, v?.id]); }, shared: (k) => saved[k],
    layout: () => ({ id: "root", children: [...(sidebar ? [{ id: "sidebar", ...sidebar }] : []), { ...panel, children: [body] }] }),
    nextCommand: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise(() => {})),
    setAgentOrder: (o) => orders.push(o), notify: (n) => told.push(n.title),
    theme: () => colors, spaces: () => [{ id: "s", tabs: [{ id: "t1", changed_at: 1 }, { id: "t2", changed_at: 9 }] }], panes: () => [], machines: () => [],
    focused: () => undefined, window: () => ({ platform: "linux" }), settings: () => ({ zoom: 1 }), keys: () => [{ action: "tabs-plus.rail", keys: "cmd-b" }],
    agents: () => agentList, terminals: () => terminalList };
});
const view = () => { const v = Object.create(Tabs.prototype); v.init({}, cx); return v; };
const drawWith = (side, v = view()) => { sidebar = side; calls.length = 0; v.render(cx); return [...calls]; };
const callsFor = async (command, side) => {
  sidebar = side; queue = [command]; calls.length = 0;
  view();
  await new Promise((r) => setTimeout(r, 0));
  return [...calls];
};
const saidWith = (side, blocked) => {
  agentList = Array.from({ length: blocked }, (_x, i) => ({ address: `a${i}`, status: "blocked", tab: "t1" }));
  stand.said = [];
  drawWith(side);
  return [...stand.said];
};
function open(...how) {
  const tabs = Object.create(Tabs.prototype);
  Object.assign(tabs, { remember() {}, widthOf: () => 400 });
  ran.length = set.length = 0;
  tabs.toggle(...how);
  return { sent: ran.filter((r) => !r.startsWith("layout.")), set: [...set], shown: ran.includes("layout.show panel") };
}

test("Side: its key asks Side, once, instead of the opened signal; its button, and every other panel, only signal", () => {
  expect(open("side", true)).toEqual({ sent: ["side.open"], set: [], shown: true });
  expect(open("side")).toEqual({ sent: [], set: [["emergence.opened", "side"]], shown: true });
  expect(open("usage", true)).toEqual({ sent: [], set: [["emergence.opened", "usage"]], shown: true });
});

test("Side: the key that closes the panel asks for nothing", () => {
  panel.hidden = false;
  body.active = "side";
  expect(open("side", true)).toEqual({ sent: [], set: [], shown: false });
  expect(ran).toEqual(["layout.hide panel"]);
});

test("⌘B: one press hides an open sidebar, and never moves the keyboard itself", async () => {
  saved["spaces.cursor"] = { id: "x" };
  expect(await callsFor("rail", { size: { px: 300 } })).toEqual([["layout.hide", { id: "sidebar" }]]);
  expect([saved["sidebar.width"], saved["spaces.cursor"], saved["inbox.cursor"]]).toEqual([300, null, undefined]); // inbox.cursor was already unset
});
test("⌘B: one press shows a hidden one at its last open width, and asks Spaces to take the keyboard", async () => {
  saved["sidebar.width"] = 300;
  expect(await callsFor("rail", { size: { px: 48 }, hidden: true })).toEqual([["layout.show", { id: "brand" }], ["layout.show", { id: "spaces" }],
    ["layout.show", { id: "sidebar-footer" }], ["layout.resize", { id: "sidebar", px: 300 }], ["layout.show", { id: "sidebar" }]]);
  expect(saved["emergence.opened"]).toMatchObject({ id: "spaces-plus" });
});
test("⌘⇧I opens a hidden sidebar and asks the Inbox to take the keyboard; with it open, it sends inbox.focus as today", async () => {
  expect(await callsFor("attention", { size: { px: 268 }, hidden: true })).toContainEqual(["layout.show", { id: "sidebar" }]);
  expect(saved["emergence.opened"]).toMatchObject({ id: "inbox" });
  expect(await callsFor("attention", { size: { px: 268 } })).toEqual([["inbox.focus"]]);
});
test("hide and show never ask anyone to take the keyboard", async () => {
  await callsFor("hide", { size: { px: 268 } });
  await callsFor("show", { size: { px: 268 }, hidden: true });
  expect(saved["emergence.opened"]).toBeUndefined();
  expect(calls).toContainEqual(["layout.show", { id: "sidebar" }]);
});
test("hide on a hidden sidebar and show on an open one do nothing", async () => {
  expect(await callsFor("hide", { size: { px: 268 }, hidden: true })).toEqual([]);
  expect(await callsFor("show", { size: { px: 268 } })).toEqual([]);
});

describe("sections folded to their headings (shared sidebar.folds)", () => {
  const hidden = { size: { px: 268 }, hidden: true }, SHOW = ["layout.show", { id: "sidebar" }];
  const wrote = (key) => set.map(([k]) => k).filter((k) => k === key).length;
  // Where each write to the folds came: before how many run()s.
  const foldedAt = () => {
    const at = [], write = stand.herdr.setShared;
    stand.herdr.setShared = (k, v) => { if (k === "sidebar.folds") at.push(calls.length); write(k, v); };
    return at;
  };
  test("⌘B with Spaces folded shows a hidden sidebar, asks no one to take the keyboard, and leaves the fold", async () => {
    saved["sidebar.folds"] = { spaces: true, ports: true };
    expect(await callsFor("rail", hidden)).toContainEqual(SHOW);
    expect([saved["emergence.opened"], typeof saved["sidebar.shown"], saved["sidebar.folds"], wrote("sidebar.folds")]).toEqual([undefined, "number", { spaces: true, ports: true }, 0]);
    expect(await callsFor("rail", { size: { px: 268 } })).toEqual([["layout.hide", { id: "sidebar" }]]);
    expect(wrote("sidebar.folds")).toBe(0);
  });
  test("⌘B with another section folded, malformed folds, or the old sidebar.folded: Spaces takes the keyboard", async () => {
    for (const folds of [{ inbox: true, ports: true }, "spaces", ["spaces"], { spaces: "yes" }, null]) {
      saved = { "sidebar.folds": folds, "sidebar.folded": { spaces: true } };
      await callsFor("rail", hidden);
      expect([saved["emergence.opened"]?.id, saved["sidebar.folds"]]).toEqual(["spaces-plus", folds]);
    }
  });
  test("⌘⇧I with the Inbox folded and the sidebar hidden unfolds it before anything is shown, even under a dialog", async () => {
    for (const over of [undefined, { at: 5, open: true }]) {
      saved = { "sidebar.folds": { inbox: true, spaces: true } };
      const at = foldedAt();
      calls.length = 0;
      queue = ["attention"];
      sidebar = hidden;
      view();
      saved[OVER] = over; // opened once this has started (starting closes an old one), before the command comes
      await new Promise((r) => setTimeout(r, 0));
      expect(calls).toContainEqual(SHOW);
      expect([saved["sidebar.folds"], at, saved["emergence.opened"].id, saved[OVER]]).toEqual([{ spaces: true }, [0], "inbox", over]);
    }
  });
  test("⌘⇧I with the Inbox open, or malformed folds, writes no fold", async () => {
    for (const folds of [undefined, { spaces: true }, "dots", { inbox: "yes" }]) {
      saved = { "sidebar.folds": folds }; set.length = 0;
      await callsFor("attention", hidden);
      expect([saved["emergence.opened"].id, wrote("sidebar.folds")]).toEqual(["inbox", 0]);
    }
  });
  test("⌘⇧I with the sidebar open, or none in the layout, leaves the fold to the Inbox's own focus", async () => {
    saved["sidebar.folds"] = { inbox: true };
    for (const side of [{ size: { px: 268 } }, undefined]) expect(await callsFor("attention", side)).toEqual([["inbox.focus"]]);
    expect(wrote("sidebar.folds")).toBe(0);
  });
  test("⌘⇧I with the Inbox folded and switched off unfolds nothing; nor do hide and show", async () => {
    saved = { "sidebar.folds": { inbox: true, spaces: true }, "sidebar.off": { inbox: true } };
    for (const side of [hidden, { size: { px: 268 } }]) await callsFor("attention", side);
    saved["sidebar.off"] = {};
    await callsFor("show", hidden);
    await callsFor("hide", { size: { px: 268 } });
    expect([saved["sidebar.folds"], wrote("sidebar.folds"), saved["emergence.opened"]]).toEqual([{ inbox: true, spaces: true }, 0, undefined]);
  });
});

describe("⌘⇧I with the Inbox off", () => {
  const sub = (address, status) => ({ address, status, state: "live", parent: "a", program: { agent: true }, cwd: "/r" });
  beforeEach(() => { saved["sidebar.off"] = { inbox: true }; });
  test("hidden: a blocked agent before a newer finished one, with no sidebar and no inbox.next", async () => {
    agentList = [{ address: "d", status: "done", tab: "t2" }, { address: "b", status: "blocked", tab: "t1" }];
    expect(await callsFor("attention", { hidden: true })).toEqual([["agent.focus", { terminal: "b" }], ["pane.focus", { terminal: "b" }]]);
  });
  test("hidden: a sub-agent's terminal is peeked at", async () => {
    terminalList = [sub("s", "blocked")];
    expect(await callsFor("attention", { hidden: true })).toEqual([["terminal.peek", { terminal: "s" }]]);
  });
  test("hidden: with none waiting it says so", async () => {
    expect(await callsFor("attention", { hidden: true })).toEqual([]);
    expect(told).toEqual(["No agent needs you"]);
  });
  test("open: it sends inbox.next as today", async () => {
    expect(await callsFor("attention", { size: { px: 268 } })).toEqual([["inbox.next"]]);
  });
});

describe("the agent order", () => {
  const blocked = (address) => ({ address, status: "blocked", tab: "t1" });
  test("hidden: set once for the same agents, again when one changes", () => {
    const v = view();
    agentList = [blocked("a")];
    drawWith({ hidden: true }, v); drawWith({ hidden: true }, v);
    expect(orders).toEqual([["a"]]);
    agentList = [blocked("a"), blocked("b")];
    drawWith({ hidden: true }, v);
    expect(orders).toEqual([["a"], ["a", "b"]]);
  });
  test("open: tabs-plus never sets it, and the next hide sets it again even if the same", () => {
    const v = view();
    agentList = [blocked("a")];
    drawWith({ hidden: true }, v);
    drawWith({ size: { px: 268 } }, v);
    expect(orders).toEqual([["a"]]);
    drawWith({ hidden: true }, v);
    expect(orders).toEqual([["a"], ["a"]]);
  });
});

describe("no sidebar node in the layout", () => {
  test("rail, hide and show do nothing at all", async () => {
    for (const c of ["rail", "hide", "show"]) expect(await callsFor(c, undefined)).toEqual([]);
    expect(saved).toEqual({});
  });
  test("attention only sends inbox.focus (inbox.next with the Inbox off), and writes nothing", async () => {
    expect(await callsFor("attention", undefined)).toEqual([["inbox.focus"]]);
    saved["sidebar.off"] = { inbox: true };
    expect(await callsFor("attention", undefined)).toEqual([["inbox.next"]]);
    expect(saved["emergence.opened"]).toBeUndefined();
  });
  test("no agent order, and neither hidden-only control, even with a blocked agent", () => {
    agentList = [{ address: "a", status: "blocked", tab: "t1" }];
    stand.clicks = {};
    expect(saidWith(undefined, 1).join()).not.toContain("need");
    expect(orders).toEqual([]);
    expect(stand.clicks["sidebar-show"]).toBeUndefined();
    expect(stand.clicks["sidebar-needs"]).toBeUndefined();
  });
});

test("an old rail or dots width is hidden once, and never saved as the open width", () => {
  const first = drawWith({ size: { px: 48 } });
  expect(first).toEqual([["layout.hide", { id: "sidebar" }]]);
  expect(saved["sidebar.width"]).toBeUndefined();
  expect(drawWith({ size: { px: 48 }, hidden: true })).toEqual([]);
});

describe("folded: hidden once each time the sidebar becomes folded", () => {
  const hides = (calls) => calls.filter(([n]) => n === "layout.hide").length;
  test("two folded draws on the same view send one hide; folded, hidden, folded again sends a second", () => {
    const v = view();
    expect(hides(drawWith({ size: { px: 48 } }, v))).toBe(1);
    expect(hides(drawWith({ size: { px: 48 } }, v))).toBe(0);
    expect(hides(drawWith({ size: { px: 48 }, hidden: true }, v))).toBe(0);
    expect(hides(drawWith({ size: { px: 20 } }, v))).toBe(1);
    expect(saved["sidebar.width"]).toBeUndefined();
  });
  test("a width of 199 counts as folded and is never saved as the open width", () => {
    expect(drawWith({ size: { px: 199 } })).toEqual([["layout.hide", { id: "sidebar" }]]);
    expect(saved["sidebar.width"]).toBeUndefined();
  });
  test("cursors already null aren't written again", () => {
    drawWith({ size: { px: 48 } });
    expect(set.filter(([k]) => k.endsWith(".cursor"))).toEqual([]);
    saved["spaces.cursor"] = { id: "x" };
    drawWith({ size: { px: 48 } });
    expect(set.filter(([k]) => k.endsWith(".cursor")).map(([k]) => k)).toEqual(["spaces.cursor"]);
  });
});

describe("an open sidebar with its top row or footer hidden (saved folded, then dragged out): each is shown, once each time", () => {
  const SHOW = { brand: ["layout.show", { id: "brand" }], footer: ["layout.show", { id: "sidebar-footer" }] };
  const block = (id, hidden) => ({ id, ...(hidden && { hidden }) }); // a shown block has no `hidden` key
  const withBlocks = (brand, footer, over = {}) => ({ size: { px: 268 }, ...over, children: [block("brand", brand), block("spaces", true), block("sidebar-footer", footer)] });
  test("both hidden: one show each, however long layout() takes to catch up, and nothing else", () => {
    const v = view();
    expect(drawWith(withBlocks(true, true), v)).toEqual([SHOW.brand, SHOW.footer]);
    expect(drawWith(withBlocks(true, true), v)).toEqual([]);
    expect(drawWith(withBlocks(false, true), v)).toEqual([]); // only the first has landed
    expect(drawWith(withBlocks(false, false), v)).toEqual([]);
    expect(set).toEqual([]);
  });
  test("only one hidden: only that one is shown", () => {
    expect(drawWith(withBlocks(true, false))).toEqual([SHOW.brand]);
    expect(drawWith(withBlocks(false, true))).toEqual([SHOW.footer]);
    expect(set).toEqual([]);
  });
  test("once both are showing, one hidden again is shown again", () => {
    const v = view();
    drawWith(withBlocks(true, true), v); drawWith(withBlocks(false, false), v);
    expect(drawWith(withBlocks(false, true), v)).toEqual([SHOW.footer]);
    expect(drawWith(withBlocks(false, true), v)).toEqual([]);
  });
  test("a sidebar hidden or folded, then open again with one still hidden: it's shown again", () => {
    for (const away of [{ hidden: true }, { size: { px: 199 } }]) {
      const v = view();
      drawWith(withBlocks(true, false), v); drawWith(withBlocks(true, false, away), v);
      expect(drawWith(withBlocks(true, false), v)).toEqual([SHOW.brand]);
      expect(drawWith(withBlocks(true, false), v)).toEqual([]);
    }
  });
  test("hidden, folded or no sidebar: neither is shown (folded, its one hide is all that's sent)", () => {
    expect(drawWith(withBlocks(true, true, { hidden: true }))).toEqual([]);
    expect(drawWith(withBlocks(true, true, { size: { px: 199 } }))).toEqual([["layout.hide", { id: "sidebar" }]]);
    stand.herdr.layout = () => ({ id: "root", children: [...withBlocks(true, true).children, { ...panel, children: [body] }] });
    expect(drawWith(undefined)).toEqual([]);
    expect(set.filter(([k]) => k.startsWith("sidebar.") || k.startsWith("emergence."))).toEqual([]);
  });
  test("neither hidden, or neither in the layout: nothing is sent", () => {
    expect(drawWith(withBlocks(false, false))).toEqual([]);
    expect(drawWith({ size: { px: 268 } })).toEqual([]);
    expect(set).toEqual([]);
  });
  test("shown with ⌘B while layout() still says they're hidden: one repeat each, never a loop", async () => {
    sidebar = withBlocks(true, true, { hidden: true }); queue = ["rail"];
    const v = view();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toContainEqual(SHOW.brand);
    expect(drawWith(withBlocks(true, true), v)).toEqual([SHOW.brand, SHOW.footer]);
    for (let draws = 0; draws < 3; draws++) expect(drawWith(withBlocks(true, true), v)).toEqual([]);
  });

  // Each block on its own, as seen live: the second one hidden while layout() still has the first hidden.
  const hidden = (...ids) => withBlocks(ids.includes("brand"), ids.includes("sidebar-footer"));
  const without = (id, side) => ({ ...side, children: side.children.filter((c) => c.id !== id) });
  const show = (id) => ["layout.show", { id }];
  describe.each([["brand", "sidebar-footer"], ["sidebar-footer", "brand"]])("%s hidden first, then %s", (first, second) => {
    test("the second is shown too, and neither is shown twice", () => {
      const v = view();
      expect(drawWith(hidden(first), v)).toEqual([show(first)]);
      expect(drawWith(hidden(first, second), v)).toEqual([show(second)]);
      for (let draws = 0; draws < 3; draws++) expect(drawWith(hidden(first, second), v)).toEqual([]);
      for (let draws = 0; draws < 2; draws++) expect(drawWith(hidden(second), v)).toEqual([]); // the first has landed
      expect(drawWith(hidden(), v)).toEqual([]);
      expect(set).toEqual([]);
    });
    test("the second back and hidden again before the first lands: only the second is shown again", () => {
      const v = view();
      drawWith(hidden(first), v); drawWith(hidden(first, second), v);
      expect(drawWith(hidden(first), v)).toEqual([]); // the second has landed
      expect(drawWith(hidden(first, second), v)).toEqual([show(second)]);
      expect(drawWith(hidden(first, second), v)).toEqual([]);
    });
    test("the first gone from the layout before its show lands, then back and hidden: only it is shown again", () => {
      const v = view();
      drawWith(hidden(first, second), v);
      expect(drawWith(without(first, hidden(second)), v)).toEqual([]);
      expect(drawWith(hidden(first, second), v)).toEqual([show(first)]);
      expect(drawWith(hidden(first, second), v)).toEqual([]);
    });
    test("only the first's show sent, then the sidebar hidden, folded or gone: open again with both hidden, one show each", () => {
      for (const away of [{ ...hidden(first, second), hidden: true }, { ...hidden(first, second), size: { px: 199 } }, undefined]) {
        const v = view();
        expect(drawWith(hidden(first), v)).toEqual([show(first)]);
        drawWith(away, v);
        expect(drawWith(hidden(first, second), v)).toEqual([SHOW.brand, SHOW.footer]);
        expect(drawWith(hidden(first, second), v)).toEqual([]);
      }
    });
  });
});

describe("sidebar.shown: written on every show of a hidden sidebar, never on hide", () => {
  test("rail, attention and show each write it, before any layout.show", async () => {
    for (const c of ["rail", "attention", "show"]) {
      saved = {}; set.length = 0;
      await callsFor(c, { size: { px: 268 }, hidden: true });
      expect(typeof saved["sidebar.shown"]).toBe("number");
      expect(set.map(([k]) => k)[0]).toBe("sidebar.shown");
    }
  });
  test("hide, an open sidebar, and a layout with no sidebar never write it", async () => {
    await callsFor("hide", { size: { px: 268 } });
    await callsFor("rail", { size: { px: 268 } });
    await callsFor("attention", { size: { px: 268 } });
    for (const c of ["rail", "attention", "show"]) await callsFor(c, undefined);
    expect(saved["sidebar.shown"]).toBeUndefined();
  });
});

test("the bar says who needs you only while the sidebar is hidden", () => {
  expect(saidWith({ hidden: true }, 1)).toContain("1 needs you");
  expect(saidWith({ hidden: true }, 0).join()).not.toContain("need");
  expect(saidWith({ hidden: false, size: { px: 268 } }, 1).join()).not.toContain("needs you");
});

test("the hidden-only controls: the button shows the sidebar and names its key, the label runs attention", () => {
  stand.clicks = {};
  saidWith({ hidden: true }, 2);
  calls.length = 0;
  stand.clicks["sidebar-show"]();
  stand.clicks["sidebar-needs"]();
  expect(calls).toEqual([["tabs-plus.rail"], ["tabs-plus.attention"]]);
  stand.clicks = {};
  saidWith({ hidden: false, size: { px: 268 } }, 2);
  expect(stand.clicks["sidebar-show"]).toBeUndefined();
});

describe("start-up: a dialog signal left open by a crash", () => {
  const overWrites = () => set.filter(([k]) => k === OVER);
  test("an open one is closed once, as moved on", () => {
    saved[OVER] = { at: 5, open: true };
    view();
    expect(overWrites()).toHaveLength(1);
    expect(saved[OVER]).toMatchObject({ open: false, went: true });
  });
  test("a closed one, or none, is left alone", () => {
    saved[OVER] = { at: 5, open: false, went: false };
    view();
    expect(overWrites()).toEqual([]);
    delete saved[OVER];
    view();
    expect(overWrites()).toEqual([]);
  });
});
