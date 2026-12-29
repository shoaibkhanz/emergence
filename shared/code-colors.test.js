// The colours of a line of code (code-colors.js): what each part is, and that a hostile or very long line costs little
// and keeps every character.
import { test, expect } from "bun:test";
import { codeParts } from "./code-colors.js";

const said = (path, text) => codeParts(text, path).map(({ start, end, kind }) => [kind, text.slice(start, end)]);

test.each([
  ["a.js", "const a = f(\"x\", 1.5); // why", [["keyword", "const"], ["name", "f"], ["value", "\"x\""], ["value", "1.5"], ["comment", "// why"]]],
  ["a.ts", "return x ? null : new Map<string>();", [["keyword", "return"], ["value", "null"], ["keyword", "new"], ["name", "Map"]]],
  ["a.tsx", "let s = `a ${b}` /* c */ + 2", [["keyword", "let"], ["value", "`a ${b}`"], ["comment", "/* c */"], ["value", "2"]]],
  ["a.js", " * a doc line, isn't it", [["comment", " * a doc line, isn't it"]]],
  ["a.py", "def go(x): return 'it' # done", [["keyword", "def"], ["name", "go"], ["keyword", "return"], ["value", "'it'"], ["comment", "# done"]]],
  ["a.sh", "echo $# \"$1\" # n", [["value", "\"$1\""], ["comment", "# n"]]],
  ["a.rs", "fn f(x: &'a str) -> &'a u8 { 0x1f }", [["keyword", "fn"], ["name", "f"], ["value", "0x1f"]]],
  ["a.sql", "SELECT 1 -- all", [["keyword", "SELECT"], ["value", "1"], ["comment", "-- all"]]],
  ["a.css", "a { background: url(http://x.y/z); } /* c */", [["name", "url"], ["comment", "/* c */"]]],
  ["a.json", "{ \"for\": true }", [["value", "\"for\""], ["value", "true"]]],
  ["a.yml", "for: it's, 3 # n", [["value", "3"], ["comment", "# n"]]],
  ["a.html", "<p class=\"a\">isn't</p> <!-- n -->", [["value", "\"a\""], ["comment", "<!-- n -->"]]],
  ["a.js", "line 14 of 20, not = 3", [["keyword", "of"], ["value", "20"], ["value", "3"]]], // after a plain word a number is prose, as in the middle of a comment
  ["a.js", "x.for, lib/new/it", []],
  ["README.md", "for 1 \"x\"", []], ["Makefile", "for 1", []], ["a.constructor", "for 1", []], ["a.js", "", []],
])("%s: %s", (path, text, want) => { expect(said(path, text)).toEqual(want); });

test("the parts are in order, apart and inside the text, whatever it holds, and an emoji is never cut in two", () => {
  const nasty = ["\"\\", "'\\'\\'\\'", "`${`${`", "/*/", "//", "\u202e\"x\u0000\u001b[31m\"", "\"" + "\\\"".repeat(400), `"${"\u{1f600}".repeat(900)}"`, `x${"\u{1f600}".repeat(900)}`, `"x${"\u{1f600}".repeat(900)}"`,
    "__proto__ constructor toString()", "1".repeat(3000), "a.".repeat(900)];
  for (const path of ["a.js", "a.py", "a.rs", "a.html", "a.sql"]) for (const text of nasty) {
    let at = 0;
    for (const { start, end, kind } of codeParts(text, path)) {
      expect([kind, start >= at, end > start, end <= text.length, /[\ud800-\udbff]/.test(text[end - 1]), /[\udc00-\udfff]/.test(text[start])]).toEqual([expect.any(String), true, true, true, false, false]);
      at = end;
    }
  }
});

test("a long line has colours at its start only: at most 40 parts in its first 1,000 characters, in a moment", () => {
  for (const text of ["f(1);".repeat(400000), "\"\\\"".repeat(400000), "'".repeat(1000001), "/*".repeat(400000), "a".repeat(2000000)]) {
    const began = performance.now(), parts = codeParts(text, "a.js");
    expect([parts.length <= 40, parts.every(({ end }) => end <= 1000), performance.now() - began < 50]).toEqual([true, true, true]);
  }
});
