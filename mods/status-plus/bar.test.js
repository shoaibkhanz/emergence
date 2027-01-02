// The status bar and its context popup drawn with stand-ins for Herdr's modules (mods/stand-ins.js): the context
// segment's name, meter and text reach the draw, with the System stats switched off; a click or the command opens the
// popup with the bar's answer.
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { Bar } = await import("./bar.js");
const { ContextPopup } = await import("./context-popup.js");
const { ModelPopup, tested } = await import("./model-popup.js");
const { Popup } = await import("./popup.js");

const ANSWER = { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s",
  set_by: "autoCompactWindow in ~/.claude/settings.json" };

const settled = () => new Promise((ok) => setTimeout(ok, 0));

function drawn(answer, commands = []) {
  const opened = [];
  stand.herdr = { theme: () => colors, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], terminals: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }),
    openOverlay: (o) => opened.push(o), nextCommand: () => (commands.length ? Promise.resolve(commands.shift()) : new Promise(() => {})) };
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer };
  stand.said = [];
  stand.tips = [];
  stand.clicks = {};
  bar.render(cx);
  return opened;
}

test("the bar says the model, its effort, how full its window is and where it compacts, and this Mac in words", () => {
  drawn({ ...ANSWER, name: "Opus 5.5", effort: "high" });
  expect(stand.said).toEqual(expect.arrayContaining(["Opus 5.5", "high effort", "18%", "of 1M,", "compacts at ~37%"]));
  stand.herdr.shared = () => undefined;
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
  Object.assign(bar, { cpu: 31, mem: { used: 11.5 * 2 ** 30, total: 16 * 2 ** 30, pressure: "normal" }, disk: { size: 926e6, free: 393e9 / 1024 } });
  stand.said = [];
  bar.render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["CPU", "31%", "Memory", "11.5", "of 16 GB", "Disk", "393 GB", "free"]));
});

test("the branch with what it still holds opens Changes; a repo with no remote counts nothing as unpushed", async () => {
  const ran = [], status = (ab) => `# branch.oid abc\0# branch.head feat/x\0${ab}1 .M N... 100644 100644 100644 a b f\0`;
  const git = async (answers) => {
    stand.herdr = { theme: () => colors, shared: () => false, focused: () => ({ terminal: "t1" }), spaces: () => [{ active: true, branch: "main" }], agents: () => [],
      terminals: () => [{ address: "t1", cwd: "/r", machine: null }], keys: () => [], settings: () => ({}), run: (a) => ran.push(a),
      exec: async (_c, args) => { const key = args.find((a) => ["status", "for-each-ref", "rev-list"].includes(a)); return { code: 0, stdout: answers[key] ?? "" }; },
      nextCommand: () => new Promise(() => {}) };
    const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
    await new Promise((r) => setTimeout(r, 0));
    stand.said = [];
    bar.render(cx);
    return stand.said;
  };
  expect(await git({ status: status("# branch.ab +2 -0\0") })).toEqual(expect.arrayContaining(["feat/x", "1 not committed, 2 not pushed"]));
  stand.clicks["status-branch"]();
  expect(ran).toEqual(["tabs-plus.git-changes"]);
  expect(await git({ status: status(""), "for-each-ref": "abc\n", "rev-list": "3\n" })).toContain("1 not committed, 3 not pushed");
  expect(await git({ status: status("") })).toContain("1 not committed");
  const plain = await git({});
  expect([plain.includes("main"), plain.some((s) => /not committed|not pushed/.test(s))]).toEqual([true, false]);
});

test("a click on the context segment opens its popup with the bar's answer; not read, there's nothing to click", async () => {
  const opened = drawn(ANSWER);
  await stand.clicks["sys-ctx"](null, initCx());
  await settled();
  expect(opened).toEqual([{ mod: "status-plus", kind: "window", key: "status-card",
    props: { popup: "context", shows: "context t1", answer: ANSWER, request: undefined, read: null, live: false } }]);
  const omp = { ...ANSWER, harness: "omp", estimate: false };
  const ompOpened = drawn(omp, ["context"]);
  await new Promise((r) => setTimeout(r, 0));
  expect(ompOpened.map((o) => o.props.answer)).toEqual([omp]);
  drawn({ harness: "claude", error: "no ~/.claude/sessions/<pid>.json under this pane" });
  expect(stand.clicks["sys-ctx"]).toBe(undefined);
});

test("the command status-plus.context opens the same popup", async () => {
  const opened = drawn(ANSWER, ["context"]);
  await new Promise((r) => setTimeout(r, 0));
  expect(opened.map((o) => [o.props.popup, o.props.answer])).toEqual([["context", ANSWER]]);
});


const FACTS = { context: { fill: [["output", 96000], ["files", 58000], ["rest", 28000]], big: [{ what: "bun test", how: "run", n: 9, tokens: 71000 },
  { what: "src/flow.ts", how: "read", n: 1, tokens: 17000 }], turns: 14, compactedAt: null }, partial: false };

// The card drawn with what cards.py answers (read: null while it hasn't).
function card(answer, read = null, closed = [], live = true) {
  stand.herdr = { theme: () => colors, appHome: () => "/a", setShared() {}, closeOverlay: (o) => closed.push(o),
    props: () => ({ popup: "context", answer, live, overlay: "o1", request: { harness: "claude" } }),
    exec: () => new Promise((ok) => { if (read) ok({ code: 0, stdout: JSON.stringify(read) }); }) };
  const cx = initCx(), popup = new ContextPopup(cx);
  return new Promise((ok) => setTimeout(() => { stand.said = []; popup.render(cx); ok({ popup, said: stand.said }); }, 0));
}

test("the context card: tokens left, turns, what fills it (estimated), the largest things, where it compacts; Esc closes it", async () => {
  const closed = [];
  const { popup, said } = await card(ANSWER, FACTS, closed);
  expect(said).toEqual(expect.arrayContaining(["Context", "Claude Code, m", "~185k", "tokens left before Claude Code compacts",
    "About 14 more turns, going by its last few.", "What fills it now, estimated", "Command output", "96k", "Instructions and tools",
    "The largest single things", "bun test", "run 9 times", "read once", "Used", "182k of 1M, 18%", "Past that point", "~633k",
    "Compacts at", "~367k of 1M, 37%", "Compacted", "Not yet", "Set by", ANSWER.set_by]));
  popup.key({ key: "escape" }, { stop_propagation() {} });
  expect(closed).toEqual(["o1"]);
  expect((await card(ANSWER, FACTS, [], false)).said.join()).not.toContain("more turns"); // it isn't working
});

test("the context card before its log is read, when it can't be, and without a point", async () => {
  expect((await card(ANSWER)).said).toEqual(expect.arrayContaining(["~185k", "Reading its log…", "Set by"]));
  expect((await card(ANSWER, { error: "no session" })).said).toContain("no session");
  const none = (await card({ ...ANSWER, point: null })).said;
  expect(none).toEqual(expect.arrayContaining(["182k", "tokens used", "Left in the window", "818k"]));
  expect(none).not.toContain("Past that point");
  const omp = (await card({ ...ANSWER, harness: "omp", estimate: false, used: 44000, point: 174400, window: 872000 })).said;
  expect(omp).toEqual(expect.arrayContaining(["omp, m", "130k", "44k of 872k, 5%", "698k"]));
});

const MODEL = { test: { command: "bun test", at: Date.now() - 43 * 60000, verdict: "pass", passed: 7, failed: null, since: ["src/a.ts"] }, edited: ["src/a.ts"],
  time: { model: 20 * 60000, tools: 5 * 60000, subs: 0, you: 22 * 60000 }, calls: 41, failed: 2, subs: 3, failedSteps: 2, cost: 3.4, cache: 97, allowed: "Edit files." };

function modelCard(read) {
  stand.herdr = { theme: () => colors, appHome: () => "/a", setShared() {}, closeOverlay() {},
    props: () => ({ popup: "model", answer: { ...ANSWER, effort: "high" }, request: { harness: "claude" } }),
    exec: async () => ({ code: 0, stdout: JSON.stringify(read) }) };
  const cx = initCx(), popup = new ModelPopup(cx);
  return new Promise((ok) => setTimeout(() => { stand.said = []; popup.render(cx); ok(stand.said); }, 0));
}

test("the model card: tested, where the time went, the facts; a fact the log lacks has no line, and none of the context card's", async () => {
  const said = await modelCard({ model: MODEL, partial: false });
  expect(said).toEqual(expect.arrayContaining(["m", "high effort, in Claude Code", "Were its edits tested?",
    "bun test ran 43 min ago: 7 pass. It has edited src/a.ts since.", "Where its 25 min went", "Running tools", "5 min",
    "Tool calls", "41, 2 failed", "3, 2 steps failed", "$3.40 at API prices, with its sub-agents", "97% of its last request", "Allowed to", "Edit files."]));
  expect(said.some((s) => /compacts|Set by|Used/.test(s))).toBe(false);
  expect(said).not.toContain("Waiting for sub-agents");
  const bare = await modelCard({ model: { ...MODEL, test: null, edited: [], cost: null, cache: null, allowed: null, subs: 0 }, partial: false });
  expect(bare).toContain("It hasn't edited any files, so there's nothing to test.");
  for (const gone of ["Cost", "From cache", "Allowed to"]) expect(bare).not.toContain(gone);
  expect(tested({ test: null, edited: ["a.py"] }, false)).toEqual(["Nothing has been run to test its edit to a.py.", true]);
  expect(tested({ test: { ...MODEL.test, verdict: "fail", failed: 2, since: [] }, edited: [] }, false, MODEL.test.at + 60000)[0])
    .toBe("bun test ran 1 min ago: 2 fail, 7 pass. Nothing has been edited since.");
  expect(await modelCard({ error: "no session" })).toContain("no session");
});

test("the model's name opens the model card", async () => {
  const opened = drawn({ ...ANSWER, name: "Opus 5.5" });
  await stand.clicks["status-model"](null, initCx());
  await settled();
  expect(opened.map((o) => [o.key, o.props.popup])).toEqual([["status-card", "model"]]);
});

// The bar and its windows over one store of shared values, as in Herdr: a window opens, and closes through its hook.
function windows() {
  const saved = {}, up = new Map(), log = [], cx = initCx();
  let id = 0, props;
  stand.herdr = { theme: () => colors, appHome: () => "/a", home: () => "/h", settings: () => ({}), focused: () => ({ terminal: "t1" }), spaces: () => [], agents: () => [], terminals: () => [], panes: () => [], keys: () => [],
    exec: async () => ({ code: 1 }), nextCommand: () => new Promise(() => {}), props: () => props, shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    openOverlay: (o) => {
      const before = [...up].find(([, w]) => w.key === o.key);
      props = { ...o.props, overlay: `o${++id}` };
      up.set(props.overlay, { key: o.key, face: o.props.popup === true ? new Popup(cx) : o.props.popup === "model" ? new ModelPopup(cx) : new ContextPopup(cx) });
      log.push(o.props.tab ?? o.props.popup);
      if (before) { up.delete(before[0]); before[1].face.close(); } // the new one is up before the old one goes
    },
    closeOverlay: (o) => { const w = up.get(o); up.delete(o); w?.face.close(); log.push("closed"); } };
  const bar = new Bar(cx), figures = { cpu: 31, mem: { used: 2 ** 33, total: 2 ** 34, pressure: "normal" }, disk: { size: 926e6, free: 4e8 } };
  bar.ctx = { term: "t1", answer: { ...ANSWER, name: "Opus 5.5" } };
  const click = async (...ids) => { for (const i of ids) { stand.clicks = {}; Object.assign(bar, figures).render(cx); stand.clicks[i](null, cx); await settled(); } return log.splice(0); };
  return { bar, click, saved, up, cx };
}

test("a second click on a bar item closes its window as Esc does; a click on another shows that one", async () => {
  const { bar, click, saved, up, cx } = windows();
  for (const [id, what] of [["status-model", "model"], ["sys-ctx", "context"], ["sys-cpu", "cpu"], ["sys-mem", "mem"], ["sys-disk", "disk"]]) {
    expect(await click(id, id)).toEqual([what, "closed"]);
    expect(saved["emergence.over"]).toMatchObject({ open: false, went: false }); // the keyboard goes back
  }
  expect(await click("status-model", "sys-ctx", "sys-ctx")).toEqual(["model", "context", "closed"]);
  expect(await click("sys-cpu", "sys-mem", "sys-mem")).toEqual(["cpu", "mem", "closed"]);
  expect(await click("status-model", "sys-cpu", "sys-cpu", "status-model")).toEqual(["model", "cpu", "closed", "closed"]); // both up at once
  await click("sys-cpu");
  [...up.values()][0].face.switchTab("disk", cx); // ← in the window
  expect(await click("sys-disk")).toEqual(["closed"]);
  await click("status-model");
  stand.herdr.focused = () => ({ terminal: "t2" });
  bar.ctx = { ...bar.ctx, term: "t2" }; // another agent's now: its card, not none
  expect(await click("status-model", "status-model")).toEqual(["model", "closed"]);
  await click("sys-cpu");
  [...up.values()][0].face.key({ key: "escape" }, { stop_propagation() {} });
  expect(await click("sys-cpu", "sys-cpu")).toEqual(["closed", "cpu", "closed"]); // Esc's, then open and shut
  await click("sys-cpu");
  up.clear(); // Herdr restarted: no window, no close hook, the shared value still there
  new Bar(cx);
  expect(await click("sys-cpu")).toEqual(["cpu"]);
});

test("Claude Code's popup says which setting in which file set it, and has no Compact at or /autocompact", () => {
  stand.herdr = { theme: () => colors, props: () => ({ popup: "context", answer: ANSWER }), setShared() {} };
  stand.said = [];
  stand.clicks = {};
  const cx = initCx();
  new ContextPopup(cx).render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["Set by", "autoCompactWindow in ~/.claude/settings.json"]));
  expect(stand.said.join(" ")).not.toMatch(/Compact at|\/autocompact/);
  expect(Object.keys(stand.clicks).filter((k) => k.startsWith("ctx-stop"))).toEqual([]);
});

test("CPU goes blank when iostat stops answering, rather than staying at its last figure", async () => {
  stand.herdr = { theme: () => colors, shared: () => undefined, focused: () => null, home: () => "/h", spaces: () => [], agents: () => [], terminals: () => [],
    exec: () => Promise.resolve({ code: 1 }), nextCommand: () => new Promise(() => {}) };
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
  await new Promise((ok) => setTimeout(ok, 1));
  bar.cpu = 40;
  await bar.load(cx);
  expect(bar.cpu).toBe(null);
});

test("the bar's items show no hover text", () => {
  drawn(ANSWER);
  expect(stand.tips).toEqual([]);
});

test("the agent count: one agent is \"1 agent\", and blocked sub-agents need you too, as in the Inbox", () => {
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) };
  const says = (agents, subs) => {
    stand.herdr = { theme: () => colors, shared: () => false, focused: () => null, spaces: () => [], agents: () => agents, terminals: () => subs,
      keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }), nextCommand: () => new Promise(() => {}) };
    const bar = new Bar(cx);
    stand.said = [];
    bar.render(cx);
    return stand.said.filter((s) => /agent|need/.test(s));
  };
  const agent = (address, status) => ({ address, status }), sub = { address: "s", state: "live", parent: "a", report: true, status: "blocked" };
  expect(says([agent("a", "working")], [])).toEqual(["1 agent"]);
  expect(says([agent("a", "blocked"), agent("b", "idle")], [])).toEqual(["2 agents", "1 needs you"]);
  expect(says([agent("a", "blocked"), agent("b", "idle")], [sub])).toEqual(["3 agents", "2 need you"]);
});

test("a card opens once, whole: its log is read before it opens, and only a slow read opens it without", async () => {
  const opened = drawn(ANSWER), asked = [], waits = [], cx = { ...initCx(), timer: { every() {}, after: (ms, f) => waits.push(f) }, spawn: (f) => f(cx) };
  let answer;
  const bar = new Bar({ ...cx, spawn() {} });
  bar.ctx = { term: "t1", answer: ANSWER, request: { harness: "claude" } };
  stand.herdr.exec = (_c, args) => { asked.push(args.at(-3)); return new Promise((ok) => { answer = () => ok({ code: 0, stdout: JSON.stringify(FACTS) }); }); };
  bar.readAhead("context"); // the pointer reaches the words
  bar.openCard("context", cx);
  bar.openCard("context", cx); // a second click while it's read
  await settled();
  expect([opened.length, asked]).toEqual([0, ["context"]]);
  answer();
  await settled();
  expect(opened.map((o) => o.props.read)).toEqual([FACTS]);
  bar.ahead = null;
  bar.openCard("context", cx);
  waits.at(-1)();
  await settled();
  expect(opened.map((o) => o.props.read)).toEqual([FACTS, null]);
});

test("one disk reading missed on a busy Mac keeps the last figure, not an empty bar for a minute", async () => {
  drawn(ANSWER);
  let code = 0;
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn() {} }, bar = new Bar(cx);
  Object.assign(stand.herdr, { shared: () => undefined, home: () => "/h",
    exec: async (cmd) => (cmd === "df" ? { code, stdout: "Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/disk3s5 1000 600 400 60% /h" } : { code: 1 }) });
  await bar.slow(cx);
  const read = bar.disk;
  code = 1;
  await bar.slow(cx);
  expect([read?.free, bar.disk]).toEqual([400, read]);
});
