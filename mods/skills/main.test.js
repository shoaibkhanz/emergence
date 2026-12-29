// The Skills window's file view, with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { default: Skills } = await import("./main.js");

let ran, release;
beforeEach(() => {
  ran = [];
  const slow = new Promise((r) => (release = r));
  stand.herdr = { theme: () => colors, appHome: () => "/app", home: () => "/home", props: () => ({}), exec: async (cmd, args) => {
    ran.push([cmd, ...args]);
    if (cmd === "stat") return { code: 0, stdout: "Regular File|78|5\n" };
    if (cmd === "sips") { if (args.at(-1) === "/s/a.png") await slow; return { code: 0, stdout: "pixelWidth: 4\npixelHeight: 4\n" }; }
    return { code: 0, stdout: "" };
  } };
});

// A slow picture read that a newer pick overtook (↑/↓ steps through files) deletes nothing: the shown picture is the
// newer one's, and its copy goes when the window closes.
test("an outdated picture read leaves the shown picture's copy alone", async () => {
  const view = Object.assign(Object.create(Skills.prototype), { dir: "/s", copies: [], closed: false,
    files: [{ path: "a.png", size: 78 }, { path: "b.png", size: 78 }] });
  const first = view.read("a.png");
  await view.read("b.png");
  const shown = view.view.image.copy;
  release();
  await first;
  expect(view.view.image.copy).toBe(shown);
  expect(ran.filter((c) => c[0] === "rm").flat()).not.toContain(shown); // still on screen
  await view.dropCopies(); // as the window's close does
  expect(ran.filter((c) => c[0] === "rm").flat()).toContain(shown);
});

// The window's list is the shared one: beside the file, above it when the window is narrow, hidden by the one choice.
test("the skill window lists its files in the shared tree, and ↑/↓ follow its rows", () => {
  let shown = true;
  Object.assign(stand.herdr, { settings: () => ({ zoom: 1 }), shared: (k) => (k === "files.list" ? shown : undefined), setShared() {} });
  const view = Object.assign(Object.create(Skills.prototype), { dir: "/s", name: "s", sources: [], W: 760, H: 600, handle: { focus() {} },
    files: [{ path: "SKILL.md", size: 1 }, { path: "references/a.md", size: 1 }], view: { path: "references/a.md", text: "x" } });
  const draw = () => { stand.said = []; view.render({ notify() {} }); return stand.said; };
  expect(draw()).toEqual(expect.arrayContaining(["2 files", "references", "a.md", "SKILL.md", "Copy path"]));
  shown = false;
  expect(draw()).not.toContain("references/a.md");
  expect(stand.said.filter((x) => x === "2 files")).toEqual(["2 files"]); // the button that brings the list back
});
