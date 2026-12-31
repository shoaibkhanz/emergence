import { test, expect } from "bun:test";
import { rows, layers, strokes, BOARD } from "./lib.js";

test("rows: bound keys from keys.json, unbound shows —, in-mod keys as written, filter", () => {
  const b = [{ action: "tabs-plus.graph", keys: "cmd-shift-a" }, { action: "spaces-plus.back", keys: "ctrl-l" }];
  const all = Object.fromEntries(rows(b).flatMap(([, list]) => list).map(([k, w]) => [w, k]));
  expect(all["Agents: every agent, its worktree and PR"]).toBe("⌘⇧A");
  expect(all["Git: review pull requests and compare branches"]).toBe("—");
  expect(all["Find across the PR"]).toBe("⌘F");
  expect(rows(b).find(([, list]) => list.some(([, w]) => w === "Find across the PR"))[0]).toBe("Git");
  expect(rows(b, "git log")).toEqual([["Git", [["↑ ↓ · ← → · ↵ · / or ⌘F", "Git log: move · parent / child · into the commit's files (an uncommitted row: Changes) · search"]]]]); // as README lists them
  expect(all["Back to the terminal you came from"]).toBe("⌃L · Esc");
  expect(all["Move between panes and (n)vim splits (nav-keys, optional)"]).toBe("—");
  expect(rows(b, "archive")).toEqual([["Sidebar", [["→", "On a worktree: archive it, or delete it permanently (asks first; also on right-click)"]]]]);
});

test("rows: an action bound in several sections shows the binding from the section the row names", () => {
  const b = [{ section: "mod:ports", action: "inbox.focus", keys: "ctrl-k" }, { section: "mod:spaces-plus", action: "inbox.focus", keys: "ctrl-j" }];
  const all = Object.fromEntries(rows(b).flatMap(([, list]) => list).map(([k, w]) => [w, k]));
  expect(all["Spaces → Inbox"]).toBe("⌃J");
  expect(all["Ports → Inbox"]).toBe("⌃K");
});

test("rows over the repo's keys.json: every sidebar move and the side chat key show their key", async () => {
  const keys = JSON.parse(await Bun.file(new URL("../../keys.json", import.meta.url)).text());
  const b = Object.entries(keys).flatMap(([section, map]) => Object.entries(map).map(([k, action]) => ({ section, action, keys: k })));
  const all = Object.fromEntries(rows(b).flatMap(([, list]) => list).map(([k, w]) => [w, k]));
  expect(all["Spaces → Inbox"]).toBe("⌃J");
  expect(all["Inbox → Ports"]).toBe("⌃J");
  expect(all["Ports → Side chats"]).toBe("⌃J");
  expect(all["Side chats → Ports"]).toBe("⌃K");
  expect(all["Ports → Inbox"]).toBe("⌃K");
  expect(all["Inbox → Spaces"]).toBe("⌃K");
  expect(all["New side chat: ask the focused agent something, in a copy beside it"]).toBe("⌘⌥/");
  expect(all["Changes: what's changed in the repo, in the Git panel"]).toBe("⌘⇧G");
  expect(Object.keys(all).join()).not.toContain("thinner"); // ⌘⌥B is gone, with the narrow sizes
  expect(b.filter((x) => x.keys === "cmd-alt-b" || x.action === "tabs-plus.thinner")).toEqual([]);
  expect(all["Inbox → Side chats"]).toBeUndefined(); // Side chats is last, after Ports
});

test("rows: Spaces' n, o and r, after the delete keys", () => {
  expect(rows([], "worktree").find(([s]) => s === "Sidebar")[1].slice(4)).toEqual([
    ["n", "New worktree, branched from the repo's main checkout (Herdr's dialog)"],
    ["o", "Open one of the repo's worktrees (Herdr's dialog)"],
    ["r", "Rename: on an open worktree, its branch and space (asks first); elsewhere, the space"]]);
});

test("layers: every key of every listed row is lit on the keyboard picture's layer for it, from the same bindings", async () => {
  const keys = JSON.parse(await Bun.file(new URL("../../keys.json", import.meta.url)).text());
  const b = Object.entries(keys).flatMap(([section, map]) => Object.entries(map).map(([k, action]) => ({ section, action, keys: k })));
  const all = layers(b, true), listed = rows(b, "", true).flatMap(([, list]) => list);
  for (const [text, what] of listed) for (const { mods, key } of strokes(text)) {
    const layer = all.find((l) => (mods ? l.id === mods : !l.mods.length && l.rows.some((r) => r[1] === what)));
    expect([what, key, Boolean(layer?.keys[key]?.label)]).toEqual([what, key, true]);
    expect(layer.rows.map((r) => r[1])).toContain(what);
    expect([what, key, BOARD.flat().includes(key)]).toEqual([what, key, true]); // the repo's own keys all have a place
  }
  expect(all.slice(0, 4).map((l) => l.name)).toEqual(["⌘⇧", "⌘", "⌘⌥", "⌃"]);
  expect(all[0].keys.A).toEqual({ label: "Agents", action: "tabs-plus.graph" });
  const moved = layers([{ action: "tabs-plus.graph", keys: "cmd-alt-j", section: "layout:emergence" }]); // rebound: the picture follows
  expect(moved.find((l) => l.id === "⌘⌥").keys.J.label).toBe("Agents");
  expect(moved.find((l) => l.id === "⌘⇧")?.keys.A).toBeUndefined();
});

test("strokes: glyphs, keys.json's spelling, a pair of keys and a named one", () => {
  expect(strokes("⌘⇧A · ctrl-h · [ ] · / or ⌘F · ⌘Enter · Esc · —")).toEqual([{ mods: "⌘⇧", key: "A" }, { mods: "⌃", key: "H" }, { mods: "", key: "[" },
    { mods: "", key: "]" }, { mods: "", key: "/" }, { mods: "⌘", key: "F" }, { mods: "⌘", key: "↵" }, { mods: "", key: "Esc" }]);
});

test("Tickets' keys are listed only while it's switched on", () => {
  const b = [{ action: "tabs-plus.tickets", keys: "cmd-shift-y", section: "global" }], says = (x) => /ticket/i.test(JSON.stringify(x));
  expect([says(rows(b)), says(layers(b)), says(rows(b, "", true)), says(layers(b, true))]).toEqual([false, false, true, true]);
});
