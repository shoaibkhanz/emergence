// Saving tickets, over a real folder that checks what was there before it writes, as Herdr's writeTextFile does.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
const { addEvent, createTicket, readTickets } = await import("./store.js");

const fields = { title: "Rate limits", repo: "/w/api", asked: "Add rate limits.", h: "codex", rev: "claude" };
const spec = { type: "spec", what: "One client can't slow the rest down." };
let home, before;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "tickets-"));
  before = () => {}; // runs between a read and the write after it: another window
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => home, readTextFile: async (p) => read(p),
    writeTextFile: async (p, text, expected) => { const b = before; before = () => {}; await b(); if (read(p) !== expected) throw new Error("The file changed outside Herdr."); writeFileSync(p, text); },
    exec: async (cmd, args) => { const r = Bun.spawnSync([cmd, ...args]); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(home, { recursive: true, force: true }));
const file = (id) => join(home, "data", "tickets", `${id}.json`);

test("a ticket is a file of what happened, with no stage in it", async () => {
  expect(await readTickets()).toEqual([]);
  expect(await createTicket(fields)).toMatchObject({ id: "T1", stage: "spec" });
  expect(await addEvent("T1", spec)).toMatchObject({ stage: "plan" });
  expect(JSON.parse(readFileSync(file("T1"), "utf8")).events.map((e) => e.type)).toEqual(["created", "spec"]);
  expect(readFileSync(file("T1"), "utf8")).not.toContain("stage");
  expect(await readTickets()).toMatchObject([{ id: "T1", stage: "plan" }]);
});

test("two windows at once: neither loses the other's, and numbers are never shared", async () => {
  before = () => createTicket({ ...fields, title: "The other window's" });
  expect((await createTicket(fields)).id).toBe("T2");
  before = () => addEvent("T1", spec);
  await expect(addEvent("T1", { ...spec, what: "Mine" })).resolves.toMatchObject({ spec: { what: "Mine" } }); // read again, and still allowed
  before = () => addEvent("T2", { type: "stopped" });
  await expect(addEvent("T2", spec)).rejects.toThrow("The ticket was stopped."); // read again: no longer allowed
});

test("what can't happen isn't written, and says why", async () => {
  await createTicket(fields);
  const was = readFileSync(file("T1"), "utf8");
  await expect(addEvent("T1", { type: "started" })).rejects.toThrow("There's no plan to start.");
  await expect(addEvent("T9", spec)).rejects.toThrow("There's no such ticket.");
  await expect(addEvent("../T1", spec)).rejects.toThrow();
  await expect(createTicket({ ...fields, title: " " })).rejects.toThrow("title");
  expect(readFileSync(file("T1"), "utf8")).toBe(was);
  expect(readdirSync(join(home, "data", "tickets"))).toEqual(["T1.json"]);
});

test("a file that can't be read is shown as that, isn't written over, and hides no other", async () => {
  await createTicket(fields); await createTicket(fields); await createTicket(fields);
  await createTicket(fields); await createTicket(fields);
  writeFileSync(file("T1"), "{ broken");
  writeFileSync(file("T4"), JSON.stringify({ v: 1, events: [{ type: "created" }] })); // not a whole ticket
  writeFileSync(file("T5"), readFileSync(file("T3"))); // a copy: a decision on it would be written to T3
  writeFileSync(file("T2"), JSON.stringify({ v: 2, events: [] }));
  const [five, four, three, two, one] = await readTickets(); // the newest first
  expect([five, four].map((t) => t.unreadable)).toEqual(["This ticket's file can't be read.", "This ticket's file can't be read."]);
  expect(three.id).toBe("T3");
  expect(two).toEqual({ id: "T2", unreadable: "A newer Emergence made this ticket." });
  expect(one).toEqual({ id: "T1", unreadable: "This ticket's file can't be read." });
  await expect(addEvent("T1", spec)).rejects.toThrow("can't be read");
  expect(readFileSync(file("T1"), "utf8")).toBe("{ broken");
  expect((await createTicket(fields)).id).toBe("T6");
});
test("a title is one line with no keys in it, since it's typed into a terminal", async () => { expect((await createTicket({ title: "Wrong\u001b\u0003\n!rm x", repo: "/r", asked: "x", h: "pi", rev: "omp" })).title).toBe("Wrong !rm x"); });
