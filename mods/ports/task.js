// What an agent is on, as the Inbox, the Spaces hover card, the Ports rows and the Agents graph name it.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.

// A terminal title without its harness marks: leading status glyphs and a short prompt or name before one (pi's "π > ",
// "π ⁂"), then private-use glyphs (nerd-font icons) anywhere. A title that isn't text counts as none.
export const cleanTitle = (s) =>
  (typeof s === "string" ? s : "").replace(/^(?:[^\p{L}\p{N}\p{Ps}~/]+|\p{L}{1,2}\s*>\s*|\p{L}{1,2}\s+(?=[\p{S}\p{Co}\u2042]))+/u, "")
    .replace(/[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/gu, "").replace(/\s+/g, " ").trim();

// What the agent is on: a tab someone named (not one Emergence named after its branch or repo: auto, shared
// "tabs.auto", tab id -> that name), else its own title when that says more than its name or a path.
export function taskOf(a, tab, auto) {
  const p = a?.program;
  if (tab?.named && tab.name !== p?.name && tab.name !== auto?.[tab.id]) return tab.name;
  const t = cleanTitle(a?.title);
  return t && t !== p?.name && t.toLowerCase() !== p?.key && !/^[~/]/.test(t) && !t.includes("@") ? t : p?.name ?? tab?.name ?? "";
}
