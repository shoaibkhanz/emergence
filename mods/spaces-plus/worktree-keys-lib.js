// What the Spaces list's n, o and r keys act on (worktree-keys.js does them). Pure: no Herdr import.

const base = (p) => p.replace(/\/+$/, "").split("/").pop();
const KEEP = new Set(["main", "master"]); // branches r never renames: it renames their space only

// A repo's main checkout, from a space's git info: its Git folder less /.git; a bare repo has none, so the space's own top.
export function mainTop(g) {
  const dir = JSON.parse(g.repo)[1];
  return dir.endsWith("/.git") ? dir.slice(0, -5) : g.top;
}

// n and o: Herdr's worktree dialog for the row's repo, from its main checkout (Herdr's New worktree branches from the
// folder it's given). The repo is the row's heading (its parent), else the row itself; null when that has no repo.
export function checkoutOf(r, rows) {
  const head = r.parent ? rows.find((x) => x.key === r.parent) : r;
  if (!head?.w || !head.g) return null;
  return { space: head.w.id, folder: mainTop(head.g) };
}

// r on a row: rename an open linked worktree's branch, with every space on that worktree (`all`: [{ w, g }] for every
// space, shown or not) that follows its name (unnamed, or named after the branch or folder); `kept`: one the person
// named, left as it is. `agent`: any agent (agents()) in one of those spaces. Elsewhere, only the space; greyed rows,
// "N more" and Clean up: nothing.
export function renameTarget(r, all, agents) {
  if (r?.kind !== "space") return null;
  const g = r.g, branch = g?.branch;
  if (!g?.linked || !branch || branch === "(detached)" || KEEP.has(branch)) return { kind: "space", id: r.w.id };
  const on = r.w.machine ?? null, path = g.top;
  const here = all.filter((s) => (s.w.machine ?? null) === on && s.g?.top === path);
  const follows = (w) => !w.named || w.name === branch || w.name === base(path);
  const ids = new Set(here.map((s) => s.w.id));
  return { kind: "branch", on, path, branch, spaces: here.filter((s) => follows(s.w)).map((s) => s.w.id),
    kept: here.some((s) => !follows(s.w)), agent: agents.some((a) => ids.has(a.space)) };
}

// `git for-each-ref --format=%(refname) refs/heads refs/remotes` -> local branch names and remote ones (origin/x),
// without a remote's HEAD.
export function parseRefs(stdout) {
  const refs = stdout.split("\n").filter(Boolean);
  return { branches: refs.filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice(11)),
    remotes: refs.filter((r) => r.startsWith("refs/remotes/")).map((r) => r.slice(13)).filter((r) => !r.endsWith("/HEAD")) };
}

// The remote branch (origin/x) with the same name as `branch`, the part after the remote's name whole; null: none.
export function pushedAs(remotes, branch) {
  return remotes.find((r) => r.slice(r.indexOf("/") + 1) === branch) ?? null;
}

// The rename dialog's height: room for its fixed lines, and 40 more for each warning it shows.
// The rename dialog's height: its frame (padding, title, field, button row: 172) and 31 for each one-line note under the
// field (the folder's always; pushed is two). The notes never wrap and what it says sits beside the buttons, so it's exact.
export const renameHeight = ({ pushed, agent, kept }) => 172 + 31 * (1 + (pushed ? 2 : 0) + (agent ? 1 : 0) + (kept ? 1 : 0));
