// The question on a waiting agent's card, with the real Inbox and stand-ins for Herdr's modules (mods/stand-ins.js):
// when its screen is read, and what the card says.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Inbox } = await import("./main.js");

const SCREEN = (q) => ({ code: 0, stdout: `${"─".repeat(60)}\n ${q}\n ❯ 1. Yes\n   2. No\n` });
let agents, answer, reads, saved, hidden, view, cx;
const agent = (address, status, since = 1) => ({ address, status, since, tab: `tab-${address}`, title: "Add rate limits", program: { name: "Claude Code" } });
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
