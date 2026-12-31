// The welcome page drawn with stand-ins (mods/stand-ins.js): what it offers, its ticks, and its buttons.
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Welcome } = await import("./main.js");

test("six things to try with a tick on the tried, two prompts to copy, and what's missing with its fix", async () => {
  const ran = [], copied = [];
  stand.herdr = { theme: () => colors, shared: (k) => k === "welcome.tried.jump", keys: () => [{ action: "mod.open:jump", keys: "cmd-e" }],
    settings: () => ({ theme: "default" }), props: () => ({ overlay: "o" }), setShared() {}, closeOverlay() {}, run: (...a) => ran.push(a),
    exec: async () => ({ code: 1 }), knownAgents: async () => [{ key: "claude", installed: true }] };
  const view = new Welcome(), cx = Object.assign(initCx(), { write_to_clipboard: (t) => copied.push(t) });
  view.init({}, cx);
  await new Promise((r) => setTimeout(r, 0));
  stand.said = []; stand.tips = []; stand.clicks = {};
  view.render(cx);
  for (const words of ["Inbox", "Jump", "Agents", "Side chat", "Review a pull request", "Usage", "1 / 6", "⌘", "E", "Found here: Claude Code",
    "Still to set up", "Graphviz not found", "Emergence theme is off"]) expect(stand.said).toContain(words);
  expect(stand.tips).toContain("Tried");
  for (const id of ["ew-copy-0", "ew-copy-1", "ew-copy-dot"]) stand.clicks[id]();
  expect(copied).toEqual(["Have Codex review this branch, read-only.", "Draw how a request reaches the database.", "brew install graphviz"]);
  stand.clicks["ew-fix-theme"]();
  stand.clicks["ew-jump"]();
  expect(ran).toEqual([["app.theme", { name: "emergence" }], ["mod.open", { name: "jump" }]]);
});
