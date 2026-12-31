// The Side panel's header drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to see what opening the panel
// on purpose (shared emergence.opened) or getting the keyboard back asks Herdr for.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Side } = await import("./main.js");

let ran, values, slots, chats, panelHidden;
beforeEach(() => {
  ran = []; values = {}; chats = []; panelHidden = false;
  slots = { id: "side-slots", active: "side-1", hidden: true, children: ["side-1", "side-3"].map((id) => ({ id })) };
  stand.herdr = {
    props: () => ({ panel: true }), theme: () => colors, shared: (key) => values[key], run: (name, args) => ran.push([name, ...Object.values(args)].join(" ")),
    terminals: () => ["side-1", "side-3"].map((name) => ({ name, state: "live", labels: chats.includes(name) ? { "side.chat": "on" } : {} })),
    layout: () => ({ id: "root", children: [{ id: "panel", hidden: panelHidden, children: [{ id: "panel-body", active: "side", children: [{ id: "side", children: [slots] }] }] }] }),
  };
});

// One panel copy: drawn, then drawn again after each change; a timer it sets runs at once (as Herdr's would, in a moment).
function panel() {
  const view = new Side(), cx = { timer: { every() {}, after: (_ms, f) => f(cx) }, notify() {}, spawn() {} };
  view.init({}, cx);
  return (id, ago = 0) => { if (id) values["emergence.opened"] = { id, at: Date.now() - ago }; ran = []; view.render(cx); return ran; };
}
const SHOWN = (slot) => ["layout.show panel", "layout.select panel-body side", `layout.select side-slots ${slot}`, "layout.show side-slots", `pane.focus ${slot}`];

test("opened on purpose with a chat running: the chat is revealed and takes the keyboard, once", () => {
  chats = ["side-1"];
  const draw = panel();
  expect(draw()).toEqual([]); // drawn for another reason: nothing moves
  expect(draw("side")).toEqual(SHOWN("side-1"));
  expect(draw()).toEqual([]); // the same opening, drawn again
  expect(draw("usage")).toEqual([]); // another panel
});

test("opened on purpose: the first draw of the panel's copy counts; an old opening, or a panel since closed, doesn't", () => {
  chats = ["side-1"];
  values["emergence.opened"] = { id: "side", at: Date.now() }; // Herdr makes the copy when the panel is first shown
  expect(panel()()).toEqual(SHOWN("side-1"));
  expect(panel()("side", 60_000)).toEqual([]);
  panelHidden = true;
  expect(panel()("side")).toEqual([]);
});

test("opened on purpose: the chat shown last, else the first one running; with none, the keyboard stays in the terminal", () => {
  chats = ["side-1", "side-3"];
  slots.active = "side-3";
  expect(panel()("side").at(-1)).toBe("pane.focus side-3");
  chats = ["side-1"]; // the one shown last has ended
  expect(panel()("side").at(-1)).toBe("pane.focus side-1");
  chats = [];
  expect(panel()("side")).toEqual([]); // the header's hint: ⌘⌥/ there starts one for the agent you're on
});

// ---- ⌘⇧S and the Side button (tabs-plus sends both as side.open, once): the only openings that may start a chat ----

// The resident copy, on a pane; commands: what it's sent. -> what it did: the slot focused, and how many chats it started.
async function press({ pane = { terminal: "tA", program: { key: "claude" } }, machine = null, choices = { claude: true }, commands = ["open"] } = {}) {
  let sent = 0, starts = 0, loop = null;
  values["side.harnesses"] = choices;
  Object.assign(stand.herdr, {
    props: () => ({ resident: true }), focused: () => (pane ? { pane: "p1", space: "s1" } : { pane: null, terminal: "side-1", space: "s1" }),
    panes: () => (pane ? [{ pane: "p1", cwd: "/r/app", ...pane }] : []), agents: () => [], spaces: () => [{ id: "s1", machine }],
    nextCommand: () => (sent < commands.length ? Promise.resolve(commands[sent++]) : new Promise(() => {})),
    notify: (n) => ran.push(`notify ${n.title}`), setShared() {},
  });
  const view = new Side();
  view.warm = () => {};
  view.press = () => { starts++; };
  view.init({}, { spawn: (f) => { loop = f; }, timer: { every() {}, after() {} }, notify() {} });
  ran = [];
  loop();
  await new Promise((ok) => setTimeout(ok, 5));
  return { focus: ran.filter((r) => r.startsWith("pane.focus")), said: ran.filter((r) => r.startsWith("notify")), starts };
}
const did = (focus, starts) => ({ focus: focus ? [`pane.focus ${focus}`] : [], said: [], starts });

test("⌘⇧S: the chat with the agent you're on, or one new chat; one press does one thing", async () => {
  expect(await press()).toEqual(did(null, 1));
  chats = ["side-1", "side-3"];
  values["side.tabs"] = { "side-1": { agent: "tB" }, "side-3": { agent: "tA" } };
  expect(await press()).toEqual(did("side-3", 0));
  chats = ["side-1"]; // only another agent's
  expect(await press()).toEqual(did(null, 1));
});

test("⌘⇧S where no chat can start (a shell, a chat itself, another machine, a harness off): none, nothing said", async () => {
  const places = [{ pane: { terminal: "t9", program: { key: "zsh" } } }, { pane: null }, { machine: "box" }, { choices: { claude: false } },
    { pane: { terminal: "tC", program: { key: "codex" } }, choices: { claude: true, codex: false } }]; // every harness has a side chat now
  for (const where of places) expect({ where, ...(await press(where)) }).toEqual({ where, ...did(null, 0) });
  chats = ["side-1"];
  values["side.tabs"] = { "side-1": { agent: "tA" } };
  for (const where of places) expect({ where, ...(await press(where)) }).toEqual({ where, ...did("side-1", 0) }); // there is one to show
});

test("⌘⇧S before harnesses were chosen asks, as ⌘⌥/ does", async () => {
  expect(await press({ choices: null })).toEqual(did(null, 1)); // press → chat() → the chooser
});

test("nothing but side.open starts a chat: not an opened signal, a popup closing, a fresh copy, nor the panel coming back with its space", () => {
  const sent = () => ran.filter((r) => /side\.|terminal\.open/.test(r));
  const draw = panel();
  draw("side"); // emergence.opened
  expect(sent()).toEqual([]);
  values["emergence.back"] = Date.now(); // a large popup closed over Side
  draw();
  expect(sent()).toEqual([]);
  panel()(); // a reload's new copy, within the opening's 3 s
  expect(sent()).toEqual([]);
  values = {}; // a space's panel restored (tabs-plus syncPanel sets nothing)
  panel()();
  expect(sent()).toEqual([]);
});

test("a throw in ⌘⇧S is said, and ⌘⌥/ still works after it", async () => {
  stand.herdr.terminals = () => { throw new Error("no terminals"); };
  expect(await press({ commands: ["open", "chat"] })).toEqual({ focus: [], said: ["notify Side chat couldn't open"], starts: 1 });
});

test("a chat keeps the terminal of the agent it's for, on a warm slot and on one whose host had to start", async () => {
  const saved = [];
  await press({ commands: [] }); // on tA's pane
  Object.assign(stand.herdr, { setShared: (k, v) => { values[k] = v; if (k === "side.tabs") saved.push(v); },
    exec: async () => ({ code: 1, stdout: "", stderr: "no session" }), hc: async () => ({ code: 0, stdout: "", stderr: "" }) });
  const view = new Side();
  view.warm = () => {};
  await view.chat(false); // side-1 is warm; finding the session fails
  expect(saved[0]["side-1"]).toMatchObject({ harness: "claude", agent: "tA" });
  expect(saved.at(-1)).toEqual({}); // so it's dropped: the next ⌘⇧S starts one
  stand.herdr.exec = async () => ({ code: 0, stdout: "", stderr: "" });
  expect(await view.start({ slot: "side-3", create: true }, { argv: [], cwd: "/" }, { harness: "claude", agent: "tB" })).toBe(true);
  expect(saved.at(-1)["side-3"]).toMatchObject({ harness: "claude", agent: "tB" });
});

test("New chat with the keyboard in a chat starts another about the same agent", async () => {
  await press({ commands: [] });
  values["side.tabs"] = { "side-1": { agent: "tA", from: "main" } };
  const asked = [];
  Object.assign(stand.herdr, { focused: () => ({ pane: null, terminal: "side-1" }), exec: async (...a) => { asked.push(a[1]); return { code: 1, stdout: "", stderr: "" }; } });
  const view = new Side();
  view.warm = () => {};
  await view.chat(false);
  expect([ran.filter((r) => r.includes("works on an agent's pane")), asked.some((args) => args.includes("locate"))]).toEqual([[], true]);
  values["side.tabs"] = {};
  ran = [];
  await view.chat(false);
  expect(ran.some((r) => r.includes("works on an agent's pane"))).toBe(true);
});

test("⌘⇧S while a chat is opening says so and starts nothing", async () => {
  await press({ commands: [] });
  const asked = [];
  stand.herdr.exec = async (...a) => { asked.push(a); return { code: 1, stdout: "", stderr: "" }; };
  const view = new Side();
  view.busy = true;
  view.open();
  await new Promise((ok) => setTimeout(ok, 5));
  expect({ said: ran.filter((r) => r.startsWith("notify")), asked }).toEqual({ said: ["notify A side chat is already opening"], asked: [] });
});

// ---- a slot's host that outlived a Herdr restart: Herdr doesn't list it as live yet, and hc run says its name is taken ----

const TAKEN = (slot) => JSON.stringify({ error: { kind: "name_taken", message: `a live terminal is already named "${slot}"` } });
// hc answers r to every run; -> the slots it was asked to start, the toasts, and the host.py commands sent.
function hosting(r) {
  const asked = [], said = [], py = [];
  Object.assign(stand.herdr, { hc: async (a) => { asked.push(a[3]); return r; }, notify: (n) => said.push(n.title),
    exec: async (_cmd, a) => { py.push(a.slice(2, 4).join(" ")); return { code: 0, stdout: "", stderr: "" }; },
    home: () => "/h", appHome: () => "/a", setShared: (k, v) => { values[k] = v; } });
  return { asked, said, py };
}

test("a slot whose host's name is taken already has its host: it's used, and nothing is said", async () => {
  for (const r of [{ code: 1, stdout: TAKEN("side-2"), stderr: "" }, { code: 1, stdout: "", stderr: `${TAKEN("side-2")}\n` }]) {
    const { said } = hosting(r);
    expect(await new Side().host("side-2")).toBe(true);
    expect(said).toEqual([]);
  }
});

test("any other failure of hc run still says why", async () => {
  const other = JSON.stringify({ error: { kind: "spawn_failed", message: "no python3" } });
  for (const r of [{ code: 1, stdout: other, stderr: "" }, { code: 1, stdout: "", stderr: "name_taken" }, { code: 1, stdout: "", stderr: "{ not json" }]) {
    const { said } = hosting(r);
    expect(await new Side().host("side-2")).toBe(false);
    expect(said).toEqual(["Side chat couldn't start"]);
  }
});

test("warm() asks for a taken host once, not again each time its start window ends; a press still hands its chat to it", async () => {
  slots.children = [{ id: "side-4" }]; // side-4: no live terminal that Herdr lists
  const { asked, said, py } = hosting({ code: 1, stdout: TAKEN("side-4"), stderr: "" });
  const view = new Side(), clock = Date.now;
  let now = clock();
  Date.now = () => now;
  try {
    for (let i = 0; i < 3; i++) {
      view.warm();
      await view.warming;
      now += 11_000; // past the 10 s a starting host is left out of `missing` (lib withoutStarting)
    }
    expect({ asked, said }).toEqual({ asked: ["side-4"], said: [] });
    expect(await view.start({ slot: "side-4", create: true }, { argv: [], cwd: "/" }, { harness: "claude", agent: "tA" })).toBe(true);
    expect(py).toContain("send side-4");
  } finally {
    Date.now = clock;
  }
});

// ---- the window that chooses harnesses: the same frame, keyboard handoff, Esc chip and switches as every dialog ----

function chooser(then) {
  const shut = [], known = Promise.resolve([{ key: "claude", installed: true }, { key: "codex", installed: true }]);
  Object.assign(stand.herdr, { props: () => ({ view: "harnesses", overlay: 7, then }), knownAgents: () => known, closeOverlay: (id) => shut.push(id),
    setShared: (key, value) => { values[key] = value; } });
  values["side.harnesses"] = { codex: false };
  const view = new Side(), cx = initCx();
  stand.clicks = {};
  view.init({}, cx);
  return { view, cx, shut, over: () => values["emergence.over"], draw: () => view.render(cx) };
}
const inside = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((x) => x?.calls);
const all = (el) => [el, ...inside(el).flatMap(all)];
const has = (el, ...call) => el.calls.some((c) => JSON.stringify(c) === JSON.stringify(call));

// A click on Claude Code's row turns it off, once the list of what's installed is in.
async function flipped(c) {
  await new Promise((ok) => setTimeout(ok, 1));
  c.draw();
  stand.clicks["h-claude"]({}, c.cx);
}

test("choosing harnesses: it holds the keyboard while open; a click on Esc closes it, gives that back and saves nothing", async () => {
  const c = chooser();
  expect(c.over()).toMatchObject({ open: true });
  await flipped(c);
  stand.clicks["dialog-esc"]();
  expect(c.shut).toEqual([7]);
  await c.view.close(); // Herdr's hook
  expect(c.over()).toMatchObject({ open: false, went: false });
  expect(values["side.harnesses"]).toEqual({ codex: false });
});

test("choosing harnesses: Done saves and gives the keyboard back, or leaves it with the chat that starts", async () => {
  for (const [then, went] of [[undefined, false], ["chat", true]]) {
    const c = chooser(then);
    await flipped(c);
    stand.clicks["side-done"]();
    await c.view.close();
    expect([c.shut, c.over().went, values["side.harnesses"], Boolean(values["side.retry"])]).toEqual([[7], went, { codex: false, claude: false }, went]);
  }
});

test("choosing harnesses: a switch is accent when on, raised with an input border when off, as in Emergence settings", async () => {
  stand.herdr.theme = () => new Proxy({}, { get: (_t, name) => `#${String(name)}` });
  const c = chooser();
  await new Promise((ok) => setTimeout(ok, 1));
  const rows = all(c.draw());
  for (const el of rows) for (const [k, style] of [...el.calls]) if (k === "map") style(el); // the stand-in only records it
  const row = (h) => all(rows.find((el) => has(el, "id", `h-${h}`)));
  expect(row("claude").some((el) => has(el, "bg", "#accent") && has(el, "border_color", "#accent"))).toBe(true);
  expect(row("codex").some((el) => has(el, "bg", "#raised") && has(el, "border_color", "#input"))).toBe(true);
});

test("the other copies of the mod (the panel, the key listener) close without touching the keyboard", async () => {
  stand.herdr.setShared = (key, value) => { values[key] = value; };
  for (const props of [{ panel: true }, { resident: true }]) {
    Object.assign(stand.herdr, { props: () => props, nextCommand: () => new Promise(() => {}), agents: () => [], panes: () => [], spaces: () => [] });
    const view = new Side();
    view.warm = () => {};
    view.init({}, initCx());
    await view.close();
  }
  expect(values["emergence.over"]).toBe(undefined);
});

// ---- the header's drawing ----
const drawn = (saved, width = 640) => {
  chats = Object.keys(saved); values["side.tabs"] = saved;
  Object.assign(stand.herdr, { run: (name, args = {}) => ran.push([name, ...Object.values(args)].join(" ")), settings: () => ({ zoom: 1 }), panes: () => [{ pane: "p1", terminal: "tA" }] });
  const view = new Side(), cx = { timer: { every() {}, after() {} }, notify() {}, spawn() {} };
  view.init({}, cx);
  view.size = { w: width, h: 72 };
  stand.said = []; stand.clicks = {};
  view.render(cx);
  return stand.said;
};
const chat = { harness: "claude", label: "Claude Code · app", from: "feat/a-branch-with-a-long-name", agent: "tA", at: new Date(2026, 0, 1, 9, 5).getTime() };

test.each([300, 480, 640, 1000])("at %i px: a chat's tab is named for its agent's branch, and the line says what it can see", (width) => {
  const said = drawn({ "side-1": chat }, width);
  expect(said.filter((x) => x === chat.from)).toHaveLength(2); // the tab and the line
  expect(said).toEqual(expect.arrayContaining(["Knows", "up to 09:05.", "Nothing here reaches it.", "New chat"]));
  expect(said.includes("Side chats")).toBe(width >= 420);
  stand.clicks["side-agent"]();
  stand.clicks["side-new"]();
  expect(ran).toEqual(expect.arrayContaining(["pane.focus tA", "side.chat"]));
});

test("with no chat open the header offers to start one", () => {
  expect(drawn({})).toEqual(expect.arrayContaining(["Side chats", "Start a side chat"]));
  stand.clicks["side-start"]();
  expect(ran).toContain("side.chat");
});
