// Viewed ticks, kept on this computer in shared `pr-review.viewed`:
//   { [viewedKey]: { at: number (ms, last change), files: { [path]: fileMark } } }
// All pure: saved data may be missing or damaged, so it's checked, never trusted, and never mutated.
// Reads go through Object.hasOwn and writes through computed keys, so "__proto__" is just a name.
const KEEP = 50;
const FNV_OFFSET = 0xcbf29ce484222325n, FNV_PRIME = 0x100000001b3n, MASK = 0xffffffffffffffffn;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => isObj(o) && Object.hasOwn(o, k);
const entryOk = (e) => isObj(e) && Number.isFinite(e.at) && isObj(e.files);
const rowsOf = (f) => (Array.isArray(f?.rows) ? f.rows : []);

// A binary file, or one with no text of its own, shows no change, so it can't be ticked.
const canTick = (f) => isObj(f) && typeof f.path === "string" && !f.binary && rowsOf(f).some((r) => !r?.extra);

// 64-bit FNV-1a of the file's paths, status, binary flag and every shown row (opened hidden `extra` rows left out).
// JSON keeps the fields apart: no two different field lists give the same text.
export function fileMark(file) {
  const rows = rowsOf(file).filter((r) => !r?.extra).map((r) => [r?.kind, r?.old, r?.new, r?.text]);
  const text = JSON.stringify([file?.path, file?.oldPath, file?.status, Boolean(file?.binary), rows]);
  let h = FNV_OFFSET;
  // UTF-16 units, not bytes: QuickJS here has no TextEncoder.
  for (let i = 0; i < text.length; i++) h = ((h ^ BigInt(text.charCodeAt(i))) * FNV_PRIME) & MASK;
  return h.toString(16).padStart(16, "0");
}

export const viewedKey = ({ machine, host, nwo, number }) => JSON.stringify([machine, host, nwo, number]);

export function isViewed(all, key, file) {
  if (!own(all, key) || !entryOk(all[key]) || !canTick(file) || !own(all[key].files, file.path)) return false;
  return all[key].files[file.path] === fileMark(file);
}

// A new object. `on` with an untickable file changes nothing. Keeps the 50 most recently changed PRs.
export function setViewed(all, key, file, on, now) {
  const valid = isObj(all) ? Object.entries(all).filter(([, e]) => entryOk(e)) : [];
  const rest = valid.filter(([k]) => k !== key);
  const entry = valid.find(([k]) => k === key)?.[1];
  if (!canTick(file) && on) return Object.fromEntries(valid);
  const files = Object.entries(entry?.files ?? {}).filter(([p]) => p !== file?.path);
  if (on) files.push([file.path, fileMark(file)]);
  if (!on && files.length === Object.keys(entry?.files ?? {}).length) return Object.fromEntries(valid);
  const next = files.length ? [...rest, [key, { at: now, files: Object.fromEntries(files) }]] : rest;
  return Object.fromEntries(next.sort(([, x], [, y]) => y.at - x.at).slice(0, KEEP));
}
