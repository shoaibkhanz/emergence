// Picking an agent, its model and its effort: the lists are the program's own, and an unset one is its default.
import { beforeEach, expect, test } from "bun:test";
import { stand } from "../stand-ins.js";
const { Who } = await import("./who.js");

const cx = { notify() {}, spawn: (f) => f(cx) }, settle = () => new Promise((r) => setTimeout(r, 5));
let now, who, asked;
const draw = () => { stand.said.length = 0; stand.clicks = {}; who.render({}, ["claude", "pi"]); return stand.said; };
beforeEach(() => {
  asked = []; now = { h: "pi", model: null, effort: null }; who = new Who({ id: "w", get: () => now, set: (x) => { now = x; } });
  stand.herdr = { exec: async (cmd, args) => { asked.push([cmd, ...args]); return { code: 0, stderr: "", stdout: "provider  model  context  max-out  thinking  images\na  deep  1M  1K  yes  no\na  quick  1M  1K  no  no\n" }; } };
});

test("its models are asked for once, when the menu opens, and picking one keeps only an effort it takes", async () => {
  expect(draw()).toEqual(expect.arrayContaining(["Default model", "Default effort"])); expect(asked).toEqual([]);
  who.ask(cx); await settle(); who.ask(cx); expect(asked).toEqual([["pi", "--list-models"]]);
  draw(); stand.clicks["w-effort-5"]({}, cx); expect(now).toEqual({ h: "pi", model: null, effort: "high" });
  draw(); stand.clicks["w-model-1"]({}, cx); expect(now).toEqual({ h: "pi", model: "a/deep", effort: "high" }); expect(draw()).toEqual(expect.arrayContaining(["deep", "High effort"]));
  stand.clicks["w-model-2"]({}, cx); expect(now).toEqual({ h: "pi", model: "a/quick", effort: null }); draw(); expect(stand.clicks["w-effort"]).toBeUndefined(); expect(stand.clicks["w-effort-1"]).toBeUndefined(); // it has none to set
  draw(); stand.clicks["w-model-0"]({}, cx); expect(now.model).toBe(null);
  draw(); stand.clicks["w-claude"]({}, cx); expect(now).toEqual({ h: "claude", model: null, effort: null });
});
test("a window closed while a list was coming doesn't keep it from the next one", async () => {
  const { exec } = stand.herdr, omp = { h: "omp", model: null, effort: null }; now = omp;
  stand.herdr.exec = () => new Promise(() => {}); who.ask(cx);
  stand.herdr.exec = exec; const next = new Who({ id: "w", get: () => omp, set() {} }); next.ask(cx); await settle(); expect(next.found.omp).toBeTruthy();
});
