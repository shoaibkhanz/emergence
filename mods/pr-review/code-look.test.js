// The diff's lines in their colours (code-colors.js), through the one line drawing in diff-view.js: over the added and
// removed lines' background, with find's matches, the wrap and hostile text, and every character as it was.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { all, byId, val, words } from "../sidebar-setup.js";
import { ok, patch, begin, end, open, click, pick, c, view, drawingCx } from "./changes-setup.js";

beforeEach(begin);
afterEach(end);

async function show(path, lines) {
  await open({ git: { diff: ({ args }) => ok(patch(args.at(-1), ...lines)) } });
  await pick(path);
}
const names = new Proxy({}, { get: (_t, name) => name }); // a colour is its name
const row = (n) => byId(view.drawChanges(names, drawingCx()), `r-0-${n}`);
const inks = (el) => all(el).filter((e) => /^(ansi|dim)/.test(val(e, "text_color") ?? "") && !val(e, "w")).map((e) => [val(e, "text_color"), words(e).join("")]);

test("an added line keeps its background and has its keywords, strings and comments in colour", async () => {
  await show("a.js", ["return \"x\"; // why"]);
  expect(inks(row(1))).toEqual([["ansi5", "return"], ["ansi6", "\"x\""], ["dim", "// why"]]);
  expect([val(row(1), "bg"), words(row(1)).slice(3).join("")]).toEqual(["done1a", "return \"x\"; // why"]);
});

test("a match is drawn whole over the colours, and what's beside it keeps its own", async () => {
  await show("a.js", ["const value = \"some text\";"]);
  await click("find-open");
  c().findQ.type("\"some");
  expect(inks(row(1))).toEqual([["ansi5", "const"], ["ansi6", " text\""]]);
  expect(all(row(1)).filter((e) => val(e, "rounded") === 2).map((e) => [val(e, "bg"), words(e).join("")])).toEqual([["accent", "\"some"]]);
});

test("wrapped, cut or hostile, a line has every character it had", async () => {
  const lines = [`f("${"a".repeat(300)}")`, "\"\u202e\u0000\\", `x("${"\u{1f600}".repeat(200)}"); 1`, "const ".repeat(100)];
  await show("a.js", lines);
  for (const [i, line] of lines.entries()) expect(words(row(i + 1)).slice(3).join("")).toBe(line);
});
