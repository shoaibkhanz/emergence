// The board as it's drawn and pressed, and the New ticket window.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { colors, initCx, stand, textBox } from "../stand-ins.js";
const { InputState, TextareaState } = await import("gpui-base");
const { default: Tickets } = await import("./main.js");

const part = (name) => ({ name, asked: name, want: [{ what: "Tests pass", cmd: "bun test" }] });
const T1 = [{ type: "created", id: "T1", title: "Limits", repo: "/w/api", asked: "x", h: "codex", rev: "claude" }, { type: "spec", what: "w" }, { type: "plan", want: [{ what: "In the app", cmd: "sh app.sh", app: true }], parts: [part("Count"), part("Refuse")] }];
const T2 = [{ ...T1[0], id: "T2", title: "Search", repo: "/w/shop" }];
let files, values, opened, saved, cx, boxes;
const real = { input: InputState.new, area: TextareaState.new }, store = globalThis.localStorage;
beforeAll(() => { InputState.new = TextareaState.new = ({ value } = {}) => { const box = textBox(cx); if (value) box.set_value(value); boxes.push(box); return box; }; });
afterAll(() => { InputState.new = real.input; TextareaState.new = real.area; globalThis.localStorage = store; });
beforeEach(() => {
  files = { T1, T2 }; values = {}; opened = []; saved = {}; boxes = []; cx = initCx();
  cx.focus_handle = () => ({ is_focused: () => false, focus() {} });
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
  stand.said.length = 0;
  stand.herdr = { props: () => ({ panel: true }), theme: () => colors, appHome: () => "/h", layout: () => ({ id: "root", children: [] }), shared: (k) => values[k], setShared: (k, v) => { values[k] = v; },
    nextCommand: () => new Promise(() => {}), watchFolder: () => new Promise(() => {}), openOverlay: (o) => opened.push(o), closeOverlay: () => opened.push("closed"), settings: () => ({}),
    spaces: () => [{ id: "s", machine: null, tabs: [{ id: "a" }] }, { id: "far", machine: "box", tabs: [{ id: "b" }] }], focused: () => ({ pane: "p1" }),
    panes: () => [{ pane: "p1", tab: "a", cwd: "/w/api-x", branch: "feat/x" }, { pane: "p2", tab: "b", cwd: "/far", branch: "main" }], knownAgents: async () => [{ key: "claude", installed: true }, { key: "pi", installed: true }, { key: "codex", installed: false }],
    exec: async (cmd) => ({ code: 0, stderr: "", stdout: cmd === "git" ? "/w/api/.git\nfeat/x\n" : Object.keys(files).map((id) => `${id}.json`).join("\n") }),
    readTextFile: async (p) => { const e = files[/T\d+/.exec(p)?.[0]]; return e ? JSON.stringify({ v: 1, events: e.map((x, i) => ({ at: i, ...x })) }) : null; },
    writeTextFile: async (p, text) => { files = { ...files, [/T\d+/.exec(p)[0]]: JSON.parse(text).events }; } };
});
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await Bun.sleep(1); };
const board = async (width = 1200) => { const view = new Tickets(); view.init({}, cx); await settle(); view.width = width; return view; };
const draw = (view) => { stand.said.length = 0; view.render(cx); return stand.said; };
const press = (view, k) => view.key({ keystroke: k }, { ...cx, stop_propagation() {}, notify() {} });

test("every ticket is a line with what needs you", async () => {
  const said = draw(await board());
  for (const words of ["Limits", "Search", "Count", "Verify and review", "shop · Spec"]) expect(said).toContain(words);
  expect(said.some((s) => s.startsWith("Plan ready"))).toBe(true);
  const narrow = draw(await board(500));
  expect(narrow).toContain("To do");
  expect(narrow).not.toContain("Build"); // an empty column says nothing in a narrow panel
});

test("the arrows walk the tickets and their cards, and fold them; C folds all; it's all kept", async () => {
  const view = await board();
  for (const [key, on] of [["down", "T2"], ["down", "T1"], ["down", "T1.1"], ["left", "T1"], ["left", "T1"], ["down", "T1"], ["right", "T1"], ["down", "T1.1"]]) { press(view, key); expect([key, view.on]).toEqual([key, on]); }
  press(view, "c");
  expect(view.on).toBe("T1");
  expect(draw(view)).not.toContain("Count");
  expect(JSON.parse(saved.folds)).toEqual({ T1: true, T2: true });
  press(view, "c");
  expect(draw(view)).toContain("Count");
  press(view, "n");
  expect(opened[0]).toMatchObject({ mod: "tickets", key: "tickets-new" });
});

test("a ticket whose file can't be read is shown, and nothing else breaks", async () => {
  files = { T1, T2: [{ type: "spec" }] };
  const said = draw(await board());
  expect(said).toContain("This ticket's file can't be read.");
  expect(said).toContain("Limits");
});

test("a new ticket is saved with the branch you're on, and a reviewer of another kind", async () => {
  files = {};
  stand.herdr.props = () => ({ overlay: "o" });
  const view = new Tickets();
  view.init({}, cx);
  await settle();
  expect(draw(view)).toContain("It gets a branch of its own, from feat/x");
  view.form.create(cx);
  expect(files).toEqual({}); // nothing written, nothing to save
  boxes[0].type("Add rate limits. Every plan has its own."); boxes[1].type("A client over it is refused");
  view.form.create(cx); view.form.create(cx); // pressed twice
  await settle();
  expect(Object.keys(files)).toEqual(["T1"]);
  expect(files.T1[0]).toMatchObject({ title: "Add rate limits", repo: "/w/api", from: "feat/x", h: "claude", rev: "pi", asked: "Add rate limits. Every plan has its own.\n\nDone when: A client over it is refused" });
  expect(opened).toEqual(["closed"]);
});

test("a ticket that couldn't be saved says so and keeps your words", async () => {
  stand.herdr.props = () => ({ overlay: "o" });
  stand.herdr.writeTextFile = async () => { throw new Error("disk full"); };
  const view = new Tickets();
  view.init({}, cx);
  await settle();
  boxes[0].type("Fix it");
  view.form.create(cx);
  await settle();
  expect(draw(view)).toContain("Couldn't save the ticket: disk full");
  expect([opened, view.form.text.value()]).toEqual([[], "Fix it"]);
});

test("the plan is read and started from its details, and sent back in your words", async () => {
  const view = await board(), click = async (id) => { draw(view); stand.clicks[id]({}, cx); await settle(); await settle(); };
  await click("tk-T1");
  expect(draw(view)).toEqual(expect.arrayContaining(["Plan ready.", "bun", "test", "New command", "Start"]));
  await click("tk-no");
  expect(draw(view)).toContain("What should change in the spec or the plan?");
  press(view, "n"); // typed into the box, not a command
  expect(opened).toEqual([]);
  await click("tk-send"); // nothing written yet
  expect(files.T1.length).toBe(3);
  boxes[0].type("Leave webhooks out."); press(view, "cmd-enter"); await settle(); await settle();
  expect(files.T1.at(-1)).toMatchObject({ type: "back", n: null, text: "Leave webhooks out." });
  expect([view.tickets[1].stage, view.back]).toEqual(["spec", null]);
  files = { T1 }; await view.load(cx);
  await click("tk-yes");
  expect(files.T1.at(-1)).toMatchObject({ type: "started", plan: 2 });
  expect(view.tickets[0].parts[0].stage).toBe("build");
  press(view, "escape"); expect([view.open, view.on]).toEqual([false, "T1"]);
  press(view, "down"); press(view, "enter");
  expect(draw(view)).toEqual(expect.arrayContaining(["What was asked for", "It starts after 1, because only one sub-ticket changes files at a time."]));
});

test("a decision that came too late isn't kept, and says why", async () => {
  const view = await board();
  view.pick("T1", cx); draw(view);
  const yes = stand.clicks["tk-yes"];
  files = { ...files, T1: [...T1, { type: "started", plan: 2 }] }; // started in another window meanwhile
  yes({}, cx); await settle(); await settle();
  expect(files.T1.filter((e) => e.type === "started").length).toBe(1);
  expect(draw(view)).toContain("There's no plan to start.");
});

test("a double-click decides once: the second press would be about something you haven't read", async () => {
  const view = await board();
  view.pick("T1", cx); draw(view);
  stand.clicks["tk-yes"]({ click_count: 2 }, cx); await settle();
  expect(files.T1.length).toBe(3);
});

test("what you're writing keeps its box and its ticket, and gives the keyboard back", async () => {
  let focus = 0;
  cx.focus_handle = () => ({ is_focused: () => false, focus() { focus++; } });
  const view = await board(), said = () => boxes[0].value();
  view.pick("T1", cx); draw(view); stand.clicks["tk-no"]({}, cx); boxes[0].type("Leave webhooks out.");
  view.fold(view.tickets[1], true); view.on = "T2"; // folded, and another one selected, meanwhile
  expect(draw(view)).toContain("What should change in the spec or the plan?");
  focus = 0; press(view, "cmd-enter"); await settle(); await settle();
  expect([files.T1.at(-1).text, files.T2.length, view.back, focus > 0]).toEqual(["Leave webhooks out.", 1, null, true]);

  files = { ...files, T1 }; await view.load(cx); // ready again, and you write again, but it moves on
  view.on = "T2"; view.open = false; view.pick("T1", cx); draw(view); stand.clicks["tk-no"]({}, cx);
  expect(said()).toBe(""); // what was sent is gone
  boxes[0].type("And smaller."); focus = 0;
  files = { ...files, T1: [...T1, { type: "started", plan: 2 }] }; await view.load(cx);
  expect([view.back, focus > 0, said()]).toEqual([null, true, "And smaller."]);
  expect(draw(view)).toContain("It moved on while you were writing, so nothing was sent.");
});

test("its agent: one that stopped is said and started again, a running one is gone to, and stopping a ticket asks first", async () => {
  const ran = [], place = { type: "opened", path: "/w/t1", branch: "ticket/t1", base: "a0" };
  files = { T1: [T1[0], place, ...T1.slice(1), { type: "started", plan: 3 }] };
  stand.herdr = { ...stand.herdr, run: (name, args) => ran.push([name, args]), exec: async (cmd, args) => ({ code: 0, stderr: "", stdout: cmd === "git" ? "/w/api/.git\n/w/api/.git/worktrees/t1\n" : "T1.json" }), writeTextFile: async (p, text) => { if (p.endsWith(".json")) files = { T1: JSON.parse(text).events }; } };
  const view = await board();
  expect(draw(view)).toContain("Its agent stopped");
  view.pick("T1", cx); expect(draw(view)).toContain("Start Codex again");
  stand.clicks["tk-start"]({}, cx); await settle(); await settle();
  expect([ran[0][0], ran[0][1].folder, files.T1.at(-1).type]).toEqual(["space.new", "/w/t1", "opened"]);

  stand.herdr.panes = () => [{ terminal: "t9", status: "working", cwd: "/w/t1" }];
  const said = draw(view);
  expect(said).not.toContain("Its agent stopped"); expect(said).toContain("Go to agent");
  stand.clicks["tk-go"]({}, cx); expect(ran.at(-1)).toEqual(["agent.focus", { terminal: "t9" }]);
  stand.clicks["tk-stop"]({}, cx);
  expect(draw(view)).toContain("Stop T1? Its branch and everything done so far stay, and so does Codex's terminal.");
  expect(files.T1.at(-1).type).toBe("opened"); // not yet
  stand.clicks["tk-stop-yes"]({}, cx); await settle(); await settle();
  expect(files.T1.at(-1).type).toBe("stopped");
});

test("a press's own context ends with the press, as Herdr's does: what comes after a wait never uses it", async () => {
  const press = () => { let over = false; queueMicrotask(() => { over = true; }); return { ...cx, notify() { if (over) throw new Error("stale context"); cx.notify(); } }; };
  const view = await board();
  view.pick("T1", cx); draw(view);
  const rejected = []; const seen = (e) => rejected.push(e.message); process.on("unhandledRejection", seen);
  stand.clicks["tk-yes"]({}, press()); await settle(); await settle();
  process.off("unhandledRejection", seen);
  expect([files.T1.at(-1).type, view.deciding, rejected]).toEqual(["started", false, []]);
  expect(draw(view)).not.toContain("Start");
});

test("F shows the board over the whole window, with everything the panel has; F and Esc close it", async () => {
  const panel = await board(); press(panel, "f");
  expect(opened).toMatchObject([{ mod: "tickets", kind: "window", props: { full: true } }]);
  stand.herdr.props = () => ({ full: true, overlay: "o" });
  const full = await board(1800);
  expect(draw(full)).toEqual(expect.arrayContaining(["Limits", "Search", "Count", "New ticket"]));
  press(full, "down"); press(full, "escape"); expect(opened.length).toBe(1); // first what you're on
  press(full, "escape"); expect(opened.at(-1)).toBe("closed");
  press(full, "f"); expect(opened.length).toBe(3);
});
