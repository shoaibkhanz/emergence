// ⌘E's d: the drawings in Excalidraw's index (<appHome>/data/excalidraw/index.json, which its drawings window keeps:
// title, the words inside, the outline sketch in .previews). Matched by ⌘E's one fuzzy rule: titles first, then words.
import { prepOf, fuzzyOf, wordsOf } from "./fuzzy.js";

export const drawingsDir = (appHome) => `${appHome}/data/excalidraw`;
const NAME = /^[^/\\\0]+\.excalidraw$/, SKETCH = /^\.previews\/[^/\\\0]+\.svg$/; // another mod's file: names only, never paths
const when = (e) => [e.modified, e.updated].find(Number.isFinite) ?? 0; // 0: no time (an entry the panel only marked seen)
const TITLE_CAP = 120, WORDS_CAP = 400; // as Excalidraw writes them; another mod's file, so cut here too

// index.json's text -> { drawings: newest first, words: whether the index has the words inside (from Excalidraw's
// drawings window since 0.5) } | { error: "none" } when there's no index to read yet.
export function parseIndex(text, dir) {
  let files;
  try { files = JSON.parse(text ?? "")?.files; } catch { return { error: "none" }; }
  if (!files || typeof files !== "object") return { error: "none" };
  const drawings = Object.entries(files)
    .filter(([name, e]) => NAME.test(name) && e && typeof e === "object" && e.deleted == null && !e.broken)
    .map(([name, e]) => ({ name, file: `${dir}/${name}`, title: (typeof e.title === "string" && e.title ? e.title : name.slice(0, -11)).slice(0, TITLE_CAP),
      words: typeof e.words === "string" ? e.words.slice(0, WORDS_CAP) : "", nodes: Number(e.nodes) || 0, modified: when(e), sum: e.sum ?? null,
      sketch: typeof e.preview === "string" && SKETCH.test(e.preview) ? `data/excalidraw/${e.preview}` : null })) // image() reads from the app home
    .sort((a, b) => b.modified - a.modified);
  return { drawings, words: Object.values(files).some((e) => typeof e?.words === "string") };
}

// Each drawing's title and words split once (render has ~100 ms a keystroke).
const preps = new WeakMap();
const prepped = (d) => preps.get(d) ?? (preps.set(d, { title: prepOf(d.title), words: prepOf(d.words) }), preps.get(d));
export const prepDrawings = (drawings) => drawings.forEach(prepped);

const LEAD = 12, TAIL = 40;
// The words around a match at `at`, from a word's start: "…retry the webhook with backoff…".
function around(text, at) {
  let from = Math.max(0, at - LEAD);
  if (from > 0) { const sp = text.indexOf(" ", from); if (sp >= 0 && sp < at) from = sp + 1; }
  const to = Math.min(text.length, at + TAIL);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

// -> [{ drawing, lit (title indices), found (the words' phrase, or null) }]: title hits by tier, then words hits; newest
// first within each. Nothing typed: every drawing.
export function matchDrawings(drawings, typed) {
  const words = wordsOf(typed);
  if (!words.length) return drawings.map((drawing) => ({ drawing, lit: [], found: null }));
  const tiers = [[], [], [], [], []];
  for (const drawing of drawings) {
    const p = prepped(drawing), title = fuzzyOf(p.title, words);
    if (title) { tiers[title.tier].push({ drawing, lit: title.lit, found: null }); continue; }
    const inside = fuzzyOf(p.words, words);
    if (inside) tiers[4].push({ drawing, lit: [], found: around(drawing.words, Math.min(...inside.lit)) });
  }
  return tiers.flat();
}
