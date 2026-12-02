// The Git log's data: `git log` output becomes commits, uncommitted work becomes rows, and rows become lanes. And the
// Date filter's times.
// It never runs Git, imports nothing, and never changes what it's given.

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

const SHOWN_LABELS = 3; // then "+N"
const PREFIX = { branch: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" };
const ICON = { branch: "git-branch", remote: "cloud", tag: "tag" };
// title: its tooltip, one line or a list of them.
const label = (icon, text, title, more) => ({ icon, text, strong: false, state: null, title, ...more });
export const folderName = (path) => path.split("/").filter(Boolean).pop() ?? path;
// The worktrees a Branch filter can name: not unknown ones (their HEAD could be another repo's), and only with a branch
// or a commit. A detached one is its whole commit ID.
export const filterable = (worktrees) => (worktrees ?? []).filter(({ files, ref, head }) => files !== null && (ref || head));
// The branch an open pull request's row in a Branch list picks, by its head commit: readBranches' first branch or remote
// branch at each commit. Made once for each list (log-live.js makes it as it reads), as the menu draws it each keystroke.
const heads = new WeakMap();
export function headsOf(branches) {
  if (!branches) return new Map();
  if (!heads.has(branches)) {
    const made = new Map();
    for (const b of branches) if (b.kind !== "tag" && !made.has(b.oid)) made.set(b.oid, b);
    heads.set(branches, made);
  }
  return heads.get(branches);
}
// A worktree's own label: its branch, or its folder's name when it's detached. `state` is its agent's, or none.
const treeLabel = ({ path, ref, state }) => (ref
  ? label("folder-git-2", ref.slice(PREFIX.branch.length), [ref.slice(PREFIX.branch.length), `Checked out in ${path}`], { strong: true, state: state ?? null })
  : label("folder-git-2", folderName(path), [path, "Detached HEAD"], { strong: true, state: state ?? null }));

// A row's labels, the most important first, and at most three, then "+N" with the rest in its tooltip. Names are exactly
// as Git gave them: whoever draws them cuts them. Everything is matched by whole names and whole commit IDs.
// - worktrees: look's `{ path, ref, head }`, with `state`, its agent's state, or none. A branch that's checked out (by its
//   full ref) and a detached worktree on this commit have the worktree's label. An unknown one (all null) has none.
// - prs: open pull requests at their head commit, and merged: the commit each was merged as, both `{ number, oid }`. A
//   number is shown once. unpushed: the IDs no remote branch known here has.
// An uncommitted row has only its worktree's label.
export function labelsOf(row, { worktrees = [], prs = [], unpushed = new Set(), merged = [] } = {}) {
  if (row.uncommitted) return worktrees.filter(({ path }) => path === row.path).slice(0, 1).map(treeLabel);
  const refs = row.refs.filter(({ kind }) => PREFIX[kind]).map(({ kind, name }) => ({ kind, name, full: PREFIX[kind] + name }));
  const out = refs.flatMap(({ full }) => worktrees.filter(({ ref }) => ref === full).map(treeLabel));
  out.push(...worktrees.filter(({ ref, head }) => ref === null && head === row.oid).map(treeLabel));
  const own = new Set(worktrees.map(({ ref }) => ref));
  out.push(...refs.filter(({ kind, full }) => kind === "branch" && !own.has(full)).map(({ name, full }) => label(ICON.branch, name, full)));
  const numbers = new Set();
  for (const [list, icon, says] of [[merged, "git-merge", "Merged as pull request"], [prs, "git-pull-request", "Pull request"]]) {
    for (const { number, oid } of list) {
      if (oid !== row.oid || numbers.has(number)) continue;
      numbers.add(number);
      out.push(label(icon, `#${number}`, `${says} #${number}`));
    }
  }
  out.push(...refs.filter(({ kind }) => kind !== "branch").map(({ kind, name, full }) => label(ICON[kind], name, full)));
  if (unpushed.has(row.oid)) out.push(label("arrow-up", "Not pushed", "No remote branch known here has this commit."));
  if (out.length <= SHOWN_LABELS) return out;
  const rest = out.slice(SHOWN_LABELS);
  return [...out.slice(0, SHOWN_LABELS), label(null, `+${rest.length}`, rest.map(({ text }) => text))];
}

// Adds a row for each worktree with changes, just before its HEAD commit, or first if that isn't loaded. A worktree
// whose files aren't at its path keeps `elsewhere`.
export function withUncommitted(commits, worktrees) {
  const loaded = new Set(commits.map(({ oid }) => oid));
  const first = [];
  const before = new Map(); // a loaded commit -> the rows that go just before it
  for (const { path, head, files, elsewhere } of worktrees) {
    if (!files) continue;
    const row = { uncommitted: true, oid: `wip:${path}`, parents: head ? [head] : [], path, files, ...(elsewhere ? { elsewhere } : {}) };
    if (loaded.has(head)) before.set(head, [...(before.get(head) ?? []), row]);
    else first.push(row);
  }
  return [...first, ...commits.flatMap((commit) => [...(before.get(commit.oid) ?? []), commit])];
}

// Lines are drawn for at most this many rows, and this many parents in all: Herdr stops one turn of JavaScript at 500 ms.
export const LINE_ROWS = 5000;
export const LINE_PARENTS = 10000;
const PARENT_LINES = 64; // only a commit's first 64 different parents get lines

// Why these rows are too many to draw lines for, or null when they aren't.
export function overLimit(rows) {
  if (rows.length > LINE_ROWS) return "rows";
  return rows.reduce((sum, { parents }) => sum + parents.length, 0) > LINE_PARENTS ? "parents" : null;
}

// The lanes from `first` on that nothing uses: `take` gives the lowest, and `give` hands one back. The lanes handed back
// are a heap (none is lower than the one at half its position), so neither has to look through the lanes in use.
function freeLanes(first) {
  const heap = [];
  let unused = first; // no lane from here on has been taken yet
  const give = (lane) => {
    if (lane < first) return;
    let i = heap.length;
    for (let up = (i - 1) >> 1; i > 0 && heap[up] > lane; up = (i - 1) >> 1) {
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = lane;
  };
  const take = () => {
    if (!heap.length) return unused++;
    const lowest = heap[0];
    const moved = heap.pop();
    let i = 0;
    for (let down = 1; down < heap.length; down = 2 * i + 1) {
      if (heap[down + 1] < heap[down]) down++;
      if (heap[down] >= moved) break;
      heap[i] = heap[down];
      i = down;
    }
    if (heap.length) heap[i] = moved;
    return lowest;
  };
  return { give, take };
}

// One more lane going to a commit. Its list grows, and is never copied: thousands of lanes can go to one commit.
function headFor(heading, oid, lane) {
  const known = heading.get(oid);
  if (!known) heading.set(oid, { lowest: lane, all: [lane] });
  else {
    known.lowest = Math.min(known.lowest, lane);
    known.all.push(lane);
  }
}

// For each row (children before parents, as --topo-order gives them): the place its commit's dot is drawn at, and the
// line pieces beside it. ["top", from, to] comes in from the row above, ["bottom", from, to] goes out to the row below,
// and ["all", place, place] passes straight through. Lane 0 is only for the default branch while mainTip, its newest
// commit, is in these rows.
// Every lane has its own number, but only `shown` places are drawn: lane `shown - 1` and every lane after it share the
// last one. Identical pieces there are one piece, and `more` is true when the commit's own lane is past the last one
// shown. So the work for a row depends on `shown` and the row's own lines, not on how many lanes are open.
export function lanes(rows, mainTip, { lines = true, shown = 8 } = {}) {
  if (!Number.isInteger(shown) || shown < 2) throw new RangeError("shown must be a whole number of at least 2");
  if (!lines) return rows.map(() => ({ at: 0, pieces: [], more: false }));
  const last = shown - 1;
  const place = (lane) => Math.min(lane, last);
  const loaded = new Set(rows.map(({ oid }) => oid));
  const hasMain = loaded.has(mainTip);
  const free = freeLanes(hasMain ? 1 : 0);
  const heading = new Map(hasMain ? [[mainTip, { lowest: 0, all: [0] }]] : []); // commit -> the lanes going to it
  const waiting = hasMain ? [mainTip] : []; // each lane before the last place -> the commit it's heading for, or null
  let further = 0; // how many lanes at the last place are in use
  let firstDrawn = hasMain ? 1 : 0; // lane 0 isn't drawn until a line goes into it
  const use = (lane, oid) => {
    if (lane < last) waiting[lane] = oid;
    else further += oid === null ? -1 : 1;
  };
  return rows.map(({ oid, parents }) => {
    const mine = heading.get(oid) ?? { lowest: free.take(), all: [] };
    const at = mine.lowest;
    const pieces = [];
    for (let lane = firstDrawn; lane < waiting.length; lane++) {
      if (waiting[lane] != null) pieces.push(waiting[lane] === oid ? ["top", lane, place(at)] : ["all", lane, lane]);
    }
    const ending = mine.all.filter((lane) => lane >= last).length;
    if (further > ending) pieces.push(["all", last, last]);
    if (ending) pieces.push(["top", last, place(at)]);
    heading.delete(oid);
    for (const lane of mine.all) {
      use(lane, null);
      if (lane !== at) free.give(lane);
    }

    const ended = parents.length ? [] : [at]; // lanes free again after this row, such as those to missing parents
    const out = new Set(); // the places its lines go out to
    [...new Set(parents)].slice(0, PARENT_LINES).forEach((parent, i) => {
      const known = heading.get(parent);
      const to = i === 0 ? at : known?.lowest ?? free.take(); // never `at`: the first parent has it
      if (!loaded.has(parent)) ended.push(to);
      else if (i === 0 || !known) {
        headFor(heading, parent, to);
        use(to, parent);
      }
      if (to === 0) firstDrawn = 0;
      out.add(place(to));
    });
    ended.forEach(free.give);
    return { at: place(at), pieces: [...pieces, ...[...out].map((to) => ["bottom", place(at), to])], more: at > last };
  });
}

// ---- the Date filter ----

const DAY = 86400000;
const pad = (n) => String(Math.abs(n)).padStart(2, "0");
// The Date menu's choices, and how many days back each goes (Today: from local midnight).
export const DATES = [["Today", 0], ["Last 7 days", 7], ["Last 30 days", 30], ["Last year", 365]];

// A time as ISO with this computer's time zone: local midnight for Today, else that many days before now.
export function sinceOf(days, now = Date.now()) {
  const d = new Date(days ? now - days * DAY : now);
  if (!days) d.setHours(0, 0, 0, 0);
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${off < 0 ? "-" : "+"}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

// The filter's Date choice (one of DATES' names, or null) as the time to read from now. It throws for anything else.
export function sinceFor(choice, now = Date.now()) {
  if (choice === null) return null;
  const days = new Map(DATES).get(choice);
  if (days === undefined) throw new Error(`${JSON.stringify(choice)} isn't a date the Date menu gives`);
  return sinceOf(days, now);
}
