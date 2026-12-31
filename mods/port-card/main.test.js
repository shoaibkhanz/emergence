// The port card, drawn with stand-ins for Herdr's modules (mods/stand-ins.js): its addresses, warning and buttons.
import { test, expect, mock } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";

const real = { ...await import("./dialog.js") }, pressed = {};
mock.module("./dialog.js", () => ({ ...real, dialogButton(t, id, label, on, danger, onClick) {
  pressed[id] = { label, on };
  return real.dialogButton(t, id, label, on, danger, onClick);
} }));
const { default: PortCard } = await import("./main.js");

const server = { pid: 7, port: 5173, ports: [5173], command: "python3", hosts: ["*"], url: "http://localhost:5173", web: true, network: true, cwd: "/x", kind: "web", age: 5 };
const who = { kind: "sure", agent: true, program: null, line1: "Claude", line2: "", folder: "/x", folderText: "x", status: "working" };

async function card(s = server) {
  const tasks = [];
  stand.herdr = { props: () => ({ server: s, who }), theme: () => colors, setShared() {},
    exec: async (cmd) => ({ code: 0, stdout: cmd.endsWith("route") ? "  interface: en0\n" : cmd.endsWith("ipconfig") ? "192.168.1.24\n" : "" }) };
  const view = new PortCard(), cx = initCx();
  cx.timer.after = () => {};
  const found = view.findHost;
  view.findHost = (c) => { const t = found.call(view, c); tasks.push(t); return t; };
  view.init({}, cx);
  await Promise.all(tasks);
  stand.said = [];
  view.render();
  return stand.said;
}

test("both addresses and the warning; Open in browser is the button Enter presses, Stop never", async () => {
  const said = await card();
  for (const text of ["Port 5173", "This Mac", "localhost:5173", "Your network", "192.168.1.24:5173", "Anyone on the same network can open it."]) expect(said).toContain(text);
  expect(Object.values(pressed).map((b) => [b.label, b.on])).toEqual([["Stop…", false], ["Go to agent", false], ["Open in browser", true]]);
});

test("a server only this Mac reaches has one address and says so", async () => {
  const said = await card({ ...server, hosts: ["127.0.0.1"], network: false });
  expect([said.includes("Your network"), said.includes("Only this Mac can open it.")]).toEqual([false, true]);
});
