// tabs-plus's panel keys and buttons with stand-ins for Herdr's modules (mods/stand-ins.js): both open a panel, and
// only Side's key (⌘⇧S) may start anything.
import { test, expect, beforeEach } from "bun:test";
import { stand } from "../stand-ins.js";
const { default: Tabs } = await import("./main.js");

let ran, set, panel, body;
beforeEach(() => {
  ran = []; set = [];
  panel = { id: "panel", hidden: true, size: { px: 400 } };
  body = { id: "panel-body", active: "files", children: ["files", "usage", "side"].map((id) => ({ id })) };
  stand.herdr = { run: (name, args) => ran.push([name, ...Object.values(args ?? {})].join(" ")), setShared: (k, v) => set.push([k, v.id]), shared: () => undefined,
    layout: () => ({ id: "root", children: [{ ...panel, children: [body] }] }) };
});
function open(...how) {
  const tabs = Object.create(Tabs.prototype);
  Object.assign(tabs, { remember() {}, widthOf: () => 400 });
  ran.length = set.length = 0;
  tabs.toggle(...how);
  return { sent: ran.filter((r) => !r.startsWith("layout.")), set: [...set], shown: ran.includes("layout.show panel") };
}

test("Side: its key asks Side, once, instead of the opened signal; its button, and every other panel, only signal", () => {
  expect(open("side", true)).toEqual({ sent: ["side.open"], set: [], shown: true });
  expect(open("side")).toEqual({ sent: [], set: [["emergence.opened", "side"]], shown: true });
  expect(open("usage", true)).toEqual({ sent: [], set: [["emergence.opened", "usage"]], shown: true });
});

test("Side: the key that closes the panel asks for nothing", () => {
  panel.hidden = false;
  body.active = "side";
  expect(open("side", true)).toEqual({ sent: [], set: [], shown: false });
  expect(ran).toEqual(["layout.hide panel"]);
});
