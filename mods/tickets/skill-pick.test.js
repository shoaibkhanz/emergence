import { expect, test } from "bun:test";
import "../stand-ins.js";
const { SkillPick, mentioned } = await import("./skill-pick.js");

const all = [{ name: "tdd", path: "/s/tdd", from: "" }, { name: "ponytail:audit", path: "/p/audit", from: "" }];
test("a skill is named by /name on its own, never by a path or part of a word", () => {
  const names = (text) => mentioned(text, all).map((s) => s.name);
  expect(names("Use /tdd, then /ponytail:audit.")).toEqual(["tdd", "ponytail:audit"]); expect(names("(/TDD)")).toEqual(["tdd"]);
  for (const text of ["see src/tdd", "/tdd/x.js", "/tddish", "https://x.y/tdd", "tdd"]) expect(names(text)).toEqual([]);
});
test("one that's picked and written goes once", () => {
  let kept = []; const pick = new SkillPick({ get: () => kept, set: (s) => { kept = s; }, text: () => "With /tdd" }); pick.all = all;
  pick.pick(0); expect(kept).toEqual([]); pick.pick(1); expect(pick.chosen()).toEqual([{ name: "ponytail:audit", path: "/p/audit" }, { name: "tdd", path: "/s/tdd" }]);
});
