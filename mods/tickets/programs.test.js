// What each agent program is started with, and how its own list of models is read.
import { expect, test } from "bun:test";
import { HARNESS, argvOf, effortName, pickedWords } from "./programs.js";

const place = { common: "/r/.git", own: "/r/.git/worktrees/x", branch: "ticket/t1-x" }, picks = (h) => argvOf({ h, model: "m/x", effort: "xhigh" }, place).slice(argvOf({ h }, place).length);
test("what you picked is given to each program its own way; what you didn't isn't mentioned", () => {
  expect(picks("claude")).toEqual(["--model", "m/x", "--effort", "xhigh"]);
  expect(picks("codex")).toEqual(["-m", "m/x", "-c", 'model_reasoning_effort="xhigh"']);
  for (const h of ["pi", "omp"]) expect(picks(h)).toEqual(["--model", "m/x", "--thinking", "xhigh"]);
  for (const h of ["claude", "pi", "omp"]) expect(argvOf({ h, model: null, effort: null }, place)).toEqual([h]);
  expect(argvOf({ h: "pi", model: null, effort: "low" }, place)).toEqual(["pi", "--thinking", "low"]);
  expect(argvOf({ h: "other" }, place)).toBe(null);
});

test("each program's own list is read: its models, who serves them, and the effort each takes", () => {
  const read = (h, out) => HARNESS[h].models.read(out);
  expect(read("codex", JSON.stringify({ models: [{ slug: "gpt-9", display_name: "GPT-9", visibility: "list", supported_reasoning_levels: [{ effort: "low" }] }, { slug: "own", visibility: "hide" }] }))).toEqual([{ id: "gpt-9", name: "GPT-9", from: "", efforts: ["low"] }]);
  expect(read("omp", JSON.stringify({ models: [{ provider: "a", id: "m", selector: "a/m", name: "M", thinking: ["low", "max"] }, { provider: "b", id: "n", selector: "b/n", name: "N", thinking: null }] }))).toEqual([{ id: "a/m", name: "M", from: "a", efforts: ["low", "max"] }, { id: "b/n", name: "N", from: "b", efforts: [] }]);
  const pi = read("pi", "provider  model  context  max-out  thinking  images\nanthropic  claude-x  1M  128K  yes  yes\nopenrouter  z/y:free  8K  4K  no  no\n\n");
  expect(pi.map((m) => [m.id, m.efforts.length > 0])).toEqual([["anthropic/claude-x", true], ["openrouter/z/y:free", false]]);
});

test("what was picked is said in words", () => {
  expect([pickedWords({ h: "pi", model: null, effort: null }), pickedWords({ model: "a/claude-x", effort: "xhigh" }), effortName("low")]).toEqual([null, "claude-x, extra high effort", "Low"]);
});
