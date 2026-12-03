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
  drawn({ ...ANSWER, name: "Opus 5.5", effort: "high" });
  expect(stand.said).toEqual(expect.arrayContaining(["Opus 5.5 · high", "182k / ~367k", "of 1M"]));
});

test("the meter's dots: lit in the level's ink, empty ones in the input colour, those past the compaction line dimmer", () => {
  const t = { ...Object.fromEntries(["chrome", "hover", "dim", "foreground", "working", "blocked"].map((k) => [k, "#808080"])),
    muted: "#lit", input: "#input", border: "#border" };
  stand.herdr = { theme: () => t, shared: (key) => (key === "status.system" ? false : undefined), focused: () => ({ terminal: "t1" }),
    spaces: () => [], agents: () => [], keys: () => [], settings: () => ({}), exec: () => Promise.resolve({ code: 1 }),
    nextCommand: () => new Promise(() => {}) };
  const cx = { timer: { every() {}, after() {} }, notify() {}, spawn: (f) => f(cx) }, bar = new Bar(cx);
  bar.ctx = { term: "t1", answer: { harness: "claude", model: "m", used: 182000, point: 367000, window: 1000000, estimate: true, source: "s" } };
  const all = (el) => [el, ...(el.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).flatMap(all)];
  const look = (el) => [el.calls.find(([k]) => k === "bg")[1], el.calls.find(([k]) => k === "opacity")?.[1] ?? 1];
  const dots = all(bar.render(cx)).filter((el) => el.calls?.some(([k, v]) => k === "size" && v === 3)).map(look);
  // 182k of a 367k point in 1M: the line before column 6, so dots 0–5 lit, 6–11 empty before it, 12–31 past it
  expect(dots).toEqual([...Array(6).fill(["#lit", 1]), ...Array(6).fill(["#input", 1]), ...Array(20).fill(["#input", 0.6])]);
});

test("a click on the context segment opens its popup with the bar's answer; not read, there's nothing to click", async () => {
  const opened = drawn(ANSWER);
  stand.clicks["sys-ctx"]();
  expect(opened).toEqual([{ mod: "status-plus", kind: "window", key: "context-popup", width: 560, height: 332, props: { popup: "context", answer: ANSWER } }]);
  const omp = { ...ANSWER, harness: "omp", estimate: false };
  const ompOpened = drawn(omp, ["context"]);
  await new Promise((r) => setTimeout(r, 0));
  expect(ompOpened.map((o) => o.height)).toEqual([268]); // no stops
  drawn({ harness: "claude", error: "no ~/.claude/sessions/<pid>.json under this pane" });
  expect(stand.clicks["sys-ctx"]).toBe(undefined);
});

test("the command status-plus.context opens the same popup", async () => {
  const opened = drawn(ANSWER, ["context"]);
  await new Promise((r) => setTimeout(r, 0));
  expect(opened.map((o) => o.props)).toEqual([{ popup: "context", answer: ANSWER }]);
});

// The ids drawn in a view's tree.
const ids = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "id" ? [a] : k === "child" ? ids(a) : k === "children" ? a.flatMap(ids) : []));

test("the context popup draws the number first, the bar with its tick, what's left and the window; Esc closes it", () => {
  const closed = [], drawPopup = (answer) => {
    stand.herdr = { theme: () => colors, props: () => ({ popup: "context", answer, overlay: "o1" }), setShared() {},
      closeOverlay: (o) => closed.push(o) };
    const cx = initCx(), popup = new ContextPopup(cx);
    stand.said = [];
    return { popup, el: popup.render(cx) };
  };
  const { popup, el } = drawPopup(ANSWER);
  expect(stand.said).toEqual(expect.arrayContaining(["Context", "Claude Code, m", "182k", "of ~367k before it compacts", "50%",
    "~185k left", "1M window", "Set by", ANSWER.set_by]));
  expect(ids(el)).toEqual(expect.arrayContaining(["ctx-used", "ctx-left", "ctx-past", "ctx-tick"]));
  popup.key({ key: "escape" }, { stop_propagation() {} });
  expect(closed).toEqual(["o1"]);
  const omp = drawPopup({ ...ANSWER, harness: "omp", estimate: false, used: 44000, point: 174400, window: 872000 });
  expect(stand.said).toEqual(expect.arrayContaining(["omp, m", "44k", "of 174k before it compacts", "25%", "130k left", "872k window"]));
  expect(ids(omp.el)).toContain("ctx-tick");
  const unknown = drawPopup({ ...ANSWER, point: null });
  expect(stand.said).toEqual(expect.arrayContaining(["where it compacts is unknown", "818k left in the window", "1M window"]));
  expect(ids(unknown.el)).toEqual(expect.arrayContaining(["ctx-used", "ctx-left"]));
  expect(ids(unknown.el)).not.toContain("ctx-tick");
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

// The ids of the Compact at stops drawn as chosen (filled).
const chosen = (el) => !el?.calls ? [] : [...(el.calls.some(([k, v]) => k === "id" && String(v).startsWith("ctx-stop-")) && el.calls.some(([k]) => k === "bg")
  ? [el.calls.find(([k]) => k === "id")[1]] : []),
  ...el.calls.flatMap(([k, a]) => (k === "child" ? chosen(a) : k === "children" ? a.flatMap(chosen) : []))];

test("Compact at chooses the stop that gives the current point, default only when the default decides; a copy doesn't move it", () => {
  const draw = (autocompact) => {
    stand.herdr = { theme: () => colors, props: () => ({ popup: "context", answer: { ...ANSWER, autocompact } }), setShared() {} };
    const cx = initCx(), popup = new ContextPopup(cx);
    stand.clicks = {};
    return { cx, popup, el: popup.render(cx) };
  };
  expect(chosen(draw("333k").el)).toEqual(["ctx-stop-30%"]);
  expect(chosen(draw("auto").el)).toEqual(["ctx-stop-default"]);
  expect(chosen(draw("400k").el)).toEqual([]); // a setting no stop gives
  expect(chosen(draw(null).el)).toEqual([]); // past it, on the full window
  const { cx, popup } = draw("333k");
  cx.write_to_clipboard = () => {};
  stand.clicks["ctx-stop-50%"]({}, cx);
  expect(chosen(popup.render(cx))).toEqual(["ctx-stop-30%"]); // the copy changes nothing until it's pasted
});
