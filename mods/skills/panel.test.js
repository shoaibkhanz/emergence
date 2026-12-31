// The Library drawn through its real renderPalette(), with stand-ins for Herdr (mods/stand-ins.js).
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { ScrollHandle } = await import("gpui-base");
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
  view.lists.set("/h/.agents/skills/zed", { files: [{ path: "SKILL.md", size: 1 }, { path: "references/a.md", size: 1 }, { path: "scripts/b.sh", size: 1 }], scroll: ScrollHandle.new() });
  const render = () => {
    stand.said = []; stand.clicks = {};
    const make = ScrollHandle.new; // Herdr refuses one made while drawing
    ScrollHandle.new = () => { throw new Error("ScrollHandle.new() cannot run during render"); };
    try { view.render(cx); } finally { ScrollHandle.new = make; }
    return stand.said;
  };
  return { view, cx, render, copied };
}

test("wide: the folders head the list; a skill's page lists its files, a click shows one there, and Copy path is that file's", async () => {
  const { render, copied, cx, view } = draw(900), seen = [];
  view.scroll = { scroll_to_item: (i) => seen.push(i) };
  const said = render();
  expect(said.filter((x) => x === "Shared by your agents" || x === "Claude Code's")).toEqual(["Shared by your agents", "Claude Code's"]);
  expect(said).toEqual(expect.arrayContaining(["references", "a.md", "scripts", "b.sh", "SKILL.md", "Open in a window"]));
  stand.clicks["sk-copy"]({}, cx);
  stand.herdr.readTextFile = async (path) => `text of ${path}`;
  await new Promise((ok) => setTimeout(ok, 0));
  expect(seen).toEqual([view.childOf[view.at]]); // the files take room from the skills: the picked one stays in sight
  stand.clicks["tree-1"]({}, cx); // references/a.md: under its folder
  await new Promise((ok) => setTimeout(ok, 0));
  expect(view.file.view).toMatchObject({ path: "references/a.md", text: "text of /h/.agents/skills/zed/references/a.md" });
  render();
  stand.clicks["sk-copy"]({}, cx);
  expect(copied).toEqual(["~/.agents/skills/zed/SKILL.md", "~/.agents/skills/zed/references/a.md"]);
  stand.clicks["sk-/h/.claude/skills/x"]({ click_count: 1 }, cx); // another skill: its own page, from its start
  view.lists.set("/h/.claude/skills/x", { files: [{ path: "SKILL.md", size: 1 }] });
  expect(render()).not.toContain("Open in a window"); // one file: nothing to browse
  expect(view.file).toBe(null);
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
