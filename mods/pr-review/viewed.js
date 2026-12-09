// Viewed ticks, kept on this computer in shared `pr-review.viewed`:
//   { [viewedKey]: { at: number (ms, last change), files: { [path]: fileMark } } }
// Saved data may be missing or damaged, so it's checked, never trusted, and never mutated.
// Reads go through Object.hasOwn and writes through computed keys, so "__proto__" is just a name.
// A file's mark is worked out once, by markFiles, and kept on the file object (`mark`): undefined until then, null for
// a file that can't be ticked. isViewed, setViewed and viewedCount only compare marks, so drawing never hashes.
import { webHost } from "./web-url.js";

const KEEP = 50;
const STEP = 20000; // characters hashed in one turn (markFiles)
const FNV_OFFSET = 0xcbf29ce484222325n, FNV_PRIME = 0x100000001b3n, MASK = 0xffffffffffffffffn;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => isObj(o) && Object.hasOwn(o, k);
const entryOk = (e) => isObj(e) && Number.isFinite(e.at) && isObj(e.files);
const rowsOf = (f) => (Array.isArray(f?.rows) ? f.rows : []);
const tickable = (path, mark) => typeof path === "string" && typeof mark === "string";

// A binary file, or one with no text of its own, shows no change, so it can't be ticked.
const canTick = (f) => isObj(f) && typeof f.path === "string" && !f.binary && rowsOf(f).some((r) => !r?.extra);

// What's hashed: the JSON of [path, oldPath, status, binary, [[kind, old, new, text] for each shown row]] (opened hidden
// `extra` rows left out). JSON keeps the fields apart: no two different field lists give the same text. It's made in
// pieces, a row at a time and a long row's text `step` characters at a time, so it's never built whole.
const json = (v) => JSON.stringify(v) ?? "null"; // as inside an array: undefined is null
const isHigh = (c) => c >= 0xd800 && c <= 0xdbff;
// The rows are copied before the first piece: Show the whole file can splice rows in while markFiles waits.
function* markPieces(file, step) {
  const rows = rowsOf(file).slice();
  yield `${JSON.stringify([file?.path, file?.oldPath, file?.status, Boolean(file?.binary)]).slice(0, -1)},[`;
  let first = true;
  for (const r of rows) {
    if (r?.extra) continue;
    yield `${first ? "" : ","}[${json(r?.kind)},${json(r?.old)},${json(r?.new)},`;
    first = false;
    const text = r?.text;
    if (typeof text !== "string") { yield `${json(text)}]`; continue; }
    yield '"';
    for (let i = 0; i < text.length;) {
      let to = Math.min(text.length, i + step);
      if (to < text.length && isHigh(text.charCodeAt(to - 1))) to += to - 1 > i ? -1 : 1; // never between a pair's halves
      yield JSON.stringify(text.slice(i, to)).slice(1, -1);
      i = to;
    }
    yield '"]';
  }
  yield "]]";
}
// 64-bit FNV-1a, carried on from h over text[from, to). UTF-16 units, not bytes: QuickJS here has no TextEncoder.
function hashOn(h, text, from, to) {
  for (let i = from; i < to; i++) h = ((h ^ BigInt(text.charCodeAt(i))) * FNV_PRIME) & MASK;
  return h;
}
const hex = (h) => h.toString(16).padStart(16, "0");

export function fileMark(file) {
  let h = FNV_OFFSET;
  for (const piece of markPieces(file, STEP)) h = hashOn(h, piece, 0, piece.length);
  return hex(h);
}
export const markOf = (file) => (canTick(file) ? fileMark(file) : null);

// The PR's own files: while one commit's show, PR review keeps them in d.full (pr-view.js pickCommit).
const prFiles = (d) => d.full?.files ?? d.files;
const unmarked = (files) => files?.find((x) => x.mark === undefined);

// Puts the mark of each of the PR's files (d its diff state) on it, `step` characters a turn, so one long file or many
// short ones never hold up a turn. One run for a list of files (d.marking): files that replace them start a new run,
// and the old one stops. A run that failed, or whose files were replaced, never holds up the next. It notifies once
// they're all marked.
export function markFiles(d, cx, step = STEP) {
  const files = prFiles(d);
  if (d.marking?.files === files || !unmarked(files)) return;
  const run = (d.marking = { files });
  const current = () => d.marking === run && files === prFiles(d);
  cx.spawn(async (cx) => {
    try {
      let left = 0; // characters this turn has left
      const pause = () => cx.sleep(0).then(() => { left = step; }); // awaited only when the turn has none left
      for (const f of files) {
        if (left <= 0) await pause();
        if (!current()) return;
        if (f.mark !== undefined) continue;
        if (!canTick(f)) { f.mark = null; continue; }
        let h = FNV_OFFSET;
        for (const piece of markPieces(f, step)) {
          for (let i = 0; i < piece.length;) {
            if (left <= 0) await pause();
            if (!current()) return;
            const to = Math.min(piece.length, i + left);
            h = hashOn(h, piece, i, to);
            left -= to - i;
            i = to;
          }
        }
        f.mark = hex(h);
      }
    } catch { /* a mark not worked out shows no tick; the next poll starts again */ }
    if (d.marking !== run) return;
    d.marking = false;
    cx.notify();
  });
}

export const viewedKey = ({ machine, host, nwo, number }) => JSON.stringify([machine, host, nwo, number]);

// The open PR's key in PR review's state s, or null for anything else: the host from the forge's address, else the
// repo's path.
export function prKey(s) {
  if (typeof s?.entry !== "number" || typeof s.info?.nwo !== "string" || !s.id) return null;
  return viewedKey({ machine: s.id.machine ?? null, host: webHost(s.info.url, s.info.nwo) ?? s.id.repo, nwo: s.info.nwo, number: s.entry });
}

export function isViewed(all, key, path, mark) {
  return tickable(path, mark) && own(all, key) && entryOk(all[key]) && own(all[key].files, path) && all[key].files[path] === mark;
}

// A new object. Ticking a file that can't be ticked changes nothing. Keeps the 50 most recently changed PRs: the one
// changed is the newest, even if the clock has been set back.
export function setViewed(all, key, path, mark, on, now) {
  const valid = isObj(all) ? Object.entries(all).filter(([, e]) => entryOk(e)) : [];
  const rest = valid.filter(([k]) => k !== key);
  const entry = valid.find(([k]) => k === key)?.[1];
  if (on && !tickable(path, mark)) return Object.fromEntries(valid);
  const files = Object.entries(entry?.files ?? {}).filter(([p]) => p !== path);
  if (on) files.push([path, mark]);
  if (!on && files.length === Object.keys(entry?.files ?? {}).length) return Object.fromEntries(valid);
  const at = Math.max(now, ...valid.map(([, e]) => e.at + 1));
  const next = files.length ? [...rest, [key, { at, files: Object.fromEntries(files) }]] : rest;
  return Object.fromEntries(next.sort(([, x], [, y]) => y.at - x.at).slice(0, KEEP));
}

// A copy's own recent changes ({ key, path, mark, on, at, wrote }) that saved ticks `all` don't hold yet: shared() can be
// a few draws behind, and can say an older value again. line: the JSON texts this copy saw at a click or saved (wrote),
// oldest first. A change holds while `all` is a text from before its own save, and for at most `ms`; any other text, as
// another copy's save, holds none of them.
export function pending(changes, line, all, now, ms) {
  const live = (changes ?? []).filter((c) => Math.abs(now - c.at) < ms);
  const i = live.length ? (line ?? []).indexOf(JSON.stringify(all ?? null)) : -1;
  return i < 0 ? [] : live.filter((c) => i < line.indexOf(c.wrote));
}
// The line after a click saved the text `wrote` on top of `text`: each joins its end if it's new. One already there keeps
// its place, so a change whose save matches an older text (an untick back to it) holds only for texts before that one:
// a later text can be another copy's save that matches exactly, made in the same millisecond. Only the last `keep` stay.
export const nextLine = (line, text, wrote, keep) => [...new Set([...line, text, wrote])].slice(-keep);
export const withOwn = (all, changes) => changes.reduce((acc, c) => setViewed(acc, c.key, c.path, c.mark, c.on, c.at), all);

// "viewed of of": among the files that can be ticked. null until every mark is worked out, or when none can be ticked.
export function viewedCount(all, key, files) {
  if (!key || !files?.length || files.some((f) => f.mark === undefined)) return null;
  const marked = files.filter((f) => typeof f.mark === "string");
  return marked.length ? { viewed: marked.filter((f) => isViewed(all, key, f.path, f.mark)).length, of: marked.length } : null;
}
