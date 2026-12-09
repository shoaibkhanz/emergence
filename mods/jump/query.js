// ⌘E's typed prefixes: one letter and a colon at the very start search one place ("s:card"). Anything else, ":" alone
// too, is searched as typed ("fix: typo"): no prefix searches everything. A source added later (c: commits, d:
// drawings) is one more entry.

export const SOURCES = [{ key: "s", label: "sessions" }, { key: "c", label: "commits" }, { key: "d", label: "drawings" }];

// -> { source: a SOURCES key or null, text: what's searched }
export function parseQuery(text) {
  const m = text.match(/^\s*([a-z]):/);
  return m && SOURCES.some((s) => s.key === m[1]) ? { source: m[1], text: text.slice(m[0].length) } : { source: null, text };
}
