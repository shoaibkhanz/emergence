// The Git card drawn with stand-ins for Herdr's modules (mods/stand-ins.js): each line's icon, text, colour and size, as the card draws them.
import { test, expect } from "bun:test";
import "../stand-ins.js";
const { svg } = await import("gpui-kit");
const { card } = await import("./card.js");

const t = new Proxy({}, { get: (_t, name) => `t.${String(name)}` }); // each colour is its own name
const isEl = (x) => typeof x === "function" && Array.isArray(x.calls);
const asNode = (x) => (isEl(x) ? node(x) : x);
// An element as plain data: its kind, the last value of each call it took (`set`), and its children in order.
function node(el) {
  const [[kind, ...made], ...rest] = el.calls;
  const out = { kind, made, set: {}, kids: [] };
  for (const [m, ...a] of rest) {
    if (m === "child") out.kids.push(asNode(a[0]));
    else if (m === "children") out.kids.push(...a[0].map(asNode));
    else out.set[m] = a;
  }
  return out;
}
const draw = (parts, logo) => node(card(parts, t, logo));
const icons = (n) => n.kids.filter((k) => k.kind === "svg");
const words = (n) => n.kids.find((k) => k.kind === "div" && typeof k.kids[0] === "string");

const BASE = { branch: "feat/gift-cards", push: 0, pull: 0, files: null, main: null, latest: null };
const FULL = {
  ...BASE, push: 1,
  files: { text: "Nothing to commit", kind: "quiet" },
  main: { text: "Would conflict with main: 2 files", kind: "problem" },
  latest: { text: "Draft the gift card balance, 5h ago", kind: "commit" },
};
const line = (parts, i, logo) => draw(parts, logo).kids[i];
// What a line shows: [icon file, icon colour, text, text colour]
const shows = (l) => [icons(l)[0].made[0].replace("mods/spaces-plus/", ""), icons(l)[0].set.text_color[0], words(l).kids[0], words(l).set.text_color[0]];

test("the card is 300 px wide on t.raised with a 1 px t.border, 10 px corners, a shadow, 12 px text and 12/8 padding", () => {
  const { set } = draw(FULL);
  expect(set.w).toEqual([300]);
  expect(set.bg).toEqual(["t.raised"]);
  expect(set.border_1).toEqual([]);
  expect(set.border_color).toEqual(["t.border"]);
  expect(set.rounded).toEqual([10]);
  expect(set.shadow_lg).toEqual([]);
  expect(set.text_size).toEqual([12]);
  expect(set.px).toEqual([12]);
  expect(set.py).toEqual([8]);
});

test("the approved demo draws branch, files, main and latest, in that order", () => {
  const rows = draw(FULL).kids;
  expect(rows).toHaveLength(4);
  expect(shows(rows[0])).toEqual(["git-branch.svg", "t.dim", "feat/gift-cards", "t.foreground"]);
  expect(shows(rows[1])).toEqual(["pencil.svg", "t.muted", "Nothing to commit", "t.muted"]);
  expect(shows(rows[2])).toEqual(["triangle-alert.svg", "t.blocked", "Would conflict with main: 2 files", "t.blocked"]);
  expect(shows(rows[3])).toEqual(["git-commit-horizontal.svg", "t.dim", "Draft the gift card balance, 5h ago", "t.dim"]);
});

test("every line is 22 px high with a 14 px icon, an 8 px gap and text that is cut with an ellipsis", () => {
  for (const row of draw(FULL).kids) {
    expect(row.set.h).toEqual([22]);
    expect(row.set.gap).toEqual([8]);
    expect(row.set.flex_none).toEqual([]);
    const [icon] = icons(row);
    expect(icon.set.size).toEqual([14]);
    expect(icon.set.flex_none).toEqual([]);
    const text = words(row);
    expect(text.set.truncate).toEqual([]);
    expect(text.set.min_w).toEqual([0]);
    expect(text.set.flex_1).toEqual([]);
  }
});

test("only the branch when nothing else is known: no empty lines take up space", () => {
  const rows = draw(BASE).kids;
  expect(rows).toHaveLength(1);
  expect(words(rows[0]).kids[0]).toBe("feat/gift-cards");
});

test("a null line is left out and the others keep their order", () => {
  const rows = draw({ ...FULL, files: null, latest: null }).kids;
  expect(rows.map((r) => words(r).kids[0])).toEqual(["feat/gift-cards", "Would conflict with main: 2 files"]);
  const rows2 = draw({ ...FULL, main: null }).kids;
  expect(rows2.map((r) => words(r).kids[0])).toEqual(["feat/gift-cards", "Nothing to commit", "Draft the gift card balance, 5h ago"]);
});

test("red is only for a problem: a todo is t.foreground and quiet is t.muted, each with its own icon", () => {
  const parts = (files, main) => ({ ...BASE, files, main });
  expect(shows(line(parts({ text: "2 conflicts to fix", kind: "problem" }), 1))).toEqual(["triangle-alert.svg", "t.blocked", "2 conflicts to fix", "t.blocked"]);
  expect(shows(line(parts({ text: "Not committed: 3 changed", kind: "todo" }), 1))).toEqual(["pencil.svg", "t.foreground", "Not committed: 3 changed", "t.foreground"]);
  expect(shows(line(parts({ text: "Nothing to commit", kind: "quiet" }), 1))).toEqual(["pencil.svg", "t.muted", "Nothing to commit", "t.muted"]);
  expect(shows(line(parts(null, { text: "Would conflict with main", kind: "problem" }), 1))).toEqual(["triangle-alert.svg", "t.blocked", "Would conflict with main", "t.blocked"]);
  expect(shows(line(parts(null, { text: "3 behind main", kind: "quiet" }), 1))).toEqual(["git-merge.svg", "t.muted", "3 behind main", "t.muted"]);
  const calm = draw({ ...FULL, main: { text: "3 behind main", kind: "quiet" } });
  expect(JSON.stringify(calm)).not.toContain("t.blocked");
});

test("no colour is used but the tokens named: raised, border, blocked, foreground, muted, dim and ansi2", () => {
  const used = new Set(JSON.stringify(draw(FULL, svg("logo.svg"))).match(/(?<![\w.-])t\.[a-z0-9_]+/g));
  expect([...used].every((c) => ["t.raised", "t.border", "t.blocked", "t.foreground", "t.muted", "t.dim", "t.ansi2"].includes(c))).toBe(true);
  const task = { ...FULL, latest: { text: "Fix tax", kind: "task" }, pull: 2, push: 0 };
  const used2 = new Set(JSON.stringify(draw(task)).match(/(?<![\w.-])t\.[a-z0-9_]+/g));
  expect([...used2].every((c) => ["t.raised", "t.border", "t.blocked", "t.foreground", "t.muted", "t.dim", "t.ansi2"].includes(c))).toBe(true);
});

test("a task with the agent's logo draws that logo, and without one draws bot, with the text in t.dim", () => {
  const logo = svg("logo.svg").size(14);
  const parts = { ...BASE, latest: { text: "Fixing the tax rounding", kind: "task" } };
  const withLogo = line(parts, 1, logo);
  expect(withLogo.kids[0]).toEqual(node(logo));
  expect(withLogo.kids.map((k) => k.kind)).toEqual(["svg", "div"]);
  expect(words(withLogo).set.text_color).toEqual(["t.dim"]);
  expect(words(withLogo).kids[0]).toBe("Fixing the tax rounding");
  expect(shows(line(parts, 1))).toEqual(["bot.svg", "t.dim", "Fixing the tax rounding", "t.dim"]);
  expect(JSON.stringify(withLogo)).not.toContain("bot.svg");
});

test("a commit never takes the logo", () => {
  expect(shows(line(FULL, 3, svg("logo.svg")))).toEqual(["git-commit-horizontal.svg", "t.dim", "Draft the gift card balance, 5h ago", "t.dim"]);
});

test("1 to push is an arrow-up at 12 px in t.ansi2 and text in t.foreground, at the right of the branch", () => {
  const [name, push] = line({ ...BASE, push: 1 }, 0).kids.slice(1);
  expect(name.kids[0]).toBe("feat/gift-cards");
  expect(push.set.flex_none).toEqual([]);
  const [arrow, label] = push.kids;
  expect(arrow.made).toEqual(["mods/spaces-plus/arrow-up.svg"]);
  expect(arrow.set.size).toEqual([12]);
  expect(arrow.set.text_color).toEqual(["t.ansi2"]);
  expect(arrow.set.flex_none).toEqual([]);
  expect(label.kids).toEqual(["1 to push"]);
  expect(label.set.text_color).toEqual(["t.foreground"]);
  expect(label.set.flex_none).toEqual([]);
  expect(label.set.truncate).toBeUndefined();
});

test("2 to pull is only text in t.muted: no arrow", () => {
  const row = line({ ...BASE, pull: 2 }, 0);
  expect(row.kids).toHaveLength(3);
  const pull = row.kids[2];
  expect(pull.kind).toBe("div");
  expect(pull.kids).toEqual(["2 to pull"]);
  expect(pull.set.text_color).toEqual(["t.muted"]);
  expect(pull.set.flex_none).toEqual([]);
  expect(JSON.stringify(row)).not.toContain("arrow-up");
});

test("the default branch with commits to pull: the branch and 2 to pull", () => {
  const row = line({ ...BASE, branch: "main", pull: 3 }, 0);
  expect(row.kids.map((k) => k.kids[0])).toEqual([undefined, "main", "3 to pull"]);
});

test("with nothing to push or pull, neither is drawn, and a 0 is never drawn", () => {
  const row = line(BASE, 0);
  expect(row.kids).toHaveLength(2);
  expect(JSON.stringify(row)).not.toMatch(/to push|to pull|arrow-up|"0"/);
});

test("when both could show, only to push does", () => {
  const row = line({ ...BASE, push: 2, pull: 5 }, 0);
  expect(JSON.stringify(row)).toContain("2 to push");
  expect(JSON.stringify(row)).not.toContain("to pull");
});

test("a very long branch name with 12 to push: the name gives way, to push is whole", () => {
  const long = "feature/".concat("x".repeat(200));
  const row = line({ ...BASE, branch: long, push: 12 }, 0);
  const [, name, push] = row.kids;
  expect(name.kids[0]).toBe(long); // cut by the layout with an ellipsis, not by the card
  expect(name.set.truncate).toEqual([]);
  expect(name.set.min_w).toEqual([0]);
  expect(name.set.flex_1).toEqual([]);
  expect(push.set.flex_none).toEqual([]);
  expect(push.kids[1].kids).toEqual(["12 to push"]);
  expect(push.kids[1].set.whitespace_nowrap).toEqual([]);
  expect(push.set.truncate).toBeUndefined();
  expect(push.kids[1].set.min_w).toBeUndefined();
});

test("nothing can be clicked and the card has no id, tooltip, key handling, shortcut or right-click line", () => {
  const all = JSON.stringify(draw({ ...FULL, push: 1 }, svg("logo.svg")));
  for (const call of ["id", "on_click", "tooltip", "on_key_down", "on_mouse_down", "cursor_pointer", "hover", "key_context"]) expect(all).not.toContain(`"${call}"`);
  expect(all).not.toMatch(/Right-click/i);
  const walk = (n) => [n, ...(n.kids ?? []).flatMap((k) => (typeof k === "object" ? walk(k) : []))];
  for (const n of walk(draw({ ...FULL, push: 1 }, svg("logo.svg")))) expect(Object.keys(n.set).filter((k) => /^(id|on_|tooltip|hover|cursor|key)/.test(k))).toEqual([]);
});

test("the card does not change its parts, and the same parts draw the same card", () => {
  const parts = Object.freeze({ ...FULL, files: Object.freeze({ ...FULL.files }), main: Object.freeze({ ...FULL.main }), latest: Object.freeze({ ...FULL.latest }) });
  const before = JSON.stringify(parts);
  const first = draw(parts), second = draw(parts);
  expect(JSON.stringify(parts)).toBe(before);
  expect(second).toEqual(first);
});

test("a space's card (spaceParts) draws its folder where the branch goes, then its agents, the task and its note", () => {
  const rows = draw({ folder: "~/notes", agents: "1 needs you", latest: { text: "Add a search", kind: "task" }, note: { text: "Not a Git repo", kind: "quiet" } }).kids;
  expect(rows.map(shows)).toEqual([["folder.svg", "t.dim", "~/notes", "t.foreground"], ["bot.svg", "t.dim", "1 needs you", "t.foreground"],
    ["bot.svg", "t.dim", "Add a search", "t.dim"], ["folder-git-2.svg", "t.muted", "Not a Git repo", "t.muted"]]);
  expect(draw({ folder: "~/notes", agents: null, latest: null, note: null }).kids.map(shows)).toEqual([["folder.svg", "t.dim", "~/notes", "t.foreground"]]);
});
