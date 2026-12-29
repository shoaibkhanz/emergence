// The colours of a line of code: its comments, strings, numbers, keywords and names, for the lines that are drawn. Herdr's
// kit colours only a whole file in an editor, and a diff draws its own lines (Git's, and an edit in a sub-agent's Steps).
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
//
// shortcut: each line is read alone, so the middle of a comment or string that runs over lines is plain (but for a " * "
// line); keep the state between lines if that shows.
const MOST = 1000, PARTS = 40; // a line's characters looked at, and the parts it's given: more take too long to draw
/** Each kind's colour, the same as a whole file's (code-view.js). */
export const inks = (t) => ({ comment: t.dim, keyword: t.ansi5, value: t.ansi6, name: t.ansi4 });
const words = (text) => new Set(text.split(" "));
const VALUES = words("true false null undefined nil None True False NaN");
const CURLY = words("abstract as async await break case catch class const continue default defer delete do else enum export extends extern final finally fn for from func fun function get go goto if impl implements import in instanceof interface is let loop match mod module mut namespace new of operator override package private protected pub public readonly ref return select self set static struct super switch template this throw throws trait try type typedef typeof union unsafe use using val var virtual void volatile when where while with yield");
const HASH = words("and as assert async await begin break case class continue def del do done elif else end ensure esac except export fi finally for from function global if import in is lambda local match module nonlocal not or pass raise require rescue return self then try unless until while with yield");
const SQL = words("add alter and as asc begin between by case create default delete desc distinct drop else end exists from full group having in index inner insert into is join key left like limit not null offset on or order outer primary references returning right select set table then union unique update values view when where with");
const NONE = new Set();

const curly = { line: "//", block: ["/*", "*/"], quotes: "\"'`", keywords: CURLY };
const hash = { line: "#", quotes: "\"'", keywords: HASH };
const data = { line: "#", quotes: "\"", keywords: NONE };
const markup = { block: ["<!--", "-->"], quotes: "\"", keywords: NONE };
const KINDS = new Map([
  ["js jsx mjs cjs ts tsx mts cts java kt kts c h cc cpp hpp cs go swift scala dart php proto zig json jsonc json5 gradle", curly],
  ["rs", { ...curly, quotes: "\"" }], // 'a is a lifetime
  ["css scss less", { block: curly.block, quotes: "\"'", keywords: NONE }],
  ["py pyi rb sh bash zsh fish pl r ex exs jl nix tf", hash],
  ["yml yaml toml ini conf env", data],
  ["sql", { line: "--", block: curly.block, quotes: "'\"", keywords: SQL, anyCase: true }],
  ["lua", { ...hash, line: "--" }],
  ["html htm xml svg vue svelte", markup],
].flatMap(([names, how]) => names.split(" ").map((name) => [name, how])));

const WORD = /[A-Za-z_$][\w$]*/y, NUMBER = /\d[\w.]*/y;
const match = (re, text, at) => { re.lastIndex = at; return re.exec(text)?.[0].length ?? 0; };
// Where a string that starts at `at` ends (past its quote; \\ skips a character), or 0.
const closed = (text, at) => {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === text[at]) return i + 1;
  }
  return 0;
};
const space = (c) => c === undefined || c === " " || c === "\t";

/** A drawn line's parts that have a colour, in order: [{ start, end, kind }], kind "comment", "keyword", "value" (a
 *  string, number, true…) or "name" (what's called, or a type). path: the file's, for its language; none for others. */
export function codeParts(line, path) {
  const how = KINDS.get(path.slice(path.lastIndexOf(".") + 1).toLowerCase()), out = [];
  if (!how) return out;
  const half = line.charCodeAt(MOST - 1), text = line.slice(0, half >= 0xd800 && half < 0xdc00 ? MOST - 1 : MOST), n = text.length; // never half an emoji
  if (how === curly && /^\s*\*(\s|\/|$)/.test(text)) return [{ start: 0, end: n, kind: "comment" }];
  const open = new Set(); // quotes with no end on this line: looked for once
  let after = false; // the last thing was a plain word: a number there is prose ("line 14"), not code
  for (let i = 0; i < n && out.length < PARTS;) {
    const c = text[i];
    let end = 0, kind = "comment";
    if (how.line && text.startsWith(how.line, i) && (how.line !== "#" || space(text[i - 1]))) end = n;
    else if (how.block && text.startsWith(how.block[0], i)) { const at = text.indexOf(how.block[1], i + how.block[0].length); end = at < 0 ? n : at + how.block[1].length; }
    else if (how.quotes.includes(c) && !open.has(c)) { end = closed(text, i); kind = "value"; if (!end) open.add(c); }
    else if (c >= "0" && c <= "9") { end = i + match(NUMBER, text, i); kind = "value"; }
    else {
      const long = match(WORD, text, i), word = text.slice(i, i + long);
      if (long || !space(c)) after = long > 0;
      if (how.keywords.has(how.anyCase ? word.toLowerCase() : word) && !/[./]/.test(text[i - 1])) kind = "keyword"; // not a.new or lib/new
      else if (VALUES.has(word)) kind = "value";
      else if (long && how !== markup && (text[i + long] === "(" || (how.keywords !== NONE && /^[A-Z][a-z]/.test(word)))) kind = "name";
      else { i += Math.max(1, long); continue; }
      end = i + long;
    }
    if (!end) { i++; after = false; continue; }
    if (after && c >= "0" && c <= "9") { i = end; continue; }
    after = false;
    out.push({ start: i, end, kind });
    i = end;
  }
  return out;
}
