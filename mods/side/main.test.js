// The Side panel's header drawn with stand-ins for Herdr's modules (mods/stand-ins.js), to see what opening the panel
// on purpose (⌘⇧S, its button: tabs-plus's shared emergence.opened) asks Herdr for.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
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
