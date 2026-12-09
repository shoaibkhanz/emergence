// herdr-mods: how agents (and the library-less picker) tell the Excalidraw panel what to show. The panel keeps
// <appHome>/data/excalidraw/open.json naming the drawing it has open; writing another path there opens that one.
// So an agent draws on what the user sees by editing that file (the panel reloads it), or starts a new drawing and
// points open.json at it. The panel copy reads it; the library and ⌘E's d: (Jump) write it. Copied by scripts/sync-shared.sh.

export const DIR = (appHome) => `${appHome}/data/excalidraw`;
export const OPEN = (appHome) => `${DIR(appHome)}/open.json`;
const same = (a, b) => a === b || a === `/private${b}` || `/private${a}` === b;

// open.json's text -> the drawing it asks for, when that's a usable path other than the one open; else null.
export function requestedFile(text, current, home) {
  let file;
  try { file = JSON.parse(text)?.file; } catch { return null; }
  if (typeof file !== "string" || !file.trim()) return null;
  const path = file === "~" || file.startsWith("~/") ? home + file.slice(1) : file;
  if (!path.startsWith("/") || (current && same(path, current))) return null;
  return path;
}
export const openRecord = (file) => JSON.stringify({ file }, null, 1) + "\n";

// The drawings window's real preview of one version of a drawing, in .previews beside it: <base>-<sum>-<bg>.png, the
// sum's ":" as "-" (Excalidraw writes it, ⌘E's d: shows it). One rule for both, so "untitled" never takes or deletes
// "untitled-2"'s picture: after "<base>-" come exactly the sum's two numbers and a hex background.
export const previewName = (base, sum, background) => `${base}-${sum.replace(":", "-")}-${background.replace("#", "")}.png`;
const isPreviewOf = (name, base) => name.startsWith(`${base}-`) && /^\d+-\d+-[0-9a-f]+\.png$/i.test(name.slice(base.length + 1));
export const stalePreviews = (names, base, keep) => names.filter((n) => n !== keep && isPreviewOf(n, base));
export const previewOf = (names, base, sum) =>
  (sum && names.find((n) => isPreviewOf(n, base) && n.startsWith(`${base}-${sum.replace(":", "-")}-`))) || null;
