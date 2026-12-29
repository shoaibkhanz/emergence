// The keys window drawn with stand-ins (mods/stand-ins.js): the picture's layers, and the whole list beside them.
import { test, expect } from "bun:test";
import { stand, colors, initCx, textBox } from "../stand-ins.js";
import { rows } from "./lib.js";
const { default: Keys } = await import("./main.js");

test("All keys and typing both list the rows as before; ← → pick a layer only with the box empty", () => {
  const cx = initCx(), box = textBox(cx), ran = [];
  stand.input = box;
  stand.herdr = { keys: () => [{ action: "tabs-plus.graph", keys: "cmd-shift-a" }], theme: () => colors, setShared() {}, shared() {}, props: () => ({ overlay: "o" }),
    closeOverlay() {}, run: (...a) => ran.push(a), settings: () => ({ zoom: 1 }) };
  const view = new Keys();
  view.init({}, cx);
  const draw = () => { stand.said = []; stand.clicks = {}; view.render(); return stand.said; };
  draw();
  stand.clicks["ek-seg-all"]({}, cx);
  const all = draw();
  for (const [, list] of rows(stand.herdr.keys())) for (const [, what] of list) expect(all).toContain(what);
  box.type("git log");
  expect(draw().filter((s) => s.startsWith("Git log:"))).toHaveLength(1);
  view.key({ key: "right" }, ["a", "b"], cx);
  expect(view.layer).toBe("all");
  box.type("");
  view.key({ key: "right" }, ["all", "b"], cx);
  expect(view.layer).toBe("b");
});
