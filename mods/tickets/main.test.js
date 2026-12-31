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
  files = { T1, T2 }; values = { "tickets.enabled": true }; opened = []; saved = {}; boxes = []; cx = initCx();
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

test("switched off, it reads and runs nothing, and New ticket opens Emergence settings; switched on, the board fills", async () => {
  delete values["tickets.enabled"];
  const asked = [], { exec } = stand.herdr, turns = [], waits = { ...cx, spawn: (f) => f({ ...cx, sleep: () => new Promise((ok) => turns.push(ok)) }) };
  Object.assign(stand.herdr, { exec: (...a) => { asked.push(a); return exec(...a); }, checking: () => false, run: (...a) => opened.push(a) });
  const view = new Tickets(); view.init({}, waits);
  stand.herdr.props = () => ({ resident: true }); new Tickets().init({}, waits); await settle();
  expect(asked).toEqual([]);
  stand.herdr.props = () => ({ overlay: "o" });
  const form = new Tickets(); form.init({}, { ...cx, timer: { after: (_ms, f) => f(cx) } }); form.render(cx);
  expect(opened).toEqual(["closed", ["mod.open", { name: "emergence-settings" }]]);
  values["tickets.enabled"] = true; for (const turn of turns.splice(0)) turn(); await settle(); await settle();
  expect(view.tickets.map((t) => t.id).sort()).toEqual(["T1", "T2"]);
});

test("every ticket is a card with what needs you", async () => {
  const said = draw(await board());
  for (const words of ["Limits", "Search", "Verify", "Done", "No agent has started"]) expect(said).toContain(words);
  expect(said.includes("Start the plan")).toBe(true);
  const narrow = draw(await board(500));
  expect(narrow).toContain("To do");
  expect(narrow).not.toContain("Build"); // an empty column says nothing in a narrow panel
});

test("the arrows walk the tickets, and the open one's sub-tickets; C shows or hides what's being done; it's kept", async () => {
  files = { T1: [...T1, { type: "started", plan: 2 }], T2 };
  const view = await board();
  for (const [key, on] of [["down", "T2"], ["down", "T1"], ["down", "T1"], ["enter", "T1"], ["down", "T1.1"], ["down", "T1.2"], ["left", "T1"], ["down", "T1.1"], ["escape", "T1"]]) { press(view, key); expect([key, view.on]).toEqual([key, on]); }
  expect(view.open).toBe(true); press(view, "escape"); expect(view.open).toBe(false);
  expect(draw(view)).toContain("1. Count");
  press(view, "c");
  expect(draw(view)).not.toContain("1. Count");
  expect(JSON.parse(saved.folds)).toEqual({ T1: true, T2: true });
  press(view, "right"); expect(draw(view)).toContain("1. Count");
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
  expect(draw(view)).toEqual(expect.arrayContaining(["Starts from", "api, feat/x"]));
  view.form.create(cx);
  expect(files).toEqual({}); // nothing written, nothing to save
  boxes[0].type("Add rate limits. Every plan has its own."); boxes[1].type("A client over it is refused"); boxes[2].type("The webhooks");
  view.form.create(cx); view.form.create(cx); // pressed twice
  await settle();
  expect(Object.keys(files)).toEqual(["T1"]);
  expect(files.T1[0]).toMatchObject({ title: "Add rate limits", repo: "/w/api", from: "feat/x", h: "claude", rev: "pi", asked: "Add rate limits. Every plan has its own.\n\nDone when: A client over it is refused\n\nLeave alone: The webhooks" });
  expect(opened).toEqual(["closed"]);
});

test("you may name the new ticket's branch; one Git can't make is said before anything is saved", async () => {
  files = {}; stand.herdr.props = () => ({ overlay: "o" });
  const exec = stand.herdr.exec; stand.herdr.exec = async (cmd, args) => (args.includes("check-ref-format") ? { code: args.at(-1).includes(" ") ? 1 : 0, stdout: "" } : args.includes("for-each-ref") ? { code: 0, stdout: "refs/heads/feat/old\n" } : exec(cmd, args));
  const view = new Tickets(); view.init({}, cx); await settle(); boxes[0].type("Add limits");
  for (const [name, says] of [["my limits", "Git can't have a branch called my limits."], ["-x", "Git can't have a branch called -x."], ["HEAD", "Git can't have a branch called HEAD."], ["Ticket", "Tickets that you don't name are under ticket/, so there can't be a branch called Ticket."], ["Feat/old", "There's a branch called feat/old already."], ["feat", "There's a branch called feat/old already, so there can't be one called feat."], ["feat/old/2", "There's a branch called feat/old already, so there can't be one called feat/old/2."]]) {
    boxes[3].type(name); view.form.create(cx); await settle(); expect([draw(view).includes(says) || draw(view), files]).toEqual([true, {}]);
  }
  boxes[3].type(" feat/limits "); view.form.create(cx); await settle(); expect(files.T1[0]).toMatchObject({ branch: "feat/limits", from: "feat/x" });
});

test("main is always there to start from, and what's offered when you're in another ticket's folder", async () => {
  files = {}; stand.herdr.props = () => ({ overlay: "o" }); values["tickets.on"] = { "/wt/t1": "T1" };
  stand.herdr.panes = () => [{ pane: "p1", tab: "a", cwd: "/wt/t1", branch: "ticket/t1" }, { pane: "p3", tab: "a", cwd: "/w/api-x", branch: "feat/x" }];
  stand.herdr.exec = async (cmd, args) => { const at = args[args.indexOf("-C") + 1], has = (w) => args.some((a) => a.includes(w)), out = (stdout) => ({ code: 0, stderr: "", stdout });
    return cmd !== "git" ? out("") : has("--git-common-dir") ? out(`/w/api/.git\n${at === "/wt/t1" ? "ticket/t1" : "feat/x"}\n${at}\n`) : has("symbolic-ref") ? out("refs/remotes/origin/main\n") : has("refs/heads/main") || has("refs/remotes/origin/main") ? out("a0\n") : { code: 1, stdout: "", stderr: "" }; };
  const view = new Tickets(); view.init({}, cx); await settle(); await settle();
  expect(view.form.places.map((p) => p.branch)).toEqual(["main", "feat/x", "ticket/t1"]); expect(draw(view)).toContain("api, main");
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
  stand.clicks = {};
  const view = await board(), click = async (id) => { draw(view); stand.clicks[id]({}, cx); await settle(); await settle(); };
  await click("tk-T1");
  expect(draw(view)).toEqual(expect.arrayContaining(["Plan ready", "bun", "test", "New command", "Start"]));
  await click("tk-no");
  press(view, "n"); // typed into the box, not a command
  expect(opened).toEqual([]);
  expect(draw(view)).toContain("Start"); expect(stand.clicks["tk-send-notes"]).toBeUndefined(); // nothing written yet
  boxes[1].type("Leave webhooks out."); press(view, "cmd-enter"); expect(draw(view)).toEqual(expect.arrayContaining(["Leave webhooks out.", "Send 1 comment"]));
  expect(draw(view)).not.toContain("Comment on the whole plan"); // it's there: a press on it changes it
  await click("tk-line-all"); expect(boxes[1].value()).toBe("Leave webhooks out."); press(view, "cmd-enter"); await click("tk-send-notes");
  expect(files.T1.at(-1)).toMatchObject({ type: "back", n: null, text: "On the whole plan:\nLeave webhooks out." });
  expect([view.tickets[1].stage, view.back]).toEqual(["spec", null]);
  files = { T1 }; await view.load(cx);
  await click("tk-yes");
  expect(files.T1.at(-1)).toMatchObject({ type: "started", plan: 2 });
  expect(view.tickets[0].parts[0].stage).toBe("build");
  press(view, "escape"); expect([view.open, view.on]).toEqual([false, "T1"]);
  press(view, "enter"); press(view, "down"); press(view, "down");
  expect(draw(view)).toEqual(expect.arrayContaining(["What was asked for", "It starts after 1 is built and its checks have passed, because only one sub-ticket changes files at a time."]));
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
  const done = [T1[0], T1[1], { ...T1[2], parts: [{ name: "Count", asked: "Count" }] }, { type: "started", plan: 2 }, { type: "handin", n: 1, head: "a1" }, { type: "reviewed", n: 1, head: "a1", problems: [] }, { type: "tried", n: null, cmd: "sh app.sh", on: "a1", got: "passed" }];
  files = { ...files, T1: done }; // finished: yours to approve
  cx.focus_handle = () => ({ is_focused: () => false, focus() { focus++; } });
  const view = await board(), said = () => boxes[0].value();
  view.pick("T1", cx); draw(view); stand.clicks["tk-no"]({}, cx); boxes[0].type("Leave webhooks out.");
  view.fold(view.tickets[1], true); view.on = "T2"; // folded, and another one selected, meanwhile
  expect(draw(view)).toContain("What should change?");
  focus = 0; press(view, "cmd-enter"); await settle(); await settle();
  expect([files.T1.at(-1).text, files.T2.length, view.back, focus > 0]).toEqual(["Leave webhooks out.", 1, null, true]);

  files = { ...files, T1: done }; await view.load(cx); // ready again, and you write again, but it moves on
  view.on = "T2"; view.open = false; view.pick("T1", cx); draw(view); stand.clicks["tk-no"]({}, cx);
  expect(said()).toBe(""); // what was sent is gone
  boxes[0].type("And smaller."); focus = 0;
  files = { ...files, T1: [...done, { type: "approved", n: null, head: "a1" }, { type: "merged", commit: "b1" }] }; await view.load(cx);
  expect([view.back, focus > 0, said()]).toEqual([null, true, "And smaller."]);
  expect(draw(view)).toContain("It moved on while you were writing, so nothing was sent.");
});

test("its agent: one that stopped is said and started again, a running one is gone to, and stopping a ticket asks first", async () => {
  const ran = [], place = { type: "opened", path: "/w/t1", branch: "ticket/t1", base: "a0" };
  files = { T1: [T1[0], place, ...T1.slice(1), { type: "started", plan: 3 }] };
  stand.herdr = { ...stand.herdr, run: (name, args) => ran.push([name, args]), exec: async (cmd, args) => ({ code: 0, stderr: "", stdout: cmd !== "git" ? "T1.json" : args.includes("--git-dir") ? "/w/api/.git/worktrees/t1\n" : "/w/api/.git\n" }), writeTextFile: async (p, text) => { if (p.endsWith(".json")) files = { T1: JSON.parse(text).events }; } };
  const view = await board();
  expect(draw(view)).toContain("Start Codex again");
  view.pick("T1", cx); expect(draw(view)).toContain("Start Codex again");
  stand.clicks["tk-start"]({}, cx); for (let i = 0; i < 20 && !ran.length; i++) await settle();
  expect([ran[0][0], ran[0][1].folder, files.T1.at(-1).type]).toEqual(["space.new", "/w/t1", "opened"]);

  stand.herdr.panes = () => [{ terminal: "t9", status: "working", cwd: "/w/t1" }];
  const said = draw(view);
  expect(said).not.toContain("Start Codex again"); expect(said).toContain("Terminal");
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
  expect(draw(full)).toEqual(expect.arrayContaining(["Limits", "Search", "To do", "New ticket"]));
  press(full, "down"); press(full, "escape"); expect(opened.length).toBe(1); // first what you're on
  press(full, "escape"); expect(opened.at(-1)).toBe("closed");
  press(full, "f"); expect(opened.length).toBe(3);
});

const place = { type: "opened", path: "/w/t1", branch: "ticket/t1", base: "a0" }, pane = { terminal: "t9", tab: "a", status: "working", cwd: "/w/t1", program: { key: "codex" } };
const running = (more) => { // T1's agent at work, with the panel showing Tickets; gives what was run
  const ran = [], git = stand.herdr.exec;
  files = { T1: [T1[0], place, ...T1.slice(1), { type: "started", plan: 3 }] };
  stand.herdr = { ...stand.herdr, run: (...a) => ran.push(a), panes: () => [pane], terminals: () => [{ address: "t9", foreground: { pid: 7 } }], focused: () => ({ pane: "p1", space: "far" }), layout: () => ({ id: "root", children: [{ id: "panel", children: [{ id: "panel-body", active: "tickets" }] }] }), ...more, exec: async (cmd, args, o) => (more?.exec?.(cmd, args) ?? git(cmd, args, o)) };
  return ran;
};

test("the sub-agents its agent started are under its card, as working or finished, and a failed look keeps them", async () => {
  let kids = [{ id: "a", title: "Write the tests", running: true, startedAt: 1 }, { id: "b", title: "Read the code", running: false, updatedAt: 2 }], asked;
  running({ exec: (cmd, args) => (cmd === "python3" ? args.includes("--detail") ? { code: 0, stdout: JSON.stringify({ detail: { result: "**It** `works`", task: `Complete assignment thoroughly:\n\n# Target\nTold ${JSON.parse(args.at(-1)).id}\nin full` } }) } : (asked = JSON.parse(args.at(-1)), { code: 0, stdout: JSON.stringify(kids ? { agents: { t9: { subagents: kids } } } : { error: {} }) }) : null) });
  const view = await board(); await settle();
  expect(asked).toMatchObject([{ address: "t9", pid: 7, harness: "codex", top: "/w/t1" }]);
  expect(draw(view)).toEqual(expect.arrayContaining(["Write the tests", "1 sub-agent finished"]));
  view.pick("T1", cx); expect(draw(view)).toEqual(expect.arrayContaining(["0 of 2 done. Codex started 2 sub-agents, 1 still working.", "For the whole ticket", "Finished"]));
  view.look(cx); await settle(); await settle(); await settle(); expect(draw(view)).toEqual(expect.arrayContaining(["Sent: Target: Told a in full", "Sent: Target: Told b in full"]));
  expect(draw(view).filter((s) => s === "Came back: It works").length).toBe(1); // a is still working
  stand.clicks["tk-sub-t9.b"]({}, { ...cx, stop_propagation() {} }); expect(opened.at(-1)).toMatchObject({ mod: "agent-graph", key: "agent-details", props: { detail: { pid: 7, harness: "codex", top: "/w/t1", id: "b" }, owner: "t9", name: "Read the code", at: 1, near: [{ name: "Write the tests" }, {}] } });
  kids = null; view.look(cx); await settle(); await settle();
  expect(draw(view)).toContain("Write the tests");
});

test("Changes opens Git on the ticket's folder, at its newest commit once there is one; Agents brings the map along", async () => {
  const ran = running(), view = await board(), click = (id) => { draw(view); stand.clicks[id]({}, cx); };
  view.pick("T1", cx); click("tk-git");
  expect([values["git.tab"], ran.at(-1)]).toMatchObject([{ tab: "changes", root: "/w/t1" }, ["tabs-plus.prs"]]);
  files = { T1: [...files.T1, { type: "handin", n: 1, head: "abc1234" }] }; await view.load(cx);
  click("tk-git"); expect(values["git.goto"]).toMatchObject({ repo: "/w/t1", oid: "abc1234" });
  click("tk-graph"); expect([values["panel.carry"].id, ran.at(-1)]).toEqual(["graph", ["agent.focus", { terminal: "t9" }]]);
  stand.herdr.focused = () => ({ pane: "p1", space: "s" }); // there already: nothing to bring along
  click("tk-graph"); expect(ran.at(-1)).toEqual(["tabs-plus.graph"]);
});

test("a ticket's number pressed elsewhere opens its page here, once", async () => {
  const view = await board(); view.repo = "/w/api";
  values["tickets.open"] = { id: "T2", at: Date.now() }; draw(view);
  expect([view.on, view.open, view.repo]).toEqual(["T2", true, null]);
  view.open = false; draw(view); expect(view.open).toBe(false);
});

test("a ticket's page is beside the board, or all of the panel with E, and the full window opens on the same one", async () => {
  const view = await board(1000); press(view, "e"); expect(view.page.all).toBe(false); // no page open: nothing to fill
  view.pick("T1", cx); expect(draw(view)).toEqual(expect.arrayContaining(["Search", "Plan ready"])); // the board and the page
  press(view, "e"); expect(values["tickets.page"]).toEqual({ all: true });
  const all = draw(view); expect(all).toContain("Plan ready"); expect(all).not.toContain("Search");
  press(view, "f"); expect(opened.at(-1).props).toEqual({ full: true, on: "T1" });
  stand.herdr.props = () => ({ full: true, overlay: "o", on: "T1" });
  const full = await board(1800); expect([full.on, full.open]).toEqual(["T1", true]);
  press(full, "e"); expect(draw(full)).toContain("Search");
});

test("you comment on lines of a plan, and send them together", async () => {
  const view = await board(), click = async (id, e = {}) => { draw(view); stand.clicks[id](e, cx); await settle(); await settle(); }, write = (text) => boxes[1].set_value(text);
  view.pick("T1", cx);
  await click("tk-line-1"); expect(draw(view)).toContain("Save ⌘↵");
  write("Per hour."); press(view, "n"); expect(opened).toEqual([]); // typed into the box, not a command
  expect(draw(view)).toEqual(expect.arrayContaining(["Send 1 comment", "Start without it"])); // even one you're still writing is never dropped unsaid
  press(view, "cmd-enter"); expect(draw(view)).toContain("Per hour."); expect(draw(view)).not.toContain("Save ⌘↵");
  await click("tk-line-what"); write("Say who."); await click("tk-line-2"); // another line: what you wrote stays
  press(view, "escape"); expect(view.open).toBe(true); // the box, not the page
  expect(draw(view)).toEqual(expect.arrayContaining(["Per hour.", "Say who.", "Send 2 comments", "Start without them"]));
  const other = await board(); other.pick("T1", cx); expect(draw(other)).toContain("Send 2 comments"); // the full window has them too
  await click("tk-line-what"); expect(boxes[1].value()).toBe("Say who."); await click("tk-note-drop"); expect(draw(view)).toContain("Send 1 comment");
  await click("tk-send-notes");
  expect(files.T1.at(-1)).toMatchObject({ type: "back", n: null, text: 'On sub-ticket 1, "Count":\nPer hour.' });
  expect([view.tickets.find((t) => t.id === "T1").stage, draw(view).some((s) => s.startsWith("Send "))]).toEqual(["spec", false]);
});

test("comments go with what you write about all of it; ones on a plan that has changed aren't on the new one", async () => {
  const view = await board(), click = async (id) => { draw(view); stand.clicks[id]({}, cx); await settle(); await settle(); };
  view.pick("T1", cx); await click("tk-line-1"); boxes[1].set_value("Per hour.");
  await click("tk-no"); boxes[1].type("Smaller."); expect(draw(view)).toContain("Send 2 comments");
  const was = files; await click("tk-send-notes"); expect(files.T1.at(-1).text).toBe('On the whole plan:\nSmaller.\n\nOn sub-ticket 1, "Count":\nPer hour.');
  files = was; await view.load(cx); await click("tk-line-1"); boxes[1].set_value("Per day.");
  files = { ...was, T1: [...was.T1, { type: "back", n: null, plan: 2, text: "x" }, { type: "spec", what: "w" }, { type: "plan", want: was.T1[2].want, parts: was.T1[2].parts }] };
  await view.load(cx); expect(view.tickets.find((t) => t.id === "T1").hold).toBe(5);
  const said = draw(view); expect(said).toContain("The plan changed while you were writing, so your comment wasn't sent."); expect(said).toContain("Start"); expect(said.some((s) => s.startsWith("Send "))).toBe(false);
  press(view, "f"); expect(opened.length).toBe(1); // the keys are the board's again
});

test("a plan you've started has no lines to comment on", async () => {
  files = { ...files, T1: [...T1, { type: "started", plan: 2 }] };
  const view = await board(); view.pick("T1", cx); stand.clicks = {}; draw(view);
  expect(Object.keys(stand.clicks).filter((id) => id.startsWith("tk-line"))).toEqual([]);
});

test("the spec names the ticket it came from, and whether the agent says it read it", async () => {
  const url = "https://acme.atlassian.net/browse/PAY-214", made = { ...T1[0], asked: `Do ${url}`, h: "pi" }, says = async (events) => { files = { T1: events }; const view = await board(); view.pick("T1", cx); return draw(view); };
  expect(await says([made])).toEqual(expect.arrayContaining(["Jira PAY-214", "pi opens it first"]));
  expect(await says([made, { ...T1[1], read: "Refund mail is wrong" }])).toEqual(expect.arrayContaining(["Jira PAY-214", "pi says it read it: Refund mail is wrong"]));
  expect(await says([made, T1[1]])).toContain("pi didn't say it read it");
  const view = await board(); view.pick("T1", cx); draw(view); let went; stand.clicks["tk-link"]({}, { ...cx, open_url: (u) => { went = u; } }); expect(went).toBe(url);
  expect(await says(T1)).not.toContain("Ticket");
});

test("a command is drawn so that no two of its symbols can join into one shape", async () => {
  const cmd = `bun -e 'if (r !== "a") f(() => x --y)'`; files = { T1: [T1[0], T1[1], { ...T1[2], parts: [{ name: "Count", asked: "Count", want: [{ what: "One", cmd }] }] }] };
  const view = await board(); view.pick("T1", cx); const said = draw(view), at = said.indexOf("bun"), drawn = said.slice(at, said.indexOf("'", said.indexOf("-y)")) + 1);
  expect(drawn.join("")).toBe(cmd.replaceAll(" ", "")); expect(drawn.filter((s) => /[^\w\s]{2}/.test(s))).toEqual([]);
});

test("what's picked for each agent is saved with the ticket and said on its page, and the next ticket starts with defaults", async () => {
  files = {}; stand.herdr.props = () => ({ overlay: "o" });
  const view = new Tickets(); view.init({}, cx); await settle(); boxes[0].type("Add limits");
  draw(view); stand.clicks["nt-h-model-2"]({}, cx); draw(view); stand.clicks["nt-h-effort-3"]({}, cx); view.form.create(cx); await settle();
  expect(files.T1[0].how).toEqual({ build: { model: "opus", effort: "high" }, review: { model: null, effort: null } });
  expect([view.form.build.get(), view.form.review.get()].map((w) => [w.model, w.effort])).toEqual([[null, null], [null, null]]);
  stand.herdr.props = () => ({ panel: true }); const seen = await board(); seen.pick("T1", cx); expect(draw(seen)).toEqual(expect.arrayContaining(["Builder", "Claude Code, opus, high effort", "Reviewer", "pi"]));
});

test("a ticket that reviews: its page has what was found, what was left out, and nothing about a plan", async () => {
  const review = [{ type: "created", id: "T3", kind: "review", title: "Round tax once", repo: "/w/api", from: "main", asked: "https://github.com/a/api/pull/4 for https://linear.app/a/issue/AB-1", h: "claude", rev: "pi", pull: "https://github.com/a/api/pull/4" },
    { type: "aimed", head: "h1", base: "b1", by: "sam", ci: "failed" }, { type: "found", head: "h1", about: "It rounds the basket.", problems: [{ what: "Rounds twice", at: "a.js:3", tag: "Major" }, { what: "A name" }], says: [{ what: "One rounding", ok: false }], read: "Both files" },
    { type: "judged", head: "h1", answers: [{ n: 1, agree: true, why: "Seen in b.js" }, { n: 2, agree: false, why: "It is the usual one" }] }];
  files = { T3: review }; const view = await board(); view.pick("T3", cx); await settle(); const said = draw(view);
  for (const words of ["Fixes", "It rounds the basket.", "Rounds twice", "Major", "a.js:3", "pi agrees. Seen in b.js", "Left out, because pi doesn't agree", "One rounding", "CI failed on this commit.", "Linear AB-1 can't be opened by an agent that only reads. It goes by what's written here.", "Read it again", "Pull request 4 in Git", "Close it"]) expect(said).toContain(words);
  for (const words of ["Plan", "Merge", "Sub-tickets", "Terminal"]) expect(said).not.toContain(words);
  expect(view.chosen(view.tickets[0]).map((f) => f.what)).toEqual(["Rounds twice"]);
  view.setPicks(view.tickets[0], () => ({ words: { 1: "It rounds two times" } })); expect(draw(view)).toContain("It rounds two times"); view.setPicks(view.tickets[0], () => ({ off: [1] })); expect(view.chosen(view.tickets[0])).toEqual([]);
});
test("what you chose of a review becomes a ticket that builds", async () => {
  files = { T3: [{ type: "created", id: "T3", kind: "review", title: "Look", repo: "/w/api", from: "main", asked: "x", h: "claude", rev: "pi" }, { type: "aimed", head: "h1" }, { type: "found", head: "h1", problems: [{ what: "Rounds twice. Badly", at: "a.js:3" }] }, { type: "judged", head: "h1", answers: [{ n: 1, agree: true }] }] };
  const view = await board(), x = view.tickets[0]; await view.makeFix(x, view.chosen(x)).catch(() => null); // its agent can't start here
  expect(files.T4[0]).toMatchObject({ title: "Rounds twice.", from: "main", h: "claude", rev: "pi", asked: "Fix what a review (T3) found:\n\n- a.js:3: Rounds twice. Badly" }); expect(files.T4[0].kind).toBe(undefined); expect(files.T3.at(-1)).toMatchObject({ type: "became", id: "T4" });
});
test("New ticket makes one that reviews, and asks nothing about a branch", async () => {
  stand.herdr.props = () => ({}); const view = await board(), form = view.form; view.render(cx); form.text.set_value("Is the cart safe?"); draw(view);
  const kinds = stand.said; expect(kinds).toContain("Build something"); expect(kinds).toContain("Done when");
  form.places = [{ repo: "/w/web", name: "web", branch: "main" }, { repo: "/w/api", name: "api", branch: "main" }]; form.place = form.places[0]; stand.clicks["nt-kind-review"]({}, cx); expect(form.place.name).toBe("web");
  form.text.set_value("https://github.com/a/api/pull/4"); form.whereItIs(); expect(form.place.name).toBe("api"); form.text.set_value("https://github.com/a/gone/pull/4"); form.whereItIs(); expect(form.place.name).toBe("api"); stand.clicks["nt-kind-build"]({}, cx);
});
test("an agent's questions are answered on its ticket, by pressing one or in your words, and stay there after", async () => {
  const asked = [T1[0], { type: "asked", questions: [{ ask: "Which clients?", options: ["All", "Free ones"] }, { ask: "How many a minute?" }] }]; files = { T1: asked };
  const view = await board(); view.pick("T1", cx); let said = draw(view); for (const w of ["Questions for you", "2 questions", "1. Which clients?", "Free ones", "Something else…", "Write your answer…", "2 questions to answer. The first answer is the one it would pick."]) expect(said).toContain(w);
  stand.clicks["tk-its"]({}, cx); expect(view.picksOf(view.tickets[0]).words).toEqual({ 0: "All" }); stand.clicks["tk-a-0-1"]({}, cx); expect(draw(view).join(" ")).toContain("1 question to answer."); stand.clicks["tk-a-1-own"]({}, cx); view.note.set_value("60\nper key"); draw(view); view.keepWords(); draw(view);
  stand.clicks["tk-answer"]({}, cx); await settle(); expect(files.T1.at(-1)).toMatchObject({ type: "answered", answers: ["Free ones", "60\nper key"] });
  files = { ...files }; const seen = await board(); seen.pick("T1", cx); said = draw(seen); for (const w of ["Which clients?", "Free ones", "per key"]) expect(said).toContain(w); expect(said).not.toContain("Send the answers");
  files = { T1: [...files.T1, { type: "asked", questions: [{ ask: "Which clients?", options: ["All", "None"] }, { ask: "How many a minute, then?" }] }] }; const again = await board(); again.pick("T1", cx); said = draw(again); expect(again.answersTo(again.tickets[0])).toEqual(["Free ones", undefined]); expect(said.join(" ")).toContain("1 question to answer.");
});
test("words in backticks are drawn as code, with what follows them, and nothing is lost", async () => {
  const { said } = await import("./marks.js"), el = said("Run `bun a.js -x`, then\nlook. A ` alone"); expect(el).toBeTruthy();
  files = { T1: [T1[0], { ...T1[1], what: "Run `bun a.js`, then look" }] }; const view = await board(); view.pick("T1", cx); const words = draw(view), at = words.indexOf("Run"); expect(words.slice(at, at + 6)).toEqual(["Run", "bun", "a.js", ",", "then", "look"]);
});
test("a finished ticket shows what it printed and its reviews' notes: those you choose are in what you send back", async () => {
  const at = (n, e) => ({ n, on: "h1", ...e }), plan = { type: "plan", want: [{ what: "It runs", cmd: "bun a.js", app: true }], parts: [{ name: "Count", asked: "Count", want: [{ what: "Tests", cmd: "bun test" }] }] };
  files = { T1: [T1[0], T1[1], plan, { type: "started", plan: 2 }, { type: "opened", path: "/w/t", branch: "ticket/t1", base: "b" }, { type: "handin", n: 1, head: "h1", out: "Done", diff: [3, 0, 1], paths: ["a.js"] }, at(1, { type: "tried", cmd: "bun test", got: "passed" }), at(1, { type: "reviewed", head: "h1", problems: [], notes: ["Prints 1 times", "Name is long"] }), at(null, { type: "tried", cmd: "bun a.js", got: "passed", out: "b is better" })] };
  const view = await board(); expect(view.tickets[0]).toMatchObject({ stage: "approve", odd: [] }); view.pick("T1", cx); const said = draw(view); expect(said).toContain("b is better"); expect(said).toContain("Worth a look");
  stand.clicks["tk-note-1.0"]({}, cx); expect(draw(view)).toContain("Send back 1 note…"); stand.clicks["tk-no"]({}, cx); expect(view.words.value()).toBe("- Prints 1 times");
  view.words.set_value("Also this\n- Prints 1 times"); view.stopWriting(); view.askWhy("T1"); expect(view.words.value()).toBe("Also this\n- Prints 1 times"); // once
});
test("asking for changes comes first when it doesn't do what it was meant to; with nothing chosen there's only approving", async () => {
  const of = (ok) => [{ type: "created", id: "T3", kind: "review", title: "Look", repo: "/w/api", from: "main", asked: "x", h: "claude", rev: "pi", pull: "https://github.com/a/api/pull/4" }, { type: "aimed", head: "h1", base: "b1" }, { type: "found", head: "h1", problems: [{ what: "Never used", tag: "Minor" }], says: [{ what: "Round once", ok }] }, { type: "judged", head: "h1", answers: [{ n: 1, agree: true }] }];
  const shown = async (ok, off = []) => { files = { T3: of(ok) }; const view = await board(), [x] = view.tickets; view.setPicks(x, () => ({ off })); view.press = (_t, _id, label, main) => `${label}${main ? "!" : ""}`; return view.verdicts({}, x, view.chosen(x)); };
  expect(await shown(false)).toEqual(["Ask for 1 change!", "Approve with 1 comment", "Only comment"]); expect(await shown(true)).toEqual(["Approve with 1 comment!", "Ask for 1 change", "Only comment"]); expect(await shown(false, [1])).toEqual(["Approve!"]);
});
test("your words for a finding are gone when it's read again; what may have been sent asks you; a second agent that failed doesn't hold the rest back", async () => {
  const made = { type: "created", id: "T3", kind: "review", title: "Look\n\u001bthere", repo: "/w/api", from: "main", asked: "x", h: "claude", rev: "pi", pull: "https://github.com/a/api/pull/4" }, aimed = { type: "aimed", head: "h1", base: "b1" }, found = { type: "found", head: "h1", problems: [{ what: "Slow", tag: "Major" }] }, judged = { type: "judged", head: "h1", answers: [{ n: 1, agree: true }] };
  const open = async (events) => { files = { T3: events }; const view = await board(); view.pick("T3", cx); return [view, view.tickets[0]]; }; let [view, x] = await open([made, aimed, found, judged]); view.setPicks(x, () => ({ words: { 1: "Mine" } })); expect(view.chosen(x)[0].what).toBe("Mine");
  [view, x] = await open([made, aimed, found, judged, { type: "again" }, aimed, { ...found, problems: [{ what: "Password is logged", tag: "Major" }] }, judged]); expect(view.chosen(x)[0].what).toBe("Password is logged");
  [view, x] = await open([made, aimed, found, { type: "unread", why: "Out of tokens." }]); expect(draw(view)).toContain("Ask for 1 change");
  [view, x] = await open([made, aimed, found, judged, { type: "posting", how: "changes", head: "h1", finds: [{ what: "Slow" }] }]); const said = draw(view); expect(said).toContain("It's there"); expect(said).not.toContain("Ask for 1 change"); expect(said).not.toContain("Nothing has been sent. Choose what to send, and change the words if you like.");
  stand.clicks["tk-there"]({}, cx); await settle(); expect(files.T3.at(-1)).toMatchObject({ type: "sent", how: "changes", finds: [{ what: "Slow" }] });
});

test("once its agent has ended, its sub-agents are read by the session the Agents panel kept, only for the ticket's own folder", async () => {
  running({ panes: () => [], exec: (cmd, args) => (cmd === "python3" ? { code: 0, stdout: JSON.stringify({ agents: Object.fromEntries(JSON.parse(args.at(-1)).map((a) => [a.address, { subagents: [{ id: "a", title: a.session, running: false }] }])) }) } : null) });
  const e = (session, top) => ({ session, top, harness: "codex", address: "t2", endedAt: 5 }); values["agent-graph.ended"] = { s1: e("s1", "/w/t1"), s2: e("s2", "/w/else") };
  const view = await board(); await settle(); await settle(); delete values["agent-graph.ended"];
  expect(view.kids.T1).toMatchObject([{ title: "s1", from: "ended:s1", ask: { session: "s1", harness: "codex", top: "/w/t1", id: "a" } }]);
});

test("what came back is asked for again when a sub-agent had only just finished, and then left alone", async () => {
  const { readSent } = await import("./kids.js"); let result = null;
  stand.herdr.exec = async () => ({ code: 0, stdout: JSON.stringify({ detail: { task: "Look", result } }) });
  const kid = { key: "k", running: false, finishedAt: Date.now(), ask: {} }, first = await readSent([kid], {});
  expect(first.k).toMatchObject({ task: "Look", result: null, over: false });
  result = "Seen"; const then = await readSent([kid], first);
  expect(then.k).toMatchObject({ task: "Look", result: "Seen", over: true }); expect(await readSent([kid], then)).toEqual({});
  result = "More"; expect((await readSent([{ ...kid, finishedAt: Date.now() + 5 }], then)).k.result).toBe("More"); // it was sent more work
});

test("C works with a ticket that can't be read", async () => {
  const view = await board(); view.tickets = [...view.tickets, { id: "T9", unreadable: "Its file can't be read" }];
  press(view, "c"); expect(view.folds.T1).toBe(true);
});

test("an agent that asks in its terminal is counted beside a plan that's ready, not on a stopped ticket, and only the first thing to do has the main button", async () => {
  const { yoursNow } = await import("./worker.js"); running({ panes: () => [{ ...pane, status: "blocked" }] });
  files = { T1: [T1[0], place, ...T1.slice(1)] }; const view = await board(), says = (t) => yoursNow(t).map((m) => m.says), main = [], was = view.press;
  view.pick("T1", cx); view.press = function (t, id, label, on, f) { if (on) main.push(label); return was.call(this, t, id, label, on, f); }; draw(view);
  expect([says(view.tickets[0]), main]).toEqual([["Start the plan", "Answer Codex in its terminal"], ["Start"]]);
  files = { T1: [...files.T1, { type: "stopped" }] }; await view.load(cx); expect(says(view.tickets[0])).toEqual([]);
});

test("a pull request in trouble: its card comes first and says so, and so does its page", async () => {
  const well = [T1[0], { type: "opened", path: "/p/x", branch: "ticket/x", base: "0" }, { type: "spec", what: "w" }, { ...T1[2], parts: [part("Count")] }, { type: "started", plan: 3 }, { type: "handin", n: 1, head: "a1" }, { type: "tried", n: 1, cmd: "bun test", on: "a1", got: "passed" }, { type: "reviewed", n: 1, head: "a1", problems: [] }, { type: "tried", n: null, cmd: "sh app.sh", on: "a1", got: "passed" }, { type: "approved", n: null, head: "a1" }, { type: "proposed", head: "a1", url: "https://github.example/a/api/pull/7" }];
  const run = stand.herdr.exec; stand.herdr.exec = async (cmd, ...a) => (cmd === "git" ? { code: 1, stdout: "", stderr: "no" } : run(cmd, ...a));
  files = { T1: well, T2: [{ ...T2[0] }, ...well.slice(1)] }; const key = "https://github.example/a/api/pull/7 a1 a1", known = (more) => ({ key, at: Date.now(), gap: 60_000, said: null, known: { state: "OPEN", checks: "passed", conflicts: false, ...more } });
  values["tickets.pulls"] = { T1: known(), T2: known() }; const order = (view) => draw(view).filter((w) => ["Limits", "Search"].includes(w)); const first = order(await board()); expect(draw(await board())).not.toContain("Fix its pull request: its checks failed");
  values["tickets.pulls"] = { T1: known(first[0] === "Limits" ? {} : { checks: "failed" }), T2: known(first[0] === "Search" ? {} : { checks: "failed" }) }; // the one that was last
  const view = await board(); expect(order(view)).toEqual(first.toReversed()); expect(draw(view)).toContain("Fix its pull request: its checks failed");
  const id = first[0] === "Limits" ? "T2" : "T1"; view.pick(id, cx); expect(draw(view)).toContain("How it is, and what you can do, is at the bottom.");
  values["tickets.pulls"][id] = known({ state: "CLOSED" }); expect(draw(await board())).toContain("Pull request 7 was closed");
});
