// One meaning per colour and one name per state, whichever panel you look at: an open pull request is green and a merged
// one grey (amber and red are for what wants you), and an agent's state is called the same in every mod.
import { test, expect } from "bun:test";
import { stand } from "./stand-ins.js";
const { default: PrReview } = await import("./pr-review/main.js");
const { prInk } = await import("./usage/output.js");
const { URGENT } = await import("./pr-review/ui.js");
const { STATE_WORD } = await import("./agent-graph/lib.js");
const { STATUS } = await import("./side-chats/main.js");

const t = { done: "#00aa00", muted: "#aaaaaa", dim: "#777777", idle: "#888888", working: "#ddbb77", accent: "#ffbe89", blocked: "#ee9988" };

test("a pull request's state: open is green and merged grey, in Git and in Usage (as Agents draws them)", () => {
  stand.herdr = {};
  const chip = (state, isDraft = false) => PrReview.prototype.stateChip.call(PrReview.prototype, t, { state, isDraft }).calls.find(([k]) => k === "text_color")[1];
  expect([chip("OPEN"), chip("MERGED"), chip("CLOSED"), chip("OPEN", true)]).toEqual([t.done, t.muted, t.idle, t.idle]);
  expect(["open", "merged", "closed"].map((s) => prInk(t, s))).toEqual([t.done, t.muted, t.dim]);
});

test("an agent's state has one name: Needs you and Finished, as the Inbox and Jump say", () => {
  const { blocked, working, done } = STATE_WORD;
  expect([blocked, working, done]).toEqual(["Needs you", "Working", "Finished"]);
  expect(URGENT).toEqual({ blocked, working, done });
  expect(STATUS).toEqual(STATE_WORD);
});
