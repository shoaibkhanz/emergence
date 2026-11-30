// The Git log's data: `git log` output becomes commits, uncommitted work becomes rows, and rows become lanes.
// It never runs Git, imports nothing, and never changes what it's given.

// The fields of one commit, joined by NUL. Always used with `git log -z`, which ends each commit with a NUL too, so the
// output is one flat list: 8 fields for each commit. Git never prints a NUL inside text, so nothing a commit says (its
// subject, name or co-author line) can add a field, a commit or a parent.
export const LOG_FORMAT = ["%H", "%P", "%an", "%aI", "%cI", "%D", "%(trailers:key=Co-authored-by,valueonly,separator=%x1d)", "%s"].join("%x00");
const FIELDS = 8;
const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

// Agents that sign commits as a co-author, by the word their name starts with, in lower case. agent-graph's list
// is its own, and a mod can't import from another.
const AGENTS = new Map(["Claude", "Codex", "Copilot", "Cursor", "Gemini", "OpenCode", "Amp", "Devin", "pi", "omp"]
  .map((name) => [name.toLowerCase(), name]));

// "Name <email>" -> the agent's name, or undefined. Only the name counts: a first word with "@" is an email on its own.
function agentOf(coAuthor) {
  const name = coAuthor.split("<")[0].trim().toLowerCase();
  const first = name.split(/\s/)[0];
  const word = /^[\p{L}\p{M}\p{N}_]*/u.exec(first)[0];
  if (first.includes("@") || (word === "pi" && name !== "pi")) return undefined; // "Pi" can be a person's first name
  return AGENTS.get(word);
}

function refOf(text) {
  const ref = text.replace(/^HEAD -> /, "");
  if (ref === "HEAD") return { kind: "head", name: "HEAD" };
  if (ref.startsWith("refs/heads/")) return { kind: "branch", name: ref.slice("refs/heads/".length) };
  if (ref.startsWith("tag: refs/tags/")) return { kind: "tag", name: ref.slice("tag: refs/tags/".length) };
  // A remote's HEAD only points at one of its branches. A remote's name can have "/" in it.
  if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) return { kind: "remote", name: ref.slice("refs/remotes/".length) };
  return null;
}

// `git log -z --decorate=full --format=<LOG_FORMAT>` output -> commits. Every field is kept exactly as Git printed it
// (the subject isn't trimmed). The text after the last NUL isn't a commit, and nor is a group cut short. If a commit's
// ID or one of its parents isn't a full commit ID, the output isn't what we asked for: it stops there, and only the
// commits before it are returned. It never throws.
export function parseLog(out) {
  const fields = (typeof out === "string" ? out : "").split("\0");
  fields.pop(); // what follows the last NUL: nothing, or a commit that never finished
  const commits = [];
  for (let i = 0; i + FIELDS <= fields.length; i += FIELDS) {
    const [oid, parents, author, at, committed, refs, coAuthors, subject] = fields.slice(i, i + FIELDS);
    const parentIds = parents === "" ? [] : parents.split(" ");
    if (![oid, ...parentIds].every((id) => FULL_ID.test(id))) break;
    commits.push({
      oid,
      parents: parentIds,
      author,
      at,
      committed,
      refs: refs.split(", ").map(refOf).filter(Boolean),
      // A co-author value can hold a %x1d itself. That only splits it into more names, for this commit's agents.
      agents: [...new Set(coAuthors.split("\x1d").map(agentOf).filter(Boolean))],
      subject,
    });
  }
  return commits;
}

// Adds a row for each worktree with changes, just before its HEAD commit, or first if that isn't loaded.
export function withUncommitted(commits, worktrees) {
  const loaded = new Set(commits.map(({ oid }) => oid));
  const first = [];
  const before = new Map(); // a loaded commit -> the rows that go just before it
  for (const { path, head, files } of worktrees) {
    if (!files) continue;
    const row = { uncommitted: true, oid: `wip:${path}`, parents: head ? [head] : [], path, files };
    if (loaded.has(head)) before.set(head, [...(before.get(head) ?? []), row]);
    else first.push(row);
  }
  return [...first, ...commits.flatMap((commit) => [...(before.get(commit.oid) ?? []), commit])];
}

// For each row (children before parents, as --topo-order gives them): the lane its commit is in, and the line pieces
// beside it. ["top", from, to] comes in from the row above, ["bottom", from, to] goes out to the row below, and
// ["all", lane, lane] passes straight through. Lane 0 is only for the default branch while mainTip, its newest commit,
// is in these rows.
export function lanes(rows, mainTip, { lines = true } = {}) {
  if (!lines) return rows.map(() => ({ at: 0, pieces: [] }));
  const loaded = new Set(rows.map(({ oid }) => oid));
  const hasMain = loaded.has(mainTip);
  const waiting = hasMain ? [mainTip] : []; // lane -> the commit it's heading for, or null when it's free
  const lanesOf = new Map(hasMain ? [[mainTip, [0]]] : []); // the same, from each commit to its lanes
  let firstDrawn = hasMain ? 1 : 0; // lane 0 isn't drawn until a line goes into it
  const free = () => {
    let lane = hasMain ? 1 : 0;
    while (waiting[lane] != null) lane++;
    return lane;
  };
  return rows.map(({ oid, parents }) => {
    const mine = lanesOf.get(oid) ?? [];
    const at = mine.length ? Math.min(...mine) : free();
    const pieces = [];
    for (let lane = firstDrawn; lane < waiting.length; lane++) {
      if (waiting[lane] != null) pieces.push(waiting[lane] === oid ? ["top", lane, at] : ["all", lane, lane]);
    }
    for (const lane of mine) waiting[lane] = null;
    lanesOf.delete(oid);

    const ended = []; // lanes to missing parents: taken until this row ends
    [...new Set(parents)].forEach((parent, i) => {
      const known = lanesOf.get(parent) ?? [];
      const joins = i > 0 && known.length > 0;
      const to = i === 0 ? at : joins ? Math.min(...known) : free(); // never `at`: the first parent has it
      if (!joins) {
        waiting[to] = parent;
        if (loaded.has(parent)) lanesOf.set(parent, [...known, to]);
        else ended.push(to);
      }
      if (to === 0) firstDrawn = 0;
      pieces.push(["bottom", at, to]);
    });
    for (const lane of ended) waiting[lane] = null;
    return { at, pieces };
  });
}
