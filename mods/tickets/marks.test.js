// Only two things have a colour: what's being worked on, and what waits for you.
import { expect, test } from "bun:test";
import "../stand-ins.js";
const { toneInk } = await import("./marks.js");

test("green is being worked on, red waits for you, the rest is white or grey", () => {
  const t = { done: "green", blocked: "red", foreground: "white", muted: "grey" };
  expect(["now", "you", "done", "next", "wait"].map((tone) => toneInk(t, tone))).toEqual(["green", "red", "white", "grey", "grey"]);
});
