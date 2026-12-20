// Reading a worktree's Git state, with no Herdr import: every function takes `git(args) -> Promise<{ code, stdout }>`.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.

// Options for every read. `git` gets bare arguments; the caller puts READ in front of them.
// - --no-optional-locks and diff.autoRefreshIndex=false: no optional lock, so a read doesn't update the index (Emergence
//   watches .git). core.fsmonitor=false: no fsmonitor program or daemon.
// - safe.bareRepository=explicit: a repo can commit a folder that is itself a Git folder (HEAD, config, objects, refs).
//   Git would then take that folder for a repo and use its config, filters included, which came with the clone. With
//   this, it refuses, and it also refuses to read in a bare repo. It's new in Git 2.38. Older Git should ignore it, so
//   it isn't protected, and nothing here checks the version.
export const SAFE = ["-c", "safe.bareRepository=explicit"]; // alone: before a command that writes, or can run a program
export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", ...SAFE];

const MAX_PAIRS = 200;
const TREE_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/; // SHA-1 or SHA-256

// Whether a command is one of the conflict check's two merge-tree calls, as mergeCheck makes them.
export const isMergeCheck = (args) => typeof args[0] === "string" && args[0].startsWith("--attr-source=")
  && TREE_ID.test(args[0].slice(14)) && args[1] === "merge-tree";

// `git worktree list --porcelain`: one block per worktree; branch without refs/heads/, null when detached.
export function parseWorktrees(text) {
  return text.split(/\n\n+/).filter((b) => b.startsWith("worktree ")).map((b) => {
    const lines = b.split("\n");
    const branch = lines.find((l) => l.startsWith("branch "));
    return {
      path: lines[0].slice(9),
      branch: branch ? branch.slice(7).replace(/^refs\/heads\//, "") : null,
      bare: lines.includes("bare"),
      prunable: lines.some((l) => l.startsWith("prunable")),
    };
  });
}

// `git status --porcelain=v2 --branch -z --untracked-files=all`: counts only, so a name with spaces or newlines is safe.
export function parseStatus(text) {
  const out = { oid: null, branch: null, ahead: 0, behind: 0, changed: 0, fresh: 0, conflicts: 0 };
  const rows = text.split("\0");
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.startsWith("# branch.oid ")) out.oid = row.slice(13) === "(initial)" ? null : row.slice(13);
    else if (row.startsWith("# branch.head ")) out.branch = row.slice(14) === "(detached)" ? null : row.slice(14);
    else if (row.startsWith("# branch.ab ")) [out.ahead, out.behind] = /\+(\d+) -(\d+)/.exec(row).slice(1).map(Number);
    else if (row.startsWith("u ")) out.conflicts++;
    else if (row.startsWith("? ")) out.fresh++;
    else if (row.startsWith("1 ") || row.startsWith("2 ")) {
      out.changed++;
      if (row[0] === "2") i++; // the field after a rename is its old path
    }
  }
  return out;
}

async function resolve(git, ref) {
  const r = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

// The branch others merge into: origin/HEAD's target, else the usual names. `name` is what the branch is called here.
// `ref` is its full name: Git can take a short one for a tag, or for a local branch called origin/main.
// A non-zero exit means "not this one". A rejected read, or a target that isn't a branch's full name (a tag, say), means
// we can't tell, so no base at all rather than a guessed one.
// Known limit, for every name tried: if it doesn't exist, Git also looks for that whole name inside refs/, refs/tags/,
// refs/heads/ and refs/remotes/. For refs/heads/main, say, it can find refs/heads/refs/heads/main, or the tag
// refs/tags/refs/heads/main.
export async function defaultBase(git) {
  try {
    const r = await git(["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]);
    const head = r.code === 0 ? r.stdout.trim() || null : null;
    if (head && !/^refs\/(heads|remotes)\//.test(head)) return null;
    for (const ref of [head, "refs/remotes/origin/main", "refs/remotes/origin/master", "refs/heads/main", "refs/heads/master"]) {
      const oid = ref && await resolve(git, ref);
      if (oid) return { ref, name: ref.replace(/^refs\/(heads|remotes(\/origin)?)\//, ""), oid };
    }
  } catch { /* unknown */ }
  return null;
}

// merge-tree would run a merge driver from the person's config that the repo's .gitattributes names (committed, or only
// in the work tree), and that driver's answer would be the check's. With an empty tree as the source of attributes, the
// repo's .gitattributes are ignored (.git/info/attributes isn't). Its ID comes from Git, so it's in the repo's own hash.
async function mergeCheck(git, baseOid, headOid) {
  const empty = await git(["hash-object", "-t", "tree", "--no-filters", "/dev/null"]);
  const id = empty.code === 0 ? empty.stdout.trim() : "";
  if (!TREE_ID.test(id)) return null; // no verdict, kept like 129
  const pair = [baseOid, headOid], merge = (...args) => git([`--attr-source=${id}`, "merge-tree", "--write-tree", ...args, ...pair]);
  const { code } = await merge("--quiet");
  // 128: Git couldn't finish (files a partial clone lacks, say), which can change without new commits. So it isn't kept.
  if (code === 128) throw new Error("git merge-tree exited 128");
  if (code !== 1) return null; // 0 clean, anything else unknown (129: this Git can't)
  try {
    const r = await merge("--name-only", "--no-messages", "-z");
    // the first field is the tree's ID, then one per file
    return { files: r.code === 1 ? r.stdout.split("\0").slice(1).filter(Boolean).length : 0 };
  } catch { return { files: 0 }; } // the first call already showed a conflict
}

// Would head conflict with base? Committed work only. Once per pair of commit IDs (but again if Git couldn't finish),
// because the check can add loose objects to .git: `cache` keeps the promises (so callers share one check), 200 pairs, the oldest out first.
export function conflictsWith(git, baseOid, headOid, cache) {
  if (baseOid === headOid) return Promise.resolve(null);
  const key = `${baseOid} ${headOid}`;
  if (cache.has(key)) return cache.get(key);
  const p = mergeCheck(git, baseOid, headOid).catch(() => { // Git itself failed: not a verdict, so ask again next time
    if (cache.get(key) === p) cache.delete(key);
    return null;
  });
  cache.set(key, p);
  if (cache.size > MAX_PAIRS) cache.delete(cache.keys().next().value);
  return p;
}

// `git symbolic-ref -q HEAD`'s exec result -> { known, branch }: the branch; null when detached (Git exits with 1 and
// prints nothing); known: false for anything else (it failed, or HEAD isn't one of refs/heads/), never taken as either.
export function headOf(r) {
  const branch = r.code === 0 ? /^refs\/heads\/([^\0-\x20\x7f]+)\n?$/.exec(r.stdout)?.[1] ?? null : null;
  return { known: branch !== null || (r.code === 1 && r.stdout === "" && r.stderr === ""), branch };
}

// git's args for commits on a worktree's HEAD that no remote and no other local branch has: what lives only there.
// --exclude takes the bare branch name under --branches. (A worktree's own branch is kept on delete; detached, they'd
// be left behind.)
export const onlyHereArgs = (branch) => ["rev-list", "--count", "HEAD", "--not", "--remotes", ...(branch ? [`--exclude=${branch}`] : []), "--branches"];

// onlyHereArgs' exec result -> how many commits; null: couldn't check (it failed, or its output isn't a number to
// trust), which is never 0.
export function onlyHereCount(r) {
  const n = r.code === 0 && /^\d+\n?$/.test(r.stdout) ? Number(r.stdout) : null;
  return Number.isSafeInteger(n) ? n : null;
}
