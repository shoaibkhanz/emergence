// The line under a worktree menu's name: what isn't committed, and what's only there. changes: files not committed;
// only: commits on no remote and no other branch; either null: couldn't check. detached: it's on no branch.
export function leftText({ changes, only, detached }) {
  const n = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;
  const parts = [changes > 0 && `${n(changes, "file")} not committed`,
    only > 0 && `${n(only, "commit")} ${detached ? "on no branch" : "not pushed or merged"}`,
  ].filter(Boolean);
  // A check that failed is never read as "nothing".
  if (changes === null || only === null) return parts.length ? `${parts.join(", ")}, couldn't check the rest` : "Couldn't check what's only here";
  return parts.join(", ") || "Nothing is only here";
}
