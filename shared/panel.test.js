import { beforeEach, expect, test } from "bun:test";
import { stand } from "../mods/stand-ins.js";
const { find, panelShows, showPanel } = await import("./panel.js");

let ran, panel;
beforeEach(() => { ran = []; panel = { id: "panel", children: [{ id: "panel-body", active: "prs", children: [{ id: "prs" }] }] }; stand.herdr = { run: (name) => ran.push(name), layout: () => ({ id: "root", children: [{ id: "sidebar" }, panel] }) }; });

test("a panel is shown only when it isn't already, as its command would close it", () => {
  showPanel("prs"); expect([panelShows("prs"), ran]).toEqual([true, []]);
  showPanel("graph"); expect(ran).toEqual(["tabs-plus.graph"]);
  panel.hidden = true; showPanel("prs"); expect(ran.at(-1)).toBe("tabs-plus.prs");
});
test("a layout without the panel shows nothing", () => {
  stand.herdr.layout = () => ({ id: "root" });
  expect([panelShows("prs"), find(null, "x"), find({ id: "a", children: [{ id: "b" }] }, "b").id]).toEqual([false, null, "b"]);
});
