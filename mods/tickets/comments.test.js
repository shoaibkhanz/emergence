// Your comments on a plan's lines: what they're about, and the words the agent gets.
import { expect, test } from "bun:test";
import "../stand-ins.js";
import { replay } from "./lib.js";
const { inWords, planLines } = await import("./comments.js");

const at = (events) => replay(events.map((e, i) => ({ at: i, ...e })));
const T = at([{ type: "created", id: "T1", title: "Limits", repo: "/r", asked: "x", h: "pi", rev: "omp" }, { type: "spec", what: "Each client is limited.", out: ["Plans"] },
  { type: "plan", parts: [{ name: "Count", asked: "Count each client", want: [{ what: "Tests pass", cmd: "bun test" }] }, { name: "Refuse", asked: "Say 429" }], want: [{ what: "In the app", cmd: "sh app.sh", app: true }] }]);

test("every line of the spec and the plan can be commented on, in the order it's read", () => {
  expect(planLines(T).map((l) => l.key)).toEqual(["all", "what", "done.0", "out.0", "1", "1.0", "2", "want.0"]);
});
test("the agent reads what you wrote about all of it, then each comment with the line it's about, in the plan's order", () => {
  expect(inWords(T, { 2: "Send Retry-After too.\nIn seconds.", "out.0": "Include them.", gone: "x", all: "Keep it small." })).toBe(
    'On the whole plan:\nKeep it small.\n\nOn what is left out, "Plans":\nInclude them.\n\nOn sub-ticket 2, "Refuse":\nSend Retry-After too.\nIn seconds.');
  expect(inWords(T, {})).toBe("");
  expect(inWords(T, { "1.0": "Use -t" })).toBe('On a check of sub-ticket 1, "Tests pass: bun test":\nUse -t');
});
