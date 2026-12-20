// A path as it's shown, with home as ~ (home: null for another machine's, whose home isn't known). No path is "".
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
export const tilde = (path, home) => (path && home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path ?? "");
