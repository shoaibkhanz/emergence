// ⌘E's one fuzzy rule, for commits (commits.js, older.js) and session names (lib.js): each typed word fits inside one
// word of the text: the whole word, its start, inside it, or its letters in order from the word's first letter.
export const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
const WORD = /[\p{L}\p{N}]+/gu;
// One typed word against one word of the text, both lower case -> [rank, lit offsets in it], or null. Rank 0: the
// whole word; 1: its start; 2: inside it; 3: its letters in order, from the word's first letter.
function inWord(word, w) {
  if (word === w) return [0, range(0, w.length)];
  if (word.startsWith(w)) return [1, range(0, w.length)];
  const at = word.indexOf(w);
  if (at >= 0) return [2, range(at, w.length)];
  if (word[0] !== w[0]) return null;
  const lit = [0];
  for (let k = 1, from = 1; k < w.length; k++) {
    const j = word.indexOf(w[k], from);
    if (j < 0) return null;
    lit.push(j);
    from = j + 1;
  }
  return [3, lit];
}

// ⌘E's one fuzzy rule: text, what's typed -> { tier, lit } when every typed word fits one word of the text (its best
// fit), ranked by the worst of them; else null. Letters never match across words: "chk" finds "check" and
// "checkpoint", not "Cache the key". lit: text indices to light.
export const fuzzyHit = (text, typed) => fuzzyOf(prepOf(text), wordsOf(typed));

// A text split once: lower case, and its words with where each starts.
export const prepOf = (text) => {
  const lower = text.toLowerCase();
  return { lower, parts: [...lower.matchAll(WORD)].map((m) => [m[0], m.index]) };
};
// Every typed word's letters in order somewhere in the text: needed for any fit, and cheap (render has ~100 ms).
const mayFit = (lower, words) => words.every((w) => {
  for (let k = 0, from = 0; k < w.length; k++, from++) if ((from = lower.indexOf(w[k], from)) < 0) return false;
  return true;
});

export function fuzzyOf({ lower, parts }, words) {
  if (!words.length || !mayFit(lower, words)) return null;
  let tier = 0;
  const lit = [];
  for (const w of words) {
    let best = null;
    for (const [word, at] of parts) {
      const hit = inWord(word, w);
      if (hit && (!best || hit[0] < best[0])) best = [hit[0], hit[1].map((k) => k + at)];
      if (best?.[0] === 0) break;
    }
    if (!best) return null;
    tier = Math.max(tier, best[0]);
    lit.push(...best[1]);
  }
  return { tier, lit };
}
