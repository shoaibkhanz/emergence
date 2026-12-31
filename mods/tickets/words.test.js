// What a ticket's details say and let you decide.
import { expect, test } from "bun:test";
import "../stand-ins.js";
const { replay, refuses } = await import("./lib.js");
const { checkRow, decision, history, partGate, ticketGate } = await import("./words.js");

const T = "bun test", APP = "sh app.sh", part = (name, more) => ({ name, asked: name, want: [{ what: "Tests pass", cmd: T }], ...more });
const base = [{ type: "created", id: "T1", title: "Limits", repo: "/w/api", asked: "x", h: "codex", rev: "claude" }, { type: "spec", what: "w" }];
const plan = { type: "plan", want: [{ what: "In the app", cmd: APP, app: true }], parts: [part("A")] };
const go = (...more) => replay([...base, plan, ...more].map((e, i) => ({ at: i * 60000, ...(e.type === "started" && { plan: 120000 }), ...e })));
const start = { type: "started" }, h = (head, n = 1) => ({ type: "handin", n, head }), tried = (on, got, n = 1, cmd = T, more) => ({ type: "tried", n, on, got, cmd, ...more }), fine = { type: "reviewed", n: 1, head: "a1", problems: [] };

test("every decision offered can really be made, at every point of a ticket's life", () => {
  const life = [start, h("a1"), tried("a1", "failed"), h("a2"), tried("a2", "passed"), { ...fine, head: "a2" }, { type: "added", by: 1, parts: [part("B", { risk: "it changes how people pay", want: [{ what: "One", cmd: "new" }] })] },
    { type: "allowed", cmd: "new" }, h("b1", 2), tried("b1", "untried", 2, "new", { why: "No network." }), { type: "approved", n: 2, head: "b1" }, { type: "reviewed", n: 2, head: "b1", problems: [] }, { type: "approved", n: 2, head: "b1" }, tried("b1", "passed", null, APP), { type: "approved", n: null, head: "b1" }];
  const seen = [];
  for (let i = 0; i <= life.length; i++) {
    const t = go(...life.slice(0, i));
    expect(t.odd).toEqual([]);
    for (const p of [null, ...t.parts]) {
      const d = decision(t, p), back = d?.no && !d.no[1] ? { ...d.back, text: "Change this." } : null;
      for (const e of [d?.yes?.[1], d?.no?.[1], back].filter(Boolean)) expect([i, e.type, refuses(t, e)]).toEqual([i, e.type, null]);
      if (d) seen.push(d.yes?.[0] ?? d.no[0]);
      expect((p ? partGate(t, p) : ticketGate(t)).every((s) => typeof s === "string" && !/undefined|null/.test(s))).toBe(true);
    }
  }
  expect([...new Set(seen)]).toEqual(["Start", "Allow this command", "Go on without it", "Approve with 1 check not tried", "Approve", "Send back…"]);
});

test("a check that didn't pass never reads as one that did", () => {
  const word = (...e) => { const t = go(start, ...e); return checkRow(t, t.parts[0], t.parts[0].want[0]); };
  expect(word()).toMatchObject({ word: "Not checked", tone: null, says: "Not tried yet." });
  expect(word(h("a1"), tried("a1", "passed"))).toMatchObject({ word: "Passed", tone: "done" });
  expect(word(h("a1"), tried("a1", "failed", 1, T, { out: "1 fail" }))).toMatchObject({ word: "Failed", tone: "blocked", out: "1 fail" });
  expect(word(h("a1"), tried("a1", "untried", 1, T, { why: "No bun." }))).toMatchObject({ word: "Not checked", tone: null });
  const old = word(h("a1"), tried("a1", "failed"), h("a2")); // committed again: the old result no longer counts
  expect(old).toMatchObject({ word: "Not checked", out: null });
  expect(old.says).toMatch(/^Before the last change. It was failed at/);
});

test("something failed: sending it back stands out", () => {
  const rounds = ["a1", "a2", "a3"].flatMap((c) => [h(c), tried(c, "failed")]), t = go(start, ...rounds);
  expect(decision(t, t.parts[0])).toMatchObject({ yes: ["Approve with 1 check failed", {}], backFirst: true });
});

test("history is what happened, the newest first, for the ticket or one sub-ticket, and never what was refused", () => {
  const t = go({ type: "approved", n: null, head: "x" }, start, h("abcdef123456"), tried("abcdef123456", "passed"));
  expect(history(t).map(([, w]) => w)).toEqual(["bun test passed (1)", "Committed abcdef1 (1)", "You started the plan", "Codex planned 1 sub-ticket", "Codex wrote the spec", "You created it"]);
  expect(history(t, 1).map(([, w]) => w)).toEqual(["bun test passed", "Committed abcdef1"]);
});

test("a sub-ticket behind one that didn't pass its checks says it waits for you, not that it's next", () => {
  const t = go({ ...start }, h("a1"), tried("a1", "untried", 1, T, { why: "No bun." })), more = { ...t, parts: [...t.parts, { ...t.parts[0], n: 2, stage: "todo", why: null, from: null, after: [] }] };
  expect(partGate(more, more.parts[1])[1]).toContain("It waits for 1, which didn't pass its checks");
  expect(partGate(t, t.parts[0])[1]).toContain("1 check couldn't be tried");
});
