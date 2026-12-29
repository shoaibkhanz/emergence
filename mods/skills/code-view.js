// Herdr's readonly code view for a file's text: highlighted, line numbers, Geist Mono (the font rule: mono for code
// only), in the theme's colours. One look for the Skills mod's file view and agent-graph's sub-agent Files.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
import { EditorState } from "gpui-base";
import { theme } from "herdr";

// Extensions Herdr's highlighter knows by another name; the rest are their own.
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml", jsonc: "json", svelte: "html", vue: "html", htm: "html" };

// An EditorState: the caller draws it with Editor.new(state) and frees it with state.release().
export function codeView(text, path) {
  const t = theme(), ext = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? "txt";
  return EditorState.new({ language: LANG[ext] ?? ext, value: text, readonly: true, font_family: "Geist Mono", font_size: 12,
    syntax: { keyword: t.ansi5, string: t.ansi6, comment: t.dim, function: t.ansi4, type: t.ansi4, number: t.ansi6, constant: t.ansi6, boolean: t.ansi6 } }); // a diff's colours (code-colors.js inks): red and green there mean removed and added
}
