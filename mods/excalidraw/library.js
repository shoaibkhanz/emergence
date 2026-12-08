// The Excalidraw library's pure parts (ported from the retired Diagrams library). Drawings are *.excalidraw files in one
// folder (<appHome>/data/excalidraw); the mod keeps index.json beside them, the durable record of what it has seen:
// title, repos, tags, pinned, who made it, and when it was made and changed. A drawing may declare its repos itself
// (appState.herdr_repos = "~/code/a,~/code/b"); those are merged in on every change, never removed. Nothing expires but
// deleted drawings: they sit in .trash/ for TRASH_DAYS.

export const TRASH_DAYS = 30;
const DAY = 86400000;

// One key per repository, whichever remote spelling or worktree it's seen from: the remote without scheme, user and
// .git ("github.com/acme/shop"), else the git common dir.
export function repoKey(remote, commonDir) {
  const r = String(remote ?? "").trim();
  if (r) return r.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]+@/, "").replace(/^([^/:]+):(?!\d)/, "$1/").replace(/\.git\/?$/, "").replace(/\/+$/, "");
  return commonDir ?? null;
}
export const repoName = (key) => String(key ?? "").replace(/\/\.git\/?$/, "").replace(/\/+$/, "").split("/").pop() || "repo";

export const declaredRepos = (graph, home) => String(graph?.herdr_repos ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  .map((p) => (p.startsWith("~/") ? home + p.slice(1) : p));

// What the mod saw of a file now -> its new index entry. `sum` is the file's fingerprint (size:mtime), `modified` the
// file's own change time in ms (`updated` is when the mod noticed). `named` marks a title the person set in the library,
// which the file's own label no longer overrides. `seenSum` is the sum the person last saw (store.js markSeen): null for
// a drawing new to the index; an entry from before seen marks gets its current sum, so the upgrade marks nothing unseen.
export function observe(prev, { sum, title, nodes, repos = [], tags = [], now, modified }) {
  const changed = !prev || prev.sum !== sum;
  const merged = [...(prev?.repos ?? [])];
  for (const r of repos) if (!merged.some((m) => m.key === r.key)) merged.push(r);
  return {
    pinned: false, by: "agent", created: now, tags: [], ...prev,
    title: prev?.named ? prev.title : title,
    nodes, sum, repos: merged,
    tags: [...new Set([...(prev?.tags ?? []), ...tags])],
    updated: changed ? now : prev.updated,
    modified: modified ?? prev?.modified ?? now,
    seenSum: prev === undefined ? null : prev.seenSum === undefined ? sum : prev.seenSum,
  };
}

// An agent (or anyone but the person) changed it since the person last saw it.
export const unseen = (e) => typeof e.sum === "string" && e.seenSum !== undefined && e.sum !== e.seenSum;
// A drawing's own title (appState.herdr_title), else the file's name.
export const titleOf = (appState, fallback) => (typeof appState?.herdr_title === "string" && appState.herdr_title.trim() ? appState.herdr_title.trim().slice(0, 120) : fallback);
// A drawing path -> its name in the drawings folder `dir` (seen marks are kept only there); null for anything else.
export function seenTarget(path, dir) {
  const strip = (p) => String(p ?? "").replace(/^\/private(?=\/)/, "");
  const p = strip(path), d = strip(dir).replace(/\/+$/, "");
  if (!p.startsWith(`${d}/`)) return null;
  const name = p.slice(d.length + 1);
  return !name.includes("/") && name.endsWith(".excalidraw") && name.length > ".excalidraw".length ? name : null;
}
// The scan's entry over the index's current one (read again at write time). The scan read the index earlier, so a
// seen mark written meanwhile (markSeen) wins over the scan's copy; the index's other fields give way to the scan's.
// Unchanged entries skip observe, so this is where they get their first seen mark.
export function mergeScanned(current, scanned) {
  const seenSum = current?.seenSum !== undefined ? current.seenSum : scanned.seenSum !== undefined ? scanned.seenSum : scanned.sum ?? null; // no mark anywhere: an entry from before seen marks, seen as it is
  return { ...current, ...scanned, seenSum, deleted: null };
}
// When a drawing last changed: its file's time, or when the mod noticed for entries from before `modified`.
export const when = (e) => e.modified ?? e.updated ?? 0;

const newest = (a, b) => (b.pinned - a.pinned) || (when(b) - when(a));
// The library's sections. tab "repo": this repo first, then the other repos by their newest diagram, Unfiled last;
// each diagram once, under this repo if it touches it, else under its first repo. "pinned": pinned ones only, same
// grouping. "all": one section, newest first.
export function sections(entries, current, tab) {
  const list = tab === "pinned" ? entries.filter((e) => e.pinned) : entries;
  if (tab === "all") return [{ key: "all", rows: [...list].sort(newest) }];
  const home = (e) => (e.repos.some((r) => r.key === current) ? current : e.repos[0]?.key ?? null);
  const by = new Map();
  for (const e of list) { const k = home(e); by.set(k, [...(by.get(k) ?? []), e]); }
  const latest = (rows) => Math.max(...rows.map(when));
  return [...by].map(([key, rows]) => ({ key, rows: rows.sort(newest) }))
    .sort((a, b) => (a.key === null) - (b.key === null) || (b.key === current) - (a.key === current) || latest(b.rows) - latest(a.rows));
}

// Typing: one flat list, title matches first, then tags, then repos, then the words inside (wordsIn).
export function search(entries, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (e) => (e.title.toLowerCase().includes(q) ? 0 : e.tags.some((t) => t.toLowerCase().includes(q)) ? 1 : e.repos.some((r) => String(r.key).toLowerCase().includes(q)) ? 2
    : (e.words ?? "").toLowerCase().includes(q) ? 3 : -1);
  return entries.map((e) => [e, rank(e)]).filter(([, r]) => r >= 0).sort((a, b) => a[1] - b[1] || when(b[0]) - when(a[0])).map(([e]) => e);
}

// A drawing's words, for search: its text and labels as typed (not the wrapped copy), in drawing order, " · " between,
// at most WORDS_CAP characters: index.json holds every drawing's and Herdr reads and writes at most 1 MiB.
export const WORDS_CAP = 400;
export const wordsIn = (elements) => elements.filter((e) => e?.type === "text" && !e.isDeleted && typeof (e.originalText ?? e.text) === "string")
  .map((e) => (e.originalText ?? e.text).replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ").slice(0, WORDS_CAP);

// f on every item, at most n running at once (scan's reads: after an upgrade every drawing is read again).
export async function eachAtMost(items, n, f) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) await f(items[next++]); }));
}

// The words around a search's match, for the row under the title; null when the title already shows the match.
const AROUND = 30;
export function foundIn(e, query) {
  const q = query.trim().toLowerCase(), w = e.words ?? "", at = w.toLowerCase().indexOf(q);
  if (!q || at < 0 || e.title.toLowerCase().includes(q)) return null;
  const from = Math.max(0, at - AROUND), to = Math.min(w.length, at + q.length + AROUND);
  return `${from > 0 ? "…" : ""}${w.slice(from, to).trim()}${to < w.length ? "…" : ""}`;
}

// scan reads a drawing again when it's new or changed, or its entry is missing a preview or words (from before them).
export const needsRead = (prev, sum) => !prev || prev.sum !== sum || prev.preview === undefined || prev.words === undefined;

const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// A new drawing's file: <repo>-<topic>.excalidraw, numbered past any taken.
export function freeName(repo, topic, taken) {
  const base = [slug(repo), slug(topic)].filter(Boolean).join("-") || "drawing";
  let name = `${base}.excalidraw`;
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}.excalidraw`;
  return name;
}

export const expired = (e, now) => e.deleted != null && now - e.deleted > TRASH_DAYS * DAY;

export function ago(t, now) {
  const s = (now - t) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  if (s < 30 * 86400) return `${Math.floor(s / (7 * 86400))}w`;
  return `${Math.floor(s / (30 * 86400))}mo`;
}

// The repo picker's choices: every repo a diagram names, plus the one the library was opened from (first).
export function knownRepos(entries, here) {
  const by = new Map(entries.flatMap((e) => e.repos).map((r) => [r.key, r]));
  if (here) by.delete(here.key);
  return [...(here ? [here] : []), ...[...by.values()].sort((a, b) => repoName(a.key).localeCompare(repoName(b.key)))];
}
export const toggleRepo = (repos, repo) => (repos.some((r) => r.key === repo.key) ? repos.filter((r) => r.key !== repo.key) : [...repos, repo]);

// The Trash tab: deleted drawings, the latest first, each with the whole days left before it's removed for good.
export const trashRows = (entries, now) => entries.filter((e) => e.deleted != null).sort((a, b) => b.deleted - a.deleted)
  .map((e) => ({ ...e, daysLeft: Math.max(0, Math.ceil(TRASH_DAYS - (now - e.deleted) / DAY)) }));

// An unfiled drawing named <repo>-<topic> or <repo> (freeName's patterns) -> that repo, the longest repo name that fits; null when
// it's filed already or no repo's name starts it.
export function suggestRepo(entry, repos) {
  if (entry.repos.length) return null;
  const name = entry.name.toLowerCase();
  const fits = (r) => { const k = slug(repoName(r.key)); return !!k && (name.startsWith(`${k}-`) || name === `${k}.excalidraw`); };
  return repos.filter(fits)
    .sort((a, b) => repoName(b.key).length - repoName(a.key).length)[0] ?? null;
}
