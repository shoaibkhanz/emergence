// What changed in a worktree, what's ticked, and whether Git is in the middle of something. Pure: nothing here runs Git.

const MAX_FILES = 1000;
// Fields before the path (the kind included) in `git status --porcelain=v2 -z`: "1 XY sub mH mI mW hH hI path", "2 XY sub mH mI mW hH hI Xscore path" + old path
// as the next NUL field, "u XY sub m1 m2 m3 mW h1 h2 h3 path", "? path".
const BEFORE_PATH = { 1: 8, 2: 9, u: 10, "?": 1 };

// [status, path] for a record, or null if it is cut off. The path is everything after the fixed fields, exactly as it is.
function fields(row, n) {
  let at = 2; // past "<kind> "
  for (let i = 1; i < n; i++) {
    const next = row.indexOf(" ", at);
    if (next < 0) return null;
    at = next + 1;
  }
  const path = row.slice(at);
  const xy = n > 1 ? row.slice(2, 4) : "";
  return path && (n < 2 || /^[^ ]{2}$/.test(xy)) ? [xy, path] : null;
}

const letterOf = (xy) => (xy.includes("D") ? "D" : xy.includes("A") ? "A" : "M");

export function parseChanges(out) {
  let oid = null, branch = null;
  const seen = new Map(); // path -> { tracked: letter | null, conflict, untracked }
  const note = (path, patch) => seen.set(path, { tracked: null, conflict: false, untracked: false, ...seen.get(path), ...patch });
  const rows = String(out ?? "").split("\0");
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], kind = row[0];
    if (row.startsWith("# branch.oid ")) oid = row.slice(13) === "(initial)" ? null : row.slice(13);
    else if (row.startsWith("# branch.head ")) branch = row.slice(14) === "(detached)" ? null : row.slice(14);
    else if (row[1] === " " && Object.hasOwn(BEFORE_PATH, kind)) {
      if (kind === "2") i++; // the next field is the old path, never a file of its own
      const f = fields(row, BEFORE_PATH[kind]);
      if (!f) continue;
      if (kind === "u") note(f[1], { conflict: true });
      else if (kind === "?") note(f[1], { untracked: true });
      else note(f[1], { tracked: kind === "2" ? "M" : letterOf(f[0]) });
    }
  }
  const all = [...seen].map(([path, s]) => ({
    path,
    letter: s.conflict ? "U" : s.tracked && s.untracked ? "M" : s.tracked ?? "A",
    untracked: s.untracked,
  })).sort((a, b) => (a.letter === "U") !== (b.letter === "U") ? (a.letter === "U" ? -1 : 1) : a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { oid, branch, files: all.slice(0, MAX_FILES), limited: all.length > MAX_FILES };
}

// A new Set of the ticked paths that are still listed.
export function keepTicks(ticked, files) {
  const listed = new Set(Array.isArray(files) ? files.map((f) => f?.path) : []);
  return new Set([...(ticked ?? [])].filter((p) => listed.has(p)));
}

// A rebase comes first: `rebase -r` can stop at a merge, and a rebase also runs cherry-picks.
export function gitState(state) {
  const { merge, rebase, pick, revert } = state ?? {};
  return rebase ? "rebase" : merge ? "merge" : pick ? "cherry-pick" : revert ? "revert" : null;
}
