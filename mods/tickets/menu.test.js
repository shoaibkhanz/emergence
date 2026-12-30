// The menu under a button: what it offers, and that a choice closes it.
import { expect, test } from "bun:test";
import { stand } from "../stand-ins.js";
const { matching, menu } = await import("./menu.js");

test("a menu shows what's chosen on its button, each choice with its note, and closes on one", () => {
  const seen = []; stand.said.length = 0; stand.clicks = {};
  const el = menu({}, { id: "m", label: "api", tip: "Pick one", open: true, onOpen: (v) => seen.push(["open", v]), chosen: 1, choices: [["All", "3"], ["api", "2"]], pick: (i) => seen.push(["pick", i]) });
  expect(stand.said).toEqual(expect.arrayContaining(["api", "All", "3", "2"]));
  const pop = el.calls.flat(3).find((x) => x?.calls?.[0]?.[0] === "Popover"); expect(pop.calls).toContainEqual(["open", true]); // over what's under it, not pushing it down
  let told = 0; stand.clicks["m-0"]({}, { notify() { told++; } }); expect([seen, told]).toEqual([[["pick", 0], ["open", false]], 1]);
});

test("typing finds a choice by any of its words, and a long list says how many more there are", () => {
  const all = [["Default", ""], ["Opus", "anthropic", "anthropic/claude-opus"], ["GPT", "openrouter", "openai/gpt"]];
  expect(matching(all, "")).toHaveLength(3); expect(matching(all, "opus ANTH").map((c) => c.i)).toEqual([1]); expect(matching(all, "openai").map((c) => c.i)).toEqual([2]);
  const many = Array.from({ length: 100 }, (_, i) => [`m${i}`, ""]), draw = (typed) => { stand.said.length = 0; menu({}, { id: "m", label: "x", tip: "x", open: true, onOpen() {}, choices: many, chosen: 0, pick() {}, search: { value: () => typed } }); return stand.said; };
  expect(draw("")).toContain("40 more. Type to find one."); expect(draw("m99")).toEqual(expect.arrayContaining(["m99"])); expect(draw("zzz")).toContain("Nothing matches.");
});
