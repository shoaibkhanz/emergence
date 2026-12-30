import { beforeEach, expect, test } from "bun:test";
import { stand } from "../mods/stand-ins.js";
const { openTicket, ticketOn } = await import("./ticket-chip.js");

let values, ran, body;
beforeEach(() => { values = { "tickets.on": { "ticket/t7-x": "T7" } }; ran = []; body = "prs";
  stand.herdr = { shared: (k) => values[k], setShared: (k, v) => { values[k] = v; }, run: (n) => ran.push(n), layout: () => ({ id: "r", children: [{ id: "panel", children: [{ id: "panel-body", active: body }] }] }) }; });

test("a ticket's branch on this computer gives its number, unless the Tickets panel is switched off", () => {
  expect([ticketOn("ticket/t7-x"), ticketOn("main"), ticketOn(null), ticketOn("ticket/t7-x", "box")]).toEqual(["T7", null, null, null]);
  values["panels.off"] = { tickets: true }; expect(ticketOn("ticket/t7-x")).toBe(null);
});
test("it opens the panel on that ticket, and never closes one that's showing", () => {
  openTicket("T7"); expect([values["tickets.open"].id, ran]).toEqual(["T7", ["tabs-plus.tickets"]]);
  body = "tickets"; openTicket("T7"); expect(ran.length).toBe(1);
});
