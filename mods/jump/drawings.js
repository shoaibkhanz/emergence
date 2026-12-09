// ⌘E's d: the drawings in Excalidraw's index (<appHome>/data/excalidraw/index.json, which its drawings window keeps:
// title, the words inside, the outline sketch in .previews), plus any the window hasn't read yet, read here the way it
// reads them (drawing-files.js) and never written back. Matched by ⌘E's one fuzzy rule: titles first, then words.
import { previewOf } from "./handoff.js";
import { TITLE_CAP, WORDS_CAP, WORDS_V, titleOf, wordsIn, shapesIn } from "./drawing-files.js";
import { prepOf, fuzzyOf, wordsOf } from "./fuzzy.js";

const NAME = /^[^/\\\0]+\.excalidraw$/, SKETCH = /^\.previews\/[^/\\\0]+\.svg$/; // another mod's file: names only, never paths
const when = (e) => [e.modified, e.updated].find(Number.isFinite) ?? 0; // 0: no time (an entry the panel only marked seen)

// index.json's text -> { drawings: newest first, known: each drawing's sum when its entry has the words inside (from
// the drawings window since 0.5), so toRead skips it } | { error: "none" } when there's no index to read yet. Titles and
// words are cut to Excalidraw's caps here too: another mod's file.
export function parseIndex(text, dir) {
  let files;
  try { files = JSON.parse(text ?? "")?.files; } catch { return { error: "none" }; }
  if (!files || typeof files !== "object") return { error: "none" };
  const drawings = Object.entries(files)
    .filter(([name, e]) => NAME.test(name) && e && typeof e === "object" && e.deleted == null && !e.broken)
    .map(([name, e]) => ({ name, file: `${dir}/${name}`, title: (typeof e.title === "string" && e.title ? e.title : name.slice(0, -11)).slice(0, TITLE_CAP), named: e.named === true,
      words: typeof e.words === "string" ? e.words.slice(0, WORDS_CAP) : "", nodes: Number(e.nodes) || 0, modified: when(e), sum: typeof e.sum === "string" && /^\d+:\d+$/.test(e.sum) ? e.sum : null,
      sketch: typeof e.preview === "string" && SKETCH.test(e.preview) ? `data/excalidraw/${e.preview}` : null })) // image() reads from the app home
    .sort((a, b) => b.modified - a.modified);
  const known = Object.fromEntries(Object.entries(files).filter(([, e]) => e && e.deleted == null && typeof e.words === "string" && e.wordsV === WORDS_V).map(([name, e]) => [name, e.sum]));
  return { drawings, known };
}

// The folder's drawings (drawing-files.js listed) the index doesn't have as they are now: new, changed since the window
// read them, or with no words there yet.
export const toRead = (parsed, listing) => listing.filter((f) => parsed.known?.[f.name] !== f.sum);

// One drawing from its file's text, as the drawings window reads it; by its name, with no words, when the text isn't
// Excalidraw's (or couldn't be read). No sketch: that's the window's to make.
export function drawingOf({ name, sum, modified }, text, dir) {
  let doc = null;
  try { doc = JSON.parse(text ?? ""); } catch { /* by its name */ }
  const elements = Array.isArray(doc?.elements) ? doc.elements : [], base = name.slice(0, -".excalidraw".length);
  return { name, file: `${dir}/${name}`, title: titleOf(doc?.appState, base), words: wordsIn(elements), nodes: shapesIn(elements), modified, sum, sketch: null };
}

// The drawings to search: the folder's (null when it couldn't be listed: the index's as they are), each from the index
// unless it was read just now (fresh), keeping a title the person gave it in the window (as the window does); newest first.
export function withFolder(parsed, listing, fresh) {
  if (!listing) return { drawings: parsed.drawings ?? [] };
  const there = new Set(listing.map((f) => f.name)), read = new Set(fresh.map((d) => d.name));
  const named = new Map((parsed.drawings ?? []).filter((d) => d.named).map((d) => [d.name, d.title]));
  const kept = (parsed.drawings ?? []).filter((d) => there.has(d.name) && !read.has(d.name));
  const reread = fresh.map((d) => (named.has(d.name) ? { ...d, title: named.get(d.name) } : d));
  return { drawings: [...kept, ...reread].sort((a, b) => b.modified - a.modified) };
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

// The drawings window's real preview of this version (Excalidraw's exporter.preview: .previews/<base>-<sum>-<bg>.png,
// made the first time the window shows it), from one listing of .previews -> its app-home path, or null (the sketch).
export function pngOf(names, { name, sum }) {
  const hit = previewOf(names, name.slice(0, -".excalidraw".length), sum);
  return hit ? `data/excalidraw/.previews/${hit}` : null;
}

// A PNG's size from its first 24 bytes, as `od -An -tu1` prints them (the IHDR chunk) -> { width, height } | null.
// A picture's size inside a box: its shape kept, never enlarged, nothing when there's no room.
export const pictureFit = (pic, box) => {
  const k = Math.max(0, Math.min(box.width / pic.width, box.height / pic.height, 1));
  return { width: Math.round(pic.width * k), height: Math.round(pic.height * k) };
};

export function pngSize(od) {
  const b = od.trim().split(/\s+/).map(Number);
  if (b.length < 24 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) return null;
  const at = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const width = at(16), height = at(20);
  return width > 0 && height > 0 ? { width, height } : null;
}
