// The menu under a button: what it offers, and that a choice closes it.
import { expect, test } from "bun:test";
import { stand } from "../stand-ins.js";
const { menu } = await import("./menu.js");

test("a menu shows what's chosen on its button, each choice with its note, and closes on one", () => {
  const seen = []; stand.said.length = 0; stand.clicks = {};
  const el = menu({}, { id: "m", label: "api", tip: "Pick one", open: true, onOpen: (v) => seen.push(["open", v]), chosen: 1, choices: [["All", "3"], ["api", "2"]], pick: (i) => seen.push(["pick", i]) });
  expect(stand.said).toEqual(expect.arrayContaining(["api", "All", "3", "2"]));
  const pop = el.calls.flat(3).find((x) => x?.calls?.[0]?.[0] === "Popover"); expect(pop.calls).toContainEqual(["open", true]); // over what's under it, not pushing it down
  let told = 0; stand.clicks["m-0"]({}, { notify() { told++; } }); expect([seen, told]).toEqual([[["pick", 0], ["open", false]], 1]);
});
