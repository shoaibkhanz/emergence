// Which skills are used and which aren't, drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { skillUse, useOf } = await import("./skill-use.js");
const { div } = await import("gpui-kit");

const run = (h, start, skills, sub = false) => ({ h, start, sub, skills: Object.fromEntries(skills.map((k) => [k, 1])) });
const skill = (name, dir = name, sources = ["Claude"]) => ({ name, real: `/s/${dir}`, sources });
const RUNS = [run("claude", 10, ["tdd", "pr"]), run("codex", 20, ["tdd"]), run("claude", 30, ["pr"], true), run("claude", 1, ["old"]), run("omp", 25, [])];
const INSTALLED = [skill("tdd"), skill("Pull requests", "pr"), skill("old"), skill("superpowers:never", "x"), skill("never", "y", ["superpowers"])];

test("every skill by how many runs used it, a sub-agent's too, and the installed ones nothing used, never used first", () => {
  const { used, idle, installed } = useOf(RUNS, { from: 5, to: 40 }, INSTALLED);
  expect(used).toEqual([{ key: "pr", n: 2, last: 30 }, { key: "tdd", n: 2, last: 20 }]);
  expect(idle).toEqual([{ name: "never", sources: ["Claude", "superpowers"], last: null }, { name: "old", sources: ["Claude"], last: 1 }]);
  expect(installed).toBe(4); // one name in two places is one skill
});

test("only the harnesses shown count, and nothing is called unused before the installed ones are read", () => {
  expect(useOf(RUNS, { from: 5, to: 40, harnesses: new Set(["codex"]) }, INSTALLED).idle.map((x) => x.name)).toEqual(["never", "old", "Pull requests"]);
  expect(useOf(RUNS, { from: 5, to: 40 }, null).idle).toBe(null);
});

test("a long list shows its first twelve until asked for the rest", () => {
  const many = useOf(Array.from({ length: 15 }, (_, i) => run("claude", 10, [`s${String(i).padStart(2, "0")}`])), { from: 0, to: 40 }, []);
  const said = (all) => {
    stand.said = [];
    skillUse.skillUse.call({ allUsed: all, inner: () => 900, card: (_t, _title, right, body) => div().child(body) }, colors, many, { label: "the last 7 days" });
    return stand.said;
  };
  expect(said(false).filter((s) => /^s\d\d$/.test(s)).length).toBe(12);
  expect(said(false)).toContain("Show all 15");
  expect(said(true).filter((s) => /^s\d\d$/.test(s)).length).toBe(15);
});
