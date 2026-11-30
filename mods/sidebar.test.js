// The sidebar's sections draw to one rhythm (Spaces' rows are a little shorter), but mods can't import each other, so
// each keeps its own copy of the sizes. This holds the copies together: change one and this fails until the others match.
import { describe, test, expect } from "bun:test";
import { stand, colors, initCx } from "./stand-ins.js";
import * as spaces from "./spaces-plus/lib.js";
import * as inbox from "./inbox/lib.js";
import * as side from "./side-chats/lib.js";
import * as ports from "./ports/lib.js";

test("the sidebar's sections share a header, a row, an empty line, a foot and the room under a list", () => {
  for (const m of [inbox, side, ports]) {
    expect(m.HEADER_H).toBe(41);
    expect(m.EMPTY_H).toBe(32);
  }
  for (const m of [inbox, side, ports]) expect(m.ROW_H).toBe(30);
  expect([spaces.ROW_H, spaces.SUB_ROW_H]).toEqual([28, 28]); // Spaces' own: quieter rows, all one height
  expect(ports.FOOT_H).toBe(inbox.FOOT_H);
  expect(spaces.LIST_PAD).toBe(inbox.LIST_PAD);
});

// tabs-plus hides a sidebar narrower than 200 px (an old saved 48 or 20, or its edge dragged in), but its sections can
// be drawn at that width first. Each real section is drawn with something of everything it lists and the keyboard in
// it, with stand-ins for Herdr's modules (mods/stand-ins.js): the width must change nothing.
const REPO = JSON.stringify([null, "/r/shop/.git"]);
const program = { agent: true, key: "claude", name: "Claude Code" };
const SECTIONS = {
  "spaces-plus": {
    has: { // a repo with a worktree, and a machine in each state
      git: { [JSON.stringify([null, "/r/shop"])]: { name: "shop", branch: "spike", ahead: 1, behind: 0, repo: REPO, top: "/r/shop", linked: false } },
      trees: { [REPO]: { list: [{ path: "/r/shop", branch: "spike" }, { path: "/r/shop-x", branch: "x" }], track: {} } },
      machines: [{ name: "a-login", state: "needs_login" }, { name: "b-new", state: "unreachable", why: 'a different core answers there ("z")' },
        { name: "c-empty", state: "connected" }, { name: "d-loading", state: "connected" }, { name: "e-asleep", state: "asleep" }],
      reconnecting: { "f-again": { machine: { name: "f-again", state: "unreachable" }, busy: true, error: "No route" } },
    },
    says: ["Spaces", "← fold", "shop", "spike", "↑1", "Other worktrees", "This computer", "+", "a-login", "needs a login: run", "hc machine login a-login", "Copy",
      "New space there", "b-new", "rebuilt ·", "Connect", "c-empty", "d-loading", "Loading…", "e-asleep", "asleep", "f-again", "No route", "Connecting…"],
    clicks: ["space-new", "machine-local", "machine-add-local", "machine-login-copy-a-login", "machine-new-a-login", "machine-connect-b-new", "machine-new-c-empty"],
    list: [null, "s:s1", "o:s1", ...Array(9).fill(null)], // this computer, then a-login's 3 and c's, d's and e's 2 (a rebuilt machine's lone header isn't in it)
    shares: { "spaces.want": 31 + 14 + (28 + 28) + (6 + 1) * 26, "spaces.cursor": { kind: "space", id: "s1" } }, // header, pad, the rows, a head a machine
  },
  inbox: {
    has: { ownH: 400 },
    says: ["Inbox", "2", "1 needs you", "↵ go to", "Needs you", "Fix the tax", "Add a search", "Settled", "1", "Old"],
    clicks: ["card-a1", "card-a2", "inbox-settled", "shelf-t3"],
    shares: { "inbox.cursor": { kind: "agent", id: "a1" } },
    resizes: ["spaces", "ports", "side-chats"],
  },
  ports: {
    has: { rows: [{ key: "1:5173", pid: 1, port: 5173, ports: [5173], command: "node", hosts: ["127.0.0.1"], url: "http://localhost:5173", web: true, kind: "web",
      network: false, age: 60, cwd: "/r/shop", owner: { kind: "orphan" }, by: { agent: "Codex", app: null, left: false } }] },
    says: ["Ports", "1", "↵ details  ← stop", ":5173", "node", "Working", "0"],
    clicks: ["port-1:5173", "ports-working"],
    shares: { "ports.want": 41 + 30 + 32 },
  },
  "side-chats": {
    has: {},
    says: ["Side chats", "1", "↵ open", "Claude Code · shop", "Working"],
    clicks: ["side-chat-side-1"],
    shares: { "side-chats.want": 41 + 30 },
  },
};

async function drawn(name, px) {
  const { default: View } = await import(`./${name}/main.js`);
  const saved = { "spaces.want": 300, "ports.want": 103, "side-chats.want": 71, "space.colors": { s1: "ansi6" },
    "side.tabs": { "side-1": { label: "Claude Code · shop", from: "main", at: 1 } } };
  const shares = {}, ran = [], block = (id, h) => ({ id, size: { px: h } });
  stand.herdr = {
    layout: () => ({ id: "root", children: [
      { id: "sidebar", size: { px }, children: [block("brand", 46), block("spaces", 75), { id: "inbox" }, block("ports", 32), block("side-chats", 0)] },
      { id: "panel", hidden: true, children: [{ id: "panel-body", active: "files" }, { id: "side-slots", children: [{ id: "side-1" }] }] }] }),
    shared: (k) => shares[k] ?? saved[k], setShared: (k, v) => { shares[k] = v; }, run: (...a) => { ran.push(a); },
    theme: () => colors, settings: () => ({ zoom: 1 }), window: () => ({ active: false }), keys: () => [], home: () => "/h", focused: () => null, panes: () => [],
    machines: () => [{ name: "c-empty", layout: "ready" }, { name: "a-login", layout: "failed" }, { name: "d-loading", layout: "loading" }],
    spaces: () => [{ id: "s1", name: "shop", folder: "/r/shop", active: true,
      tabs: [{ id: "t1" }, { id: "t2" }, { id: "t3", name: "Old", settled: true }] }],
    agents: () => [{ address: "a1", status: "blocked", tab: "t1", space_name: "shop", title: "Fix the tax", program },
      { address: "a2", status: "done", tab: "t2", space_name: "shop", title: "Add a search", program }],
    terminals: () => [{ name: "side-1", state: "live", status: "working", program, labels: { "side.chat": "on" } }],
    exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async () => ({}), nextCommand: () => new Promise(() => {}), setAgentOrder() {}, watchFolder() {},
  };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const view = Object.create(View.prototype), cx = initCx();
  cx.focus = true;
  view.init({}, cx);
  Object.assign(view, SECTIONS[name].has);
  view.render(cx); // finds the cursor's row; the next draw says what it can do there
  Object.assign(stand, { said: [], bars: [], clicks: {} });
  view.render(cx);
  for (const [k, v] of Object.entries(shares)) if (v?.at) delete v.at; // when it was shared
  return { said: [...stand.said], bars: [...stand.bars], clicks: Object.keys(stand.clicks), list: view.drawn, shares, ran };
}

describe.each(Object.keys(SECTIONS))("%s", (name) => {
  const { says, clicks, list, shares, resizes = [] } = SECTIONS[name];
  test("open, it draws everything it lists", async () => {
    const open = await drawn(name, 268);
    for (const text of says) expect(open.said).toContain(text);
    for (const id of clicks) expect(open.clicks).toContain(id);
    expect(open.list).toEqual(list);
    expect(open.bars).toHaveLength(1);
    expect(open.shares).toMatchObject(shares);
    expect([...new Set(open.ran.filter(([cmd]) => cmd === "layout.resize").map(([, a]) => a.id))]).toEqual(resizes);
  });
  test("drawn at 199, 48 or 20 px before tabs-plus hides it, it draws, shares and resizes just the same", async () => {
    const open = await drawn(name, 268);
    for (const px of [199, 48, 20]) expect(await drawn(name, px)).toEqual(open);
  });
});
