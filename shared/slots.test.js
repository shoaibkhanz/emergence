import { test, expect } from "bun:test";
import { show } from "./slots.js";

test("show: the panel, its Side view, the slot, then the keyboard unless focus is false", () => {
  const ran = [], run = (name, args) => ran.push([name, ...Object.values(args)].join(" "));
  const SHOWN = ["layout.show panel", "layout.select panel-body side", "layout.select side-slots side-2", "layout.show side-slots"];
  show(run, "side-2");
  show(run, "side-2", false);
  expect(ran).toEqual([...SHOWN, "pane.focus side-2", ...SHOWN]);
});
