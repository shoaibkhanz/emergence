// What changed in a worktree, how each file's diff is read, its agents, what's ticked, and whether Git is in the middle
// of something. Pure: nothing here runs Git.
import { parseDiff } from "./lib.js";

const MAX_FILES = 1000;
const MAX_DIFF = 400000; // characters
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
    else if (row[1] === " " && BEFORE_PATH[kind]) { // kind is one character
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
    untracked: s.untracked && !s.conflict,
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

const holds = (top, folder) => `${folder}/`.startsWith(`${top.replace(/\/+$/, "")}/`);
const machineOf = ({ address }) => { const [machine, ...rest] = String(address ?? "").split("/"); return rest.length ? machine : null; };

// The agents whose pane's folder is root or inside it, by whole names (/a/b doesn't hold /a/bc), on that machine (null:
// this computer), in any state. worktrees: the repo's worktree folders, if they're known. An agent in one that's inside
// root (.claude/worktrees/x) is only there. One whose folder isn't known is nowhere. The sidebar's rules (agentIn in
// spaces-plus), but an agent's machine is the start of its address.
export function agentsIn(root, machine, agents, panes, worktrees = []) {
  const inner = worktrees.filter((top) => holds(root, top) && !holds(top, root));
  return agents.filter((a) => {
    const cwd = panes.find((p) => p.pane === a.pane)?.cwd;
    if (!cwd || typeof cwd !== "string" || machineOf(a) !== (machine ?? null)) return false;
    return holds(root, cwd) && !inner.some((top) => holds(top, cwd));
  });
}

// The first line that says something in what Git or Herdr answered, or else `other`.
export const firstLine = (text, other) => String(text ?? "").split("\n").map((line) => line.trim()).find(Boolean) ?? other;

// Whether that's all a command printed. Past 8 MiB, Herdr's exec drops the rest and doesn't say so, and a character can
// take 3 bytes, so some whole answers are refused too. nul: each record ends in NUL, so a cut-off last one shows.
const EXEC_BYTES = 8388608;
export const complete = (stdout, { nul = false } = {}) => stdout.length * 3 < EXEC_BYTES && (!nul || !stdout || stdout.endsWith("\0"));

// How a listed file's diff is read ({ args, noIndex }), or what to say when there's nothing to read ({ say }). oid is
// null in a repo with no commits. Paths are literal, after --; --no-index gets ./ first, so "-" isn't standard input.
// --no-textconv: a driver that caches its text (diff.<driver>.cachetextconv) would write refs/notes/textconv.
const PLAIN = ["--no-color", "--no-ext-diff", "--no-textconv"];
export function diffOf({ path, letter, untracked }, oid) {
  if (path.endsWith("/")) return { say: "A separate Git repo" };
  if (!oid && letter === "D") return { say: "Deleted before its first commit" };
  if (untracked || !oid) return { noIndex: true, args: ["--literal-pathspecs", "diff", "--no-index", ...PLAIN, "--", "/dev/null", `./${path}`] };
  return { noIndex: false, args: ["--literal-pathspecs", "diff", ...PLAIN, "--no-renames", "HEAD", "--", path] };
}

// That read's answer, to draw: its lines, or what to say instead ({ say }). Throws Git's first line if it failed.
// --no-index answers 1 for a difference, and prints it. It also answers 1 when it can't read the file, and prints
// nothing. Given a folder, or a link to one, it reads a file named "null" in there (after /dev/null): never show that.
export function drawnDiff({ path, letter }, { noIndex }, { code, stdout, stderr }) {
  const inside = `./${path}/null`, folder = { say: "A folder, or a link to one" }, large = { say: "Too large to preview" };
  const worked = code === 0 || (noIndex && code === 1 && stdout);
  if (worked && !complete(stdout)) return large;
  if (noIndex && stderr.includes(`'${inside}'`)) return folder;
  if (!worked) throw new Error(firstLine(stderr, `Git stopped with code ${code}`));
  if (stdout.length > MAX_DIFF) return large;
  if (!stdout) return { say: letter === "D" ? "Deleted before its first commit" : "Same as the last commit" };
  const f = parseDiff(stdout)[0];
  if (!f) return { say: "No preview" };
  if (noIndex && f.path.endsWith(inside)) return folder;
  if (f.status === "added" && !f.rows.length && !f.binary) return { say: "Empty file" };
  return { status: f.status, binary: f.binary, additions: f.additions, deletions: f.deletions, rows: f.rows };
}
