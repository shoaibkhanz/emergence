// Skills, compared: the order "Difference" puts them in, drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { skills } = await import("./skills.js");
const { div } = await import("gpui-kit");

const skill = (key, perCommit, without, few = false) => ({ key, n: 9, few, category: "x", perCommit, base: { perCommit: without, n: 9 }, harnesses: [], models: [] });
const drawn = (rows, state) => {
  stand.said = [];
  const box = () => div(), kids = (...a) => div().children(a.flat().filter((x) => x?.calls));
  const view = { skillSort: "value", ...state, inner: () => 900, say: box, tileRow: box, about: box, segmented: box, card: (_t, _title, _sw, body) => kids(body) };
  skills.skillsView.call(view, colors, { rows, tiles: { sessions: 20, skilled: 9, distinct: 4 } }, { label: "7 days" });
  return stand.said.filter((s) => rows.some((r) => r.key === s));
};

test("Difference sorts by the difference: the most better first, the worse after, and what can't be told last", () => {
  const rows = [skill("cheap, no gain", 1, 1), skill("too few", 1, 50, true), skill("no figure", null, 5), skill("worse", 9, 5), skill("big gain", 10, 40)];
  expect(drawn(rows)).toEqual(["big gain", "cheap, no gain", "worse", "no figure", "too few"]);
  expect(drawn(rows, { skillSort: "n" })).toEqual(["big gain", "cheap, no gain", "no figure", "too few", "worse"]); // all used as often: by name
});
