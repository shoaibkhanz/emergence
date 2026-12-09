// The Git log's own command and parser: `logArgs` builds its `git log`, `parseLog` reads what that prints. The Git panel
// (pr-review: log-lib.js and log-read.js re-export these) and ⌘E's c: (jump's commits.js) both use it, so they list the
// same commits. It never runs Git, imports nothing, and never changes what it's given.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.

// The fields of one commit, joined by NUL. Always used with `git log -z`, which ends each commit with a NUL too, so the
// output is one flat list: 8 fields for each commit. Git never prints a NUL inside text, so nothing a commit says (its
// subject, name or co-author line) can add a field, a commit or a parent.
export const LOG_FORMAT = ["%H", "%P", "%an", "%aI", "%cI", "%D", "%(trailers:key=Co-authored-by,valueonly,separator=%x1d)", "%s"].join("%x00");
export const FIELDS = 8;
export const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const CO_AUTHORS = 20000; // co-author values read from one log: Herdr stops one turn of JavaScript at 500 ms

// Agents that sign commits as a co-author, by the word their name starts with, in lower case. agent-graph's list
// is its own, and a mod can't import from another.
const AGENTS = new Map(["Claude", "Codex", "Copilot", "Cursor", "Gemini", "OpenCode", "Amp", "Devin", "pi", "omp"]
  .map((name) => [name.toLowerCase(), name]));

// The start of a word, with room for one character more than the longest agent's name (9 for now, after OpenCode). A
// longer word fills that room, so it can't match. A name can be millions of characters long, so only this much is put
// into lower case. The answer is the same as for the whole name: lower case can make it longer (U+0130 becomes "i" and
// a mark), but never shorter, and it never changes where a word ends. Only P, p, I and i can make "pi".
const WORD_START = new RegExp(`^[\\p{L}\\p{M}\\p{N}_]{0,${Math.max(...[...AGENTS.keys()].map((name) => name.length)) + 1}}`, "u");

// "Name <email>" -> the agent's name, or undefined. Only the name counts: a first word with "@" is an email on its own.
function agentOf(coAuthor) {
  const name = coAuthor.split("<", 1)[0].trim(); // the 1 stops it making millions of pieces
  const first = /^\S*/.exec(name)[0]; // not split(/\s/, 1), which can try every position
  const word = WORD_START.exec(first)[0].toLowerCase();
  if (first.includes("@") || (word === "pi" && name.length !== 2)) return undefined; // "Pi" can be a person's first name
  return AGENTS.get(word);
}

// A ref as `git log --decorate=full` prints it -> its kind and name, or null for one the log doesn't show.
export function refOf(text) {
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
// commits before it are returned. It also stops after the commit whose co-author values go over CO_AUTHORS for the whole
// log. That commit's `agents` and `coAuthors` (each value, "Name <email>") are null (unknown), and no other's ever are.
// It never throws.
export function parseLog(out) {
  const fields = (typeof out === "string" ? out : "").split("\0");
  fields.pop(); // what follows the last NUL: nothing, or a commit that never finished
  const commits = [];
  let left = CO_AUTHORS;
  for (let i = 0; i + FIELDS <= fields.length && left >= 0; i += FIELDS) {
    const [oid, parents, author, at, committed, refs, coAuthors, subject] = fields.slice(i, i + FIELDS);
    const parentIds = parents === "" ? [] : parents.split(" ");
    if (![oid, ...parentIds].every((id) => FULL_ID.test(id))) break;
    // A value can hold a %x1d itself. That only splits it into more names, for this commit's agents.
    const names = coAuthors === "" ? [] : coAuthors.split("\x1d", left + 1); // one too many is enough to know
    left -= names.length;
    commits.push({
      oid,
      parents: parentIds,
      author,
      at,
      committed,
      refs: refs.split(", ").map(refOf).filter(Boolean),
      agents: left < 0 ? null : [...new Set(names.map(agentOf).filter(Boolean))],
      coAuthors: left < 0 ? null : names,
      subject,
    });
  }
  return commits;
}

export const COMMITS = 10001; // commits in one read, and the last one only shows that there are more: so "Load more" stops at 10,000
const TYPED = 10000; // characters in each typed filter: much more takes too long in one turn

// A full name, with nothing in it that Git reads as a range, a pattern, an older commit or a file. The `s` makes "."
// match U+2028 and U+2029 too, which a name can have.
const REF = /^refs\/(?!.*(?:\.\.|@\{|\/\/))[^\x00-\x20\x7f~^:?*[\\]+$/s;
export const checkRefs = (refs) => {
  const bad = refs.findIndex((ref) => typeof ref !== "string" || !(REF.test(ref) || FULL_ID.test(ref)));
  if (bad >= 0) throw new Error(`${JSON.stringify(refs[bad])} isn't a branch or tag`);
};

const oneLine = (text) => (text ?? "").replace(/[\0\r\n]+/g, " "); // each line would be a pattern of its own

// The `git log` for a filter, asking for one commit more than `limit`, and whether lines can be drawn from it. Only the
// Branch filter (`refs`: full names or commit IDs) keeps a commit's parents in the list. `head`: whether HEAD has a
// commit. `heads`: the worktrees' commits, as full IDs, for when there's no Branch filter. It throws if it can't make a
// safe command. Git that's too old for an option gives an error, never a list with commits left out: `since` needs 2.37.
// What the log walks: every branch, remote branch and tag, HEAD (unless it's unborn), and each worktree's HEAD. ⌘E's
// older commits (jump's older.js) walk the same, past the first FIRST_READ, which both read first.
export const FIRST_READ = 1000;
export const logRevs = (head, heads) => ["--branches", "--remotes", "--tags", "--end-of-options", ...(head ? ["HEAD"] : []), ...heads];

export function logArgs({ refs, author, agent, since, path, text }, limit, head = true, heads = []) {
  if (!Number.isInteger(limit) || limit < 1 || limit >= COMMITS) throw new RangeError(`limit must be a whole number from 1 to ${COMMITS - 1}`);
  checkRefs(refs);
  if ([author, since, path, text].some((typed) => typed != null && typeof typed !== "string")) throw new TypeError("A filter must be text");
  if ([author, since, path, text].some((typed) => (typed ?? "").length > TYPED)) throw new Error("That filter is too long");
  if (!heads.every((id) => typeof id === "string" && FULL_ID.test(id))) throw new Error("A worktree's HEAD isn't a full commit ID");
  const grep = oneLine(text).trim() ? oneLine(text) : "";
  const everything = logRevs(head, heads);
  return {
    args: [
      "--literal-pathspecs", "-c", "trailer.separators=:", "-c", "core.commentChar=#", // other values hide co-authors
      "log", "-z", "--topo-order", "--decorate=full", "--no-show-signature", "--encoding=UTF-8",
      ...["HEAD", "refs/heads", "refs/remotes", "refs/tags"].map((ref) => `--decorate-refs=${ref}`), // log.excludeDecoration hides labels
      "--no-use-mailmap", // --author looks for the name as we show it
      "--no-follow", // log.follow adds other files' commits to a path's
      `--format=${LOG_FORMAT}`, `--max-count=${limit + 1}`,
      ...(grep || author ? ["--regexp-ignore-case", "--fixed-strings"] : []),
      ...(grep ? [`--grep=${grep}`] : []),
      ...(author ? [`--author=${oneLine(author)}`] : []),
      ...(since ? [`--since-as-filter=${oneLine(since)}`] : []), // --since stops at an old date, and never sees newer ones below
      ...(path ? ["--full-history"] : []), // or it leaves out a branch whose changes its merge dropped
      ...(refs.length ? ["--end-of-options", ...refs] : everything),
      "--", ...(path ? [path] : []),
    ],
    lines: !(grep || author || agent || since || path),
  };
}
