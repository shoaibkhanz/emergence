// The question on a waiting agent's card, with the real Inbox and stand-ins for Herdr's modules (mods/stand-ins.js):
// when its screen is read, and what the card says.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Inbox } = await import("./main.js");

const SCREEN = (q) => ({ code: 0, stdout: `${"─".repeat(60)}\n ${q}\n ❯ 1. Yes\n   2. No\n` });
let agents, answer, reads, saved, hidden, view, cx;
const agent = (address, status, since = Date.now()) => ({ address, status, since, tab: `tab-${address}`, title: "Add rate limits", program: { name: "Claude Code" } });
const settle = () => new Promise((r) => setTimeout(r, 0));
const look = async (ms = 250) => { view.render(cx); cx.every(ms); await settle(); stand.said = []; view.render(cx); return stand.said; };

beforeEach(() => {
  agents = [agent("t1", "blocked"), agent("t2", "done")];
  answer = async () => SCREEN("Limit the webhooks?");
  reads = []; saved = {}; hidden = false;
  stand.herdr = {
    layout: () => ({ id: "root", children: [{ id: "sidebar", hidden, children: [] }] }), shared: (k) => saved[k], setShared() {}, run() {},
    theme: () => colors, settings: () => ({ zoom: 1 }), spaces: () => [], panes: () => [], machines: () => [], agents: () => agents, terminals: () => [],
    keys: () => [], nextCommand: () => new Promise(() => {}), setAgentOrder() {}, hc: (args) => { reads.push(args); return answer(); },
  };
  view = Object.create(Inbox.prototype);
  cx = initCx();
  view.init({}, cx);
});

test("a waiting agent's card says what it asks; only its screen is read, and once until the slow look", async () => {
  expect(await look()).toContain("Limit the webhooks?");
  await look(); await look();
  expect(reads).toEqual([["read", "t1"]]);
});

test("the slow look finds the next question, though the agent never stopped waiting", async () => {
  await look();
  answer = async () => SCREEN("Limit the refunds?");
  const said = await look(5000);
  expect(said).toContain("Limit the refunds?");
  expect(said).not.toContain("Limit the webhooks?");
});

test("answered, the question goes at once; waiting again, the old one isn't shown while the new one is read", async () => {
  await look();
  agents = [agent("t1", "working", 2)];
  expect(await look()).not.toContain("Limit the webhooks?");
  agents = [agent("t1", "blocked", 3)];
  answer = () => new Promise(() => {});
  expect(await look()).not.toContain("Limit the webhooks?");
});

test("an answer that comes after the agent was answered isn't shown", async () => {
  let reply;
  answer = () => new Promise((r) => { reply = r; });
  await look();
  agents = [agent("t1", "blocked", 2)];
  view.render(cx);
  reply(SCREEN("Limit the webhooks?"));
  await settle();
  stand.said = []; view.render(cx);
  expect(stand.said).not.toContain("Limit the webhooks?");
});

test("no question found, a failed read or one that throws: the card as it was, still saying Needs you", async () => {
  for (const no of [async () => ({ code: 0, stdout: "Working on it." }), async () => ({ code: 1, stdout: SCREEN("Really?").stdout }), async () => { throw new Error("gone"); }]) {
    answer = no;
    view.asks = {};
    const said = await look();
    expect(said).toContain("Needs you");
    expect(said).not.toContain("Really?");
  }
});

test("nothing is read while no one can see it: the sidebar hidden, the Inbox folded or switched off", async () => {
  hidden = true; await look(); await look(5000);
  hidden = false; saved = { "sidebar.folds": { inbox: true } }; await look(); await look(5000);
  saved = { "sidebar.off": { inbox: true } }; await look(); await look(5000);
  expect(reads).toEqual([]);
});

test("a long question is cut, with the whole of it in the tooltip", async () => {
  const long = `${"Should it retry again and again ".repeat(8)}forever?`;
  answer = async () => SCREEN(long);
  stand.tips = [];
  const said = await look();
  expect(said.some((s) => s.endsWith("…") && s.length <= 101 && long.startsWith(s.slice(0, -1)))).toBe(true);
  expect(stand.tips).toContain(long);
});

// Answering from the card (shared/question.js does the typing; question.test.js has its cases).
const TWO = "─".repeat(60) + "\n Limit the webhooks?\n ❯ 1. Never\n   2. Always\n";
const keyed = () => reads.filter((a) => a[0] === "keys").map((a) => a.slice(2));
const answering = async () => {
  let pointer = 0;
  answer = async () => ({ code: 0, stdout: pointer ? TWO.replace("❯ 1.", "  1.").replace("  2.", "❯ 2.") : TWO });
  const hc = stand.herdr.hc;
  stand.herdr.hc = (args) => { if (args.includes("down")) pointer = 1; return args[0] === "keys" ? (reads.push(args), Promise.resolve({ code: 0 })) : hc(args); };
  cx.sleep = async () => {};
  stand.clicks = {};
  const said = await look();
  stood();
  return said;
};
const stood = () => { view.stood = { ...view.stood, at: 0 }; }; // its choices have been there a while
const press = (k, held = false) => view.key(k, cx, held);

test("its choices are on the card, with a way to its terminal; a number picks one, typed into the agent once", async () => {
  const said = await answering();
  expect(said).toEqual(expect.arrayContaining(["1", "Never", "2", "Always", "Answer in its terminal"]));
  let typed;
  const hc = stand.herdr.hc;
  stand.herdr.hc = async (args) => { if (args.includes("enter")) await new Promise((r) => { typed = r; }); return hc(args); };
  press("2");
  expect((await look())).toContain("Sending…");
  press("2"); press("1"); stand.clicks["opt-t1-0"]({ }, { ...cx, stop_propagation() {} });
  typed();
  for (let i = 0; i < 5; i++) await settle();
  expect(keyed()).toEqual([["down"], ["enter"]]);
  expect(await look()).toContain("Sent");
});

test("a held key, a number with no choice, or the Inbox folded: nothing is typed", async () => {
  await answering();
  press("1", true); press("7");
  saved = { "sidebar.folds": { inbox: true } }; press("1");
  await settle();
  expect(keyed()).toEqual([]);
});

test("it asks something else by the time you pick: nothing is typed, and the card shows the new question and says so", async () => {
  await answering();
  answer = async () => SCREEN("Limit the refunds?");
  press("2");
  for (let i = 0; i < 5; i++) await settle();
  const said = await look();
  expect(said).toEqual(expect.arrayContaining(["Limit the refunds?", "It asks something else now"]));
  expect(keyed()).toEqual([]);
});

test("Herdr refuses the key: the card says it couldn't, and offers the terminal", async () => {
  await answering();
  stand.herdr.hc = async (args) => (args[0] === "keys" ? { code: 1 } : { code: 0, stdout: TWO });
  press("1");
  for (let i = 0; i < 5; i++) await settle();
  expect(await look()).toEqual(expect.arrayContaining(["Couldn't answer it here", "Answer in its terminal"]));
});

test("a second question waits closed: a click opens it instead of leaving for its terminal", async () => {
  agents = [agent("t1", "blocked"), agent("t2", "blocked")];
  const ran = [];
  stand.herdr.run = (...a) => ran.push(a);
  await answering();
  expect([view.openCard, stand.clicks["opt-t2-0"]]).toEqual(["t1", undefined]);
  stand.clicks["card-t2"]({}, cx);
  await look();
  expect([view.openCard, ran]).toEqual(["t2", []]);
  stand.clicks["card-t2"]({}, cx);
  expect(ran.map((a) => a[0])).toEqual(["agent.focus", "pane.focus"]);
});

test("answered, the next agent's choices take no press until they've stood a second: the same key again was for the first", async () => {
  agents = [agent("t1", "blocked"), agent("t2", "blocked")];
  await answering();
  view.key("up", cx); await look();
  press("1");
  for (let i = 0; i < 5; i++) await settle();
  agents = [agent("t1", "working"), agent("t2", "blocked")];
  await look();
  expect([view.cur, view.openCard]).toEqual(["t2", "t2"]);
  press("1"); stand.clicks["opt-t2-0"]({}, { ...cx, stop_propagation() {} });
  await settle();
  expect(keyed()).toEqual([["enter"]]);
  stood(); press("1");
  for (let i = 0; i < 5; i++) await settle();
  expect(keyed()).toEqual([["enter"], ["enter"]]);
});

test("an agent that starts waiting doesn't take the open card's place, and moving it down stops a press for a second", async () => {
  await answering();
  agents = [agent("t0", "blocked", Date.now() + 1), ...agents];
  await look();
  expect([view.rows[0].address, view.openCard]).toEqual(["t0", "t1"]);
  stand.clicks["opt-t1-1"]({}, { ...cx, stop_propagation() {} });
  await settle();
  expect(keyed()).toEqual([]);
});

test("↓ to a card, then its number: no wait, as you put it there", async () => {
  agents = [agent("t1", "blocked"), agent("t2", "blocked")];
  await answering();
  view.fh.focus?.();
  view.fh.is_focused = () => true;
  await look();
  view.key("down", cx); view.render(cx);
  expect(view.openCard).toBe(view.cur);
  press("1");
  for (let i = 0; i < 5; i++) await settle();
  expect(keyed()).toEqual([["enter"]]);
});

test("what an agent wants to run is whole on its open card; too long for that, it's only answered in its terminal", async () => {
  const run = (cmd) => async () => ({ code: 0, stdout: `${"─".repeat(300)}\n ${cmd}\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n` });
  const cmd = `cp ${"a".repeat(150)} b && rm -rf c`;
  answer = run(cmd);
  expect(await look()).toEqual(expect.arrayContaining([`Allow this? ${cmd}`, "Yes"]));
  answer = run(`cp ${"a".repeat(240)} b && rm -rf c`);
  view.asks = {};
  const said = await look();
  expect(said.some((s) => s.startsWith("Allow this? cp") && s.endsWith("…"))).toBe(true);
  expect(said).not.toContain("Yes");
});

test("cards sit under Needs you, Working and Finished; ↓ walks all three; a folded group's cards aren't walked, or read", async () => {
  agents = [agent("t1", "working"), agent("t2", "done"), agent("t3", "blocked", 1)];
  stand.herdr.setShared = (k, v) => { saved[k] = v; };
  const said = await look();
  expect(said.filter((s) => ["Needs you", "Finished", "Working"].includes(s))).toEqual(["Needs you", "Working", "Finished"]);
  view.key("down", cx); view.render(cx); view.key("down", cx); view.render(cx);
  expect([view.cur, view.cards.map((a) => a.address)]).toEqual(["t2", ["t3", "t2"]]); // working isn't something that needs you
  saved = { "sidebar.folds": { "inbox-need": true } };
  reads = [];
  view.asks = {};
  await look();
  expect([view.rows.map((a) => a.address), reads]).toEqual([["t1", "t2"], []]);
});

test("the cursor's agent goes back to work: the cursor takes the card now in its place, not the agent into Working", async () => {
  agents = [agent("t1", "blocked"), agent("t2", "done")];
  await look();
  agents = [agent("t1", "working"), agent("t2", "done")];
  await look();
  expect(view.cur).toBe("t2");
});
