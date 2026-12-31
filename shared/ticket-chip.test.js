import { beforeEach, expect, test } from "bun:test";
import { stand } from "../mods/stand-ins.js";
const { openTicket, ticketOn } = await import("./ticket-chip.js");

let values, ran, body;
beforeEach(() => { values = { "tickets.enabled": true, "tickets.on": { "/w/t7": "T7" } }; ran = []; body = "prs";
  stand.herdr = { shared: (k) => values[k], setShared: (k, v) => { values[k] = v; }, run: (n) => ran.push(n), layout: () => ({ id: "r", children: [{ id: "panel", children: [{ id: "panel-body", active: body }] }] }) }; });

test("a ticket's branch on this computer gives its number, only while Tickets is switched on", () => {
  expect([ticketOn("/w/t7"), ticketOn("/w/other"), ticketOn(null), ticketOn("/w/t7", "box")]).toEqual(["T7", null, null, null]);
  delete values["tickets.enabled"]; expect(ticketOn("/w/t7")).toBe(null);
});
test("it opens the panel on that ticket, and never closes one that's showing", () => {
  openTicket("T7"); expect([values["tickets.open"].id, ran]).toEqual(["T7", ["tabs-plus.tickets"]]);
  body = "tickets"; openTicket("T7"); expect(ran.length).toBe(1);
});
