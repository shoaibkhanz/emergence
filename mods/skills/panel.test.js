// The Library drawn through its real renderPalette(), with stand-ins for Herdr (mods/stand-ins.js).
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Skills } = await import("./main.js?panel");

const long = "a-skill-with-a-rather-long-name-that-should-not-be-cut";
function draw(width) {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.window = { viewport_size: () => ({ width: 1200, height: 900 }) };
  const copied = [];
  stand.herdr = { theme: () => colors, settings: () => ({ zoom: 1 }), props: () => ({ panel: true }), home: () => "/h", layout: () => null, focused: () => null,
    spaces: () => [], shared: () => undefined, setShared() {}, run() {}, nextCommand: () => new Promise(() => {}), exec: async () => ({ code: 0, stdout: "" }),
    readTextFile: async () => null };
  const view = Object.create(Skills.prototype), cx = Object.assign(initCx(), { write_to_clipboard: (x) => copied.push(x) });
  cx.sleep = async () => {};
  view.init({}, cx);
  view.width = width;
  // A scan's result, put where load() puts it: the module's cache is private, so pool() answers for it.
  const skills = [{ name: long, description: "d", sources: ["Claude"], real: "/h/.claude/skills/x", dir: "/h/.claude/skills/x", body: "# x" },
    { name: "zed", description: "", sources: ["Agents"], real: "/h/.agents/skills/zed", dir: "/h/.agents/skills/zed", body: "" }];
  view.pool = () => skills;
  view.lists.set("/h/.agents/skills/zed", [{ path: "SKILL.md", size: 1 }, { path: "references/a.md", size: 1 }, { path: "scripts/b.sh", size: 1 }]);
  const render = () => { stand.said = []; stand.clicks = {}; view.render(cx); return stand.said; };
  return { view, cx, render, copied };
}

test("wide: the folders head the list, and the picked skill's page opens its other files and copies its path", () => {
  const { render, copied, cx } = draw(640);
  const said = render();
  expect(said.filter((x) => x === "Shared by your agents" || x === "Claude Code's")).toEqual(["Shared by your agents", "Claude Code's"]);
  expect(said).toContain("Open its 2 other files");
  stand.clicks["sk-copy"]({}, cx);
  expect(copied).toEqual(["~/.agents/skills/zed/SKILL.md"]);
});

test.each([300, 480])("narrow (%i px): the list alone; a click shows the skill's page, and Back returns", (width) => {
  const { render, cx, view } = draw(width);
  expect(render()).not.toContain("Copy path");
  stand.clicks["sk-/h/.claude/skills/x"]({ click_count: 1 }, cx);
  const said = render();
  expect(said).toContain("Copy path");
  expect(said).toContain(long);
  expect(said).not.toContain("Claude Code's");
  stand.clicks["sk-back"]({}, cx);
  expect(view.reading).toBe(false);
});

test.each([300, 480, 640, 1000])("at %i px a long name is drawn whole", (width) => {
  expect(draw(width).render()).toContain(long);
});
