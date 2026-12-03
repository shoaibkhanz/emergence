// The status bar and its context popup drawn with stand-ins for Herdr's modules (mods/stand-ins.js): the context
// segment's name, meter and text reach the draw, with the System stats switched off; a click or the command opens the
// popup with the bar's answer.
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { Bar } = await import("./bar.js");
const { ContextPopup } = await import("./context-popup.js");

const ANSWER = { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s",
  set_by: "autoCompactWindow in ~/.claude/settings.json" };

function drawn(answer, commands = []) {
  const opened = [];
  stand.herdr = { theme: () => colors, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }),
    openOverlay: (o) => opened.push(o), nextCommand: () => (commands.length ? Promise.resolve(commands.shift()) : new Promise(() => {})) };
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer };
  stand.said = [];
  stand.clicks = {};
  bar.render(cx);
  return opened;
}

test("the context segment draws the agent's name, its meter, used / point and the window", () => {
  drawn(ANSWER);
  expect(stand.said).toEqual(expect.arrayContaining(["Claude", "182k / ~367k", "of 1M"]));
});

test("a click on the context segment opens its popup with the bar's answer; not read, there's nothing to click", () => {
  const opened = drawn(ANSWER);
  stand.clicks["sys-ctx"]();
  expect(opened).toEqual([{ mod: "status-plus", kind: "window", key: "context-popup", width: 560, height: 310, props: { popup: "context", answer: ANSWER } }]);
  const omp = drawn({ ...ANSWER, harness: "omp" });
  stand.clicks["sys-ctx"]();
  expect(omp[0].height).toBe(240); // no row of stops
  drawn({ harness: "claude", error: "no ~/.claude/sessions/<pid>.json under this pane" });
  expect(stand.clicks["sys-ctx"]).toBe(undefined);
});

test("the command status-plus.context opens the same popup", async () => {
  const opened = drawn(ANSWER, ["context"]);
  await new Promise((r) => setTimeout(r, 0));
  expect(opened.map((o) => o.props)).toEqual([{ popup: "context", answer: ANSWER }]);
});

test("the context popup draws its header, grid and rows, and Esc closes it", () => {
  const closed = [];
  stand.herdr = { theme: () => colors, props: () => ({ popup: "context", answer: ANSWER, overlay: "o1" }), setShared() {},
    closeOverlay: (o) => closed.push(o) };
  const cx = initCx(), popup = new ContextPopup(cx);
  stand.said = [];
  popup.render(cx);
  expect(stand.said).toEqual(expect.arrayContaining(["Context", "Claude Code, m", "Window", "1M", "Compacts at", "about 367k (37%)",
    "Set by", ANSWER.set_by]));
  popup.key({ key: "escape" }, { stop_propagation() {} });
  expect(closed).toEqual(["o1"]);
});

test("a stop copies its /autocompact command and says so; one below the floor can't be clicked; omp has none", () => {
  const open = (answer) => {
    stand.herdr = { theme: () => colors, props: () => ({ popup: "context", answer, overlay: "o1" }), setShared() {} };
    const cx = initCx(), popup = new ContextPopup(cx);
    stand.said = [];
    stand.clicks = {};
    popup.render(cx);
    return { cx, popup };
  };
  const { cx, popup } = open(ANSWER), copied = [];
  cx.write_to_clipboard = (text) => copied.push(text);
  expect(stand.said).toEqual(expect.arrayContaining(["Compact at", "20%", "30%", "50%", "70%", "default"]));
  stand.clicks["ctx-stop-30%"]({}, cx);
  expect(copied).toEqual(["/autocompact 333k"]);
  stand.said = [];
  popup.render(cx);
  expect(stand.said).toContain("Copied: paste it into Claude Code");
  open({ ...ANSWER, window: 200000, point: 167000 });
  expect(stand.clicks["ctx-stop-20%"]).toBe(undefined);
  expect(typeof stand.clicks["ctx-stop-50%"]).toBe("function");
  open({ ...ANSWER, harness: "omp", estimate: false });
  expect(stand.said).not.toContain("Compact at");
});
