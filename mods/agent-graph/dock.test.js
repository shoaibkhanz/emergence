// A sub-agent's or script's details inside the panel: where they go, what opens and closes them, and the way to a window.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
import { openPanel, drawn, agent, sub, shell } from "./panel-setup.js";
const { dockPlace } = await import("./dock.js");

const LIST = [agent("t1", { subagents: [sub(1), sub(2)], shells: [shell(1)] })];
const S1 = "t1#s1", S2 = "t1#s2";

test("along the bottom, beside the rest only when the panel is very wide, and never more than it has", () => {
  expect(dockPlace({ width: 280, height: 700 })).toEqual({ side: false, w: 280, h: 322 });
  expect(dockPlace({ width: 1139, height: 1000 })).toMatchObject({ side: false, h: 460 });
  expect(dockPlace({ width: 1140, height: 1000 })).toEqual({ side: true, w: 400, h: 1000 });
  expect(dockPlace({ width: 500, height: 200 }).h).toBe(140);
});

test("Enter opens the row's details in the panel, again puts the keys in them, Esc closes them, then leaves the panel", async () => {
  const p = await openPanel(LIST);
  p.view.sel = S1;
  p.press("enter");
  expect(drawn(p.view.root, "ag-dock").length).toBe(1);
  expect(stand.said).toEqual(expect.arrayContaining(["Instruction", "Ticket 1"]));
  expect(p.view.area.height).toBe(800 - dockPlace({ width: 700, height: 800 }).h); // the agents get what's left
  p.press("enter");
  p.press("right"); // now a tab, not a fold
  expect([p.view.inDock, p.view.dock.view.tab]).toEqual([true, "steps"]);
  p.press("escape");
  expect([p.view.dock, p.view.inDock, p.ran]).toEqual([null, false, []]);
  p.press("escape");
  expect(p.ran).toEqual([["tabs-plus.back"]]);
});

test("↑/↓ and the arrow buttons take the open details to the next one and keep the tab; a script comes after the sub-agents", async () => {
  const p = await openPanel(LIST, { store: { pick: "trails" } });
  p.view.open(p.view.kin.get("t1")[0], p.cx);
  p.view.dock.view.show("steps");
  p.draw();
  const first = p.view.dock.id;
  p.click("dt-next");
  expect([p.view.dock.id, p.view.dock.view.tab, p.view.sel]).toEqual([first === S1 ? S2 : S1, "steps", p.view.dock.id]);
  p.click("dt-next");
  expect(p.view.dock.view.p.shell.task).toBe("b1");
  expect(stand.clicks["dt-next"]).toBeUndefined(); // the last one
  p.click("dt-prev");
  expect(p.view.dock.view.tab).toBe("steps");
  p.view.sel = first;
  p.press("down");
  expect(p.view.dock.id).toBe(p.view.sel);
});

test("the same row again closes them; bigger opens the window as it was opened before, with the rows around it", async () => {
  const p = await openPanel(LIST);
  const [a] = p.view.kin.get("t1");
  p.view.open(a, p.cx);
  p.view.open(a, p.cx);
  expect(p.view.dock).toBe(null);
  p.view.open(a, p.cx);
  p.draw();
  p.click("dt-bigger");
  expect(p.view.dock).toBe(null);
  expect(p.overlays).toMatchObject([{ mod: "agent-graph", kind: "window", key: "agent-details", height: 0.9, width: 1000,
    props: { detail: { pid: 5, harness: "claude", id: a.sub.id }, owner: "t1", ownerName: "Agent t1", name: a.name, panel: true, tab: "overview", at: 0, near: p.view.kin.get("t1").map((x) => ({ name: x.name })) } }]);
  expect(p.overlays[0].props.near.map((x) => Boolean(x.shell ?? x.detail))).toEqual([true, true, true]);
});

test("another machine's sub-agent, which can't be read from here, goes to its agent instead", async () => {
  const p = await openPanel([agent("box/t1", { subagents: [sub(1)] })]);
  p.view.open({ id: "box/t1#s1", owner: "box/t1", sub: sub(1), name: "x" }, p.cx);
  expect([p.view.dock ?? null, p.ran]).toEqual([null, [["agent.focus", { terminal: "box/t1" }]]]);
});
