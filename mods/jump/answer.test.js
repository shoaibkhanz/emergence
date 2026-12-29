// Answering a waiting agent from Jump (shared/question.js does the pressing): when a digit is an answer and when it's
// typed, and what's said when the answer doesn't go.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx, textBox, pressInBox } from "../stand-ins.js";
import { tick } from "../sidebar-setup.js";
const { default: Jump } = await import("./main.js");

const Q = "What should happen to webhooks?";
const screen = (q = Q) => `${"─".repeat(60)}\n ${q}\n ❯ 1. Never limit them\n   2. Limit them\n`;
let shows, pressed, reads, ran, closed, told, keysCode;
beforeEach(() => {
  shows = screen(); pressed = []; reads = 0; ran = []; closed = 0; told = []; keysCode = 0;
  const tab = { id: "t1", name: "api", status: "blocked", changed_at: 1 };
  stand.herdr = { agents: () => [{ tab: "t1", status: "blocked", address: "a1", title: "Add rate limits", program: { name: "Claude Code" } }],
    spaces: () => [{ id: "s1", name: "api", folder: "/r/api", machine: null, tabs: [tab] }], panes: () => [{ tab: "t1", terminal: "x", cwd: "/r/api", branch: "main" }],
    focused: () => ({ tab: "other" }), theme: () => colors, props: () => ({ overlay: "o" }), home: () => "/h", shared: () => undefined, setShared() {},
    run: (...a) => ran.push(a), closeOverlay: () => closed++, notify: (n) => told.push(n.title), exec: async () => ({ code: 1, stdout: "" }),
    hc: async ([verb, address, ...keys]) => {
      if (verb === "read") { reads++; return { code: 0, stdout: shows }; }
      pressed.push(address, ...keys);
      return { code: keysCode, stdout: "" };
    } };
});

async function open() {
  const cx = initCx(), box = textBox(cx);
  cx.sleep = async (ms) => (ms === 16 ? undefined : new Promise((r) => setTimeout(r, 0)));
  stand.input = box;
  Object.assign(box, { set_selected_range() {} });
  const view = new Jump();
  view.init({}, cx);
  let root;
  const draw = () => { stand.said = []; stand.clicks = {}; root = view.render(cx); return stand.said; };
  const press = async (key) => { const stopped = pressInBox(root, key, cx, box); await tick(); await tick(); draw(); return stopped; };
  draw();
  await tick();
  await tick();
  draw();
  return { view, cx, box, draw, press };
}

test("the waiting agent's question and choices are in the preview, and ctrl with its number answers it", async () => {
  const j = await open();
  expect(stand.said).toContain(Q);
  expect(stand.said).toContain("Never limit them");
  expect(await j.press("ctrl-1")).toBe(true);
  expect([pressed, told, closed, j.box.value()]).toEqual([["a1", "enter"], ["Answered api"], 1, ""]);
});

test("a digit is always typed, the first of a search too, and a number with no such choice does nothing", async () => {
  const j = await open();
  expect(await j.press("2")).toBe(false);
  expect(j.box.value()).toBe("2");
  j.box.type("s:");
  j.draw();
  expect(await j.press("1")).toBe(false);
  expect(j.box.value()).toBe("s:1");
  j.box.type("");
  j.draw();
  expect(await j.press("ctrl-7")).toBe(false);
  expect(pressed).toEqual([]);
});

test("while sending, a second press does nothing; a screen that changed is read again and said", async () => {
  const j = await open();
  shows = screen("Delete the table?");
  const before = reads;
  j.view.numberKey({ key: "1", modifiers: { control: true } }, Object.assign(Object.create(j.cx), { stop_propagation() {} }));
  stand.clicks["jump-answer-1"]({}, j.cx);
  await tick();
  await tick();
  const said = j.draw();
  expect(pressed).toEqual([]);
  expect(said).toContain("It asks something else now");
  expect(said).toContain("Delete the table?");
  expect(reads).toBe(before + 2); // answer()'s own look, then the new question
});

test("an answer that can't be given says so, and ↵ still goes to the agent's terminal", async () => {
  const j = await open();
  keysCode = 1;
  await j.press("ctrl-1");
  expect(stand.said).toContain("Couldn't answer it here");
  expect(closed).toBe(0);
  j.view.go(j.view.list().rows[j.view.list().pick], j.cx);
  expect([ran, closed]).toEqual([[["tab.select", { id: "t1" }]], 1]);
});

test("screens are read only for the waiting session picked, and control characters aren't drawn", async () => {
  shows = `\u001b[31mred\u202e\n${screen()}`;
  await open();
  expect(reads).toBe(1);
  expect(stand.said.some((s) => /[\u001b\u202e]/.test(s))).toBe(false);
});
