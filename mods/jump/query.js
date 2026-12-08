// ⌘E's typed prefixes: one letter and a colon at the very start search one place ("s:card"); ":" alone lists them.
// Anything else is searched as typed ("fix: typo"). A source added later (c: commits, d: drawings) is one more entry.

export const SOURCES = [{ key: "s", label: "sessions", hint: "Spaces, sessions and worktrees: what ⌘E shows today" }];

// -> { source: a SOURCES key or null, list: ":" alone, text: what's searched }
export function parseQuery(text) {
  if (/^\s*:\s*$/.test(text)) return { source: null, list: true, text: "" };
  const m = text.match(/^\s*([a-z]):/);
  return m && SOURCES.some((s) => s.key === m[1]) ? { source: m[1], list: false, text: text.slice(m[0].length) } : { source: null, list: false, text };
}

export const prefixRows = () => SOURCES.map((s) => ({ kind: "prefix", ...s, depth: 0 }));
