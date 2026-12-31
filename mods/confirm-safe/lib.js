// "/Users/me/code/x/.wt/feat-y" -> "~/code/x/.wt/feat-y"; past `max` characters, the first folder … the last two.
export function shortPath(path, home, max = 46) {
  const p = home && path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
  const parts = p.split("/");
  return p.length <= max || parts.length <= 4 ? p : [parts[0], parts[1], "…", ...parts.slice(-2)].join("/");
}

// The selected button after a key, of `n` in a row: ←/→ move and stop at the ends, Tab wraps; other keys leave it.
export function step(sel, key, n) {
  if (key === "left") return Math.max(0, sel - 1);
  if (key === "right") return Math.min(n - 1, sel + 1);
  if (key === "tab") return (sel + 1) % n;
  return sel;
}


// `du -sk`'s exec result -> KB, or null (it failed, or some of it couldn't be read: the total would be short).
export const duKb = (r) => (r?.code === 0 && /^\d+\t/.test(r.stdout) ? Number(r.stdout.split("\t")[0]) : null);
// As Finder counts: decimal units of the 1024-byte blocks du reports.
export function sizeText(kb) {
  const mb = (kb * 1024) / 1e6;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : mb < 1 ? "under 1 MB" : `${Math.round(mb)} MB`;
}

const s = (n) => (n === 1 ? "" : "s");

// What deleting a worktree does, from what Spaces read just now. facts: { branch (null: detached; missing: unreadable),
// changes (files not committed; null: couldn't check), only (commits on no remote and no other branch; null: couldn't
// check), space (one is open there), agents (names of those still working there) }. Nothing is said that wasn't read.
// goes: [words, red], stays: [words]; notes: what couldn't be checked.
export function fate({ branch, changes, only, space, agents = [] }) {
  const n = typeof only === "number" ? only : null;
  return {
    goes: [
      changes > 0 && [`${changes} file${s(changes)} you haven't committed`, true],
      changes === null && ["Any files you haven't committed (couldn't check for them)", true],
      ["Files git ignores there", false],
      branch === null && n > 0 && [`${n} commit${s(n)} on no branch or remote: deleting leaves ${n === 1 ? "it" : "them"} behind`, true],
      space && ["Its open space and terminals", false],
      ...agents.map((name) => [`${name} is still working in it, and will stop`, true]),
    ].filter(Boolean),
    // A branch can be named by HEAD and not exist: only a commits check that answered shows it does.
    stays: branch && n !== null ? [`The branch ${branch}`, ...(n > 0 ? [`${n} commit${s(n)} not pushed or merged, on that branch`] : [])] : [],
    notes: [branch === null && "It isn't on a branch.", branch === undefined && "Couldn't read its branch.",
      only === null && "Couldn't check for commits that are only here."].filter(Boolean),
  };
}
