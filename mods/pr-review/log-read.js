// Reading the Git log, and knowing when it changed, with no Herdr import. It only ever reads. Every function takes
// `git(args) -> Promise<{ code, stdout, stderr }>`: the caller picks the folder (a work tree's top, as a filter's path
// starts there, and never a bare repo's folder) and the machine, and puts READ (git-read.js) in front of the arguments
// of every read, including the one that finds that top.
import { defaultBase, parseStatus } from "./git-read.js";
import { FIELDS, FULL_ID, LOG_FORMAT, lanes, overLimit, parseLog, refOf, withUncommitted } from "./log-lib.js";

const OUTPUT_LIMIT = 8388608; // bytes. Herdr's exec drops the rest, keeps the program's exit code, and never says so
const UNPUSHED = 10000; // commits listed as on no remote
export const COMMITS = 10001; // commits in one read, and the last one only shows that there are more: so "Load more" stops at 10,000
const AGENT_COMMITS = COMMITS - 1; // commits the agent filter looks through
const STATUS_START = 10000; // characters parsed of a worktree's status that was cut off
const COUNTED = 50; // branches counted one by one, for a Git without %(ahead-behind:)
const TYPED = 10000; // characters in each typed filter: much more takes too long in one turn
const AT_ONCE = 4; // Git commands at the same time, when there's one for each branch or worktree

// A full name, with nothing in it that Git reads as a range, a pattern, an older commit or a file. The `s` makes "."
// match U+2028 and U+2029 too, which a name can have.
const REF = /^refs\/(?!.*(?:\.\.|@\{|\/\/))[^\x00-\x20\x7f~^:?*[\\]+$/s;
const checkRefs = (refs) => {
  const bad = refs.findIndex((ref) => typeof ref !== "string" || !(REF.test(ref) || FULL_ID.test(ref)));
  if (bad >= 0) throw new Error(`${JSON.stringify(refs[bad])} isn't a branch or tag`);
};

// A character is at most 3 bytes for each unit of its length, so this is never true of output that was cut off. The
// length alone can't show it: cut output is 8,388,608 bytes, but so is some whole output.
const isWhole = (text) => text.length * 3 < OUTPUT_LIMIT;

function failure({ code, stderr }) {
  const lines = (stderr ?? "").slice(-1000).trim().split("\n"); // warnings can come first
  return new Error((lines.find((line) => line.startsWith("fatal: ")) ?? lines[0]) || `Git stopped with code ${code}`);
}

// Every read goes through this, so it shows what's really in the repo, not what `git replace` would show instead. It
// doesn't turn off a grafts file (.git/info/grafts): no option does.
const asStored = (git) => (args) => git(["--no-replace-objects", ...args]);

// All of Git's answer, or an error. It's never part of an answer.
async function ask(git, args) {
  const answer = await git(args);
  if (answer.code !== 0) throw failure(answer);
  if (!isWhole(answer.stdout)) throw new Error("That's too much for Git to list at once");
  return answer.stdout;
}
async function askLines(git, args) {
  const lines = (await ask(git, args)).split("\n");
  if (lines.pop() !== "") throw new Error("Git's answer stopped early");
  return lines;
}

// Promise.all, except that an error waits for the others to end. So no command is still running once a read is over,
// and the next read can't make more than AT_ONCE run together.
async function allEnded(promises) {
  const ended = await Promise.allSettled(promises);
  const failed = ended.find(({ status }) => status === "rejected");
  if (failed) throw failed.reason;
  return ended.map(({ value }) => value);
}

// The results of `work` on each item, in the items' order, with AT_ONCE running at a time. After an error, no other
// item starts.
async function fewAtATime(items, work) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]).catch((error) => {
        next = items.length;
        throw error;
      });
    }
  };
  await allEnded(Array.from({ length: AT_ONCE }, worker));
  return results;
}

const oneLine = (text) => (text ?? "").replace(/[\0\r\n]+/g, " "); // each line would be a pattern of its own

// The `git log` for a filter, asking for one commit more than `limit`, and whether lines can be drawn from it. Only the
// Branch filter (`refs`: full names or commit IDs) keeps a commit's parents in the list. `head`: whether HEAD has a
// commit. `heads`: the worktrees' commits, as full IDs, for when there's no Branch filter. It throws if it can't make a
// safe command. Git that's too old for an option gives an error, never a list with commits left out: `since` needs 2.37.
export function logArgs({ refs, author, agent, since, path, text }, limit, head = true, heads = []) {
  if (!Number.isInteger(limit) || limit < 1 || limit >= COMMITS) throw new RangeError(`limit must be a whole number from 1 to ${COMMITS - 1}`);
  checkRefs(refs);
  if ([author, since, path, text].some((typed) => typed != null && typeof typed !== "string")) throw new TypeError("A filter must be text");
  if ([author, since, path, text].some((typed) => (typed ?? "").length > TYPED)) throw new Error("That filter is too long");
  if (!heads.every((id) => typeof id === "string" && FULL_ID.test(id))) throw new Error("A worktree's HEAD isn't a full commit ID");
  const grep = oneLine(text).trim() ? oneLine(text) : "";
  const everything = ["--branches", "--remotes", "--tags", "--end-of-options", ...(head ? ["HEAD"] : []), ...heads];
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

// The full ID of the commit whose ID starts with `text`, or null. Rejects if Git can't be run.
export async function findCommit(given, text) {
  if (!/^[0-9a-f]{4,64}$/i.test(text)) return null;
  const git = asStored(given);
  const { code, stdout } = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${text}^{commit}`]);
  const oid = code === 0 ? stdout.trim() : "";
  return FULL_ID.test(oid) && oid.startsWith(text.toLowerCase()) ? oid : null; // a branch called cafe isn't an ID
}

// Whether HEAD has a commit: a new repo's doesn't, and nor does a new branch from `git switch --orphan`. Git then
// prints nothing and exits 1. If HEAD's branch is damaged, that's the same here, but then the log is an error.
async function headExists(git) {
  const answer = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", "HEAD"]);
  if (answer.code !== 0 && (answer.code !== 1 || answer.stdout !== "")) throw failure(answer);
  return answer.code === 0;
}

// The filter's refs as IDs, all from one read (an ID stays as it is). One that has gone is an error. Its name could still
// lead `git log` to something else: refs/heads/x can mean refs/heads/refs/heads/x, and a name ending in -0-gabc1234 can
// mean the commit abc1234.
async function currentIds(git, refs) {
  checkRefs(refs);
  const names = refs.filter((ref) => !FULL_ID.test(ref));
  if (!names.length) return refs;
  const lines = await askLines(git, ["for-each-ref", "--format=%(refname) %(objectname)", "--end-of-options", ...names]);
  const ids = new Map(lines.map((line) => line.split(" ")));
  const gone = names.find((name) => !FULL_ID.test(ids.get(name)));
  if (gone) throw new Error(`${gone} isn't in this repo any more`);
  return refs.map((ref) => ids.get(ref) ?? ref);
}

// Where this repo's remote branches are, as text. It's null if it has no remote, no remote branches or only part of its
// history (in a shallow clone, a commit can be on the remote with nothing here to show it), or if any of that's unknown.
async function remoteState(git) {
  try {
    if (await ask(git, ["rev-parse", "--is-shallow-repository"]) !== "false\n") return null; // older Git repeats the option
    const remotes = await askLines(git, ["remote"]);
    const refs = await askLines(git, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/remotes"]);
    return remotes.length && refs.length ? refs.join("\n") : null;
  } catch { return null; } // unknown
}

// The newest commits that no remote branch known here has ("Not pushed"). The remote can still have one, if pushing it
// didn't update a remote branch here: in a --single-branch clone, or after a push to a URL. Known limit: it's Git's own
// `rev-list` that lists these, and it can list a pushed commit if many of the commits' dates are out of order. `before` is remoteState from
// before the log was read. If it's null, has changed since, or any read isn't whole, we can't tell, so it's empty. (With
// its remote gone, every commit would be listed.)
async function readUnpushed(git, head, heads, before) {
  if (before === null) return new Set();
  try {
    const ids = await askLines(git, ["rev-list", "--branches", ...(head ? ["HEAD"] : []), ...heads, "--not", "--remotes", `--max-count=${UNPUSHED}`, "--"]);
    const sure = ids.every((id) => FULL_ID.test(id)) && await remoteState(git) === before;
    return new Set(sure ? ids : []);
  } catch { return new Set(); } // unknown
}

// Whether there are exactly `count` NULs, the last of them at the end. It makes no second copy of the output, and looks
// no further than one too many.
function hasNuls(out, count) {
  let nuls = 0;
  for (let at = out.indexOf("\0"); at >= 0 && nuls <= count; at = out.indexOf("\0", at + 1)) nuls++;
  return nuls === count && (out === "" || out.endsWith("\0"));
}

// Every commit in one log, or an error. A commit can't hold a NUL, so the number of them shows if any was left out.
// Parsing the output and counting them each have a turn of their own, and the answer is used only after both.
async function readCommits(git, args, pause) {
  const out = await ask(git, args);
  const commits = parseLog(out);
  if (commits.at(-1)?.agents === null) throw new Error("This log has too many co-authors to show.");
  await pause();
  if (!hasNuls(out, commits.length * FIELDS)) throw new Error("Git's log didn't make sense");
  await pause();
  return commits;
}

// Up to `limit + 1` commits, or as many as the agent filter finds. It can't be part of the command, so it reads more
// and more of the log, `limit` commits at a time. Each time it reads the whole list again: the repo can change between
// two reads, so a page could leave a gap. `stopped`: it looked through AGENT_COMMITS, and there are more.
// `argsFor(size)` gives the command that asks for that many, and one more.
async function findCommits(git, argsFor, limit, agent, pause) {
  if (!agent) return { found: await readCommits(git, argsFor(limit), pause), stopped: false };
  for (let size = limit; ; size = Math.min(size + limit, AGENT_COMMITS)) {
    const commits = await readCommits(git, argsFor(size), pause);
    const found = commits.slice(0, size).filter(({ agents }) => agents.length > 0);
    const all = commits.length <= size;
    if (all || found.length > limit || size === AGENT_COMMITS) return { found, stopped: !all && found.length <= limit };
    await pause();
  }
}

// The log's rows and their lanes. `pause` must start a new turn of JavaScript (in Herdr, `() => cx.sleep(0)`), as Herdr
// stops a turn at 500 ms. It rejects unless the whole list came back. Whatever else it can't be sure of is left out:
// `unpushed` is empty, and `mainTip`, the default branch's newest commit, is null (as it is when it's not in the rows).
// - `plain`: why there are too many commits for lines, "rows" or "parents". Null if they're drawn, or a filter drops them.
// - `more`: there are more commits than `limit`. `stopped`: the agent filter stopped at 10,000 commits, with more to look at.
// - `base`: the default branch, as defaultBase gives it (null if it's unknown), listed or not.
// The refs can change while it reads. The default branch and `unpushed` are read after the log, so a branch that has
// moved on since gives no tip, not an old one. Run look BEFORE this read, or that change is never noticed.
// `worktrees` are look's. Each one's HEAD commit is in the log unless there's a Branch filter, and always counts for
// `unpushed`; one that's missing makes the log an error, which is why look never gives a HEAD it couldn't check. The log's
// own HEAD is always read, whatever the list says. Each worktree with changes has a row (withUncommitted): with no filter,
// all of them; with only a Branch filter, those whose HEAD is in the rows; with any other filter, none. The rows don't
// count towards `limit`, but do for `plain`.
export async function readLog(given, filter, limit, pause, worktrees = []) {
  const git = asStored(given);
  const heads = worktrees.filter(({ head }) => head !== null).map(({ head }) => head);
  const { lines } = logArgs(filter, limit, true, heads); // anything wrong with these is an error before Git runs
  const [head, before, refs] = await allEnded([headExists(git), remoteState(git), currentIds(git, filter.refs)]);
  const argsFor = (size) => logArgs({ ...filter, refs }, size, head, heads).args;
  const { found, stopped } = await findCommits(git, argsFor, limit, filter.agent, pause);
  const commits = found.slice(0, limit);
  const [unpushed, base] = await allEnded([readUnpushed(git, head, heads, before), defaultBase(git)]);
  const mainTip = commits.some(({ oid }) => oid === base?.oid) ? base.oid : null;
  const listed = new Set(commits.map(({ oid }) => oid));
  const changed = !lines ? [] : refs.length ? worktrees.filter(({ head: oid }) => listed.has(oid)) : worktrees;
  const rows = withUncommitted(commits, changed);
  const plain = lines ? overLimit(rows) : null;
  await pause();
  const drawn = lanes(rows, mainTip, { lines: lines && plain === null });
  return { rows, lanes: drawn, plain, more: found.length > limit, stopped, unpushed, mainTip, base };
}

// Numbers the reads for one log on screen, so make one for each. `newest(read)` starts `read` and gives its answer. If a
// newer read has started by then, it gives null: the old answer, or error, is dropped.
export function newestOnly() {
  let newest = 0;
  return async (read) => {
    const number = ++newest;
    try {
      const answer = await read();
      return number === newest ? answer : null;
    } catch (error) {
      if (number === newest) throw error;
      return null;
    }
  };
}

const keyOf = ({ oid, ref }) => `${oid} ${ref}`;

// Each branch's "ahead behind" by its commit and name, so a branch that moves between two reads has no number. If it's
// an older Git (it fails), each is counted on its own.
async function countAll(git, baseOid, branches) {
  try {
    const { code, stdout } = await git(["for-each-ref", `--format=%(objectname) %(refname) %(ahead-behind:${baseOid})`, "refs/heads", "refs/remotes"]);
    if (code !== 0) return countEach(git, baseOid, branches.slice(0, COUNTED));
    const rows = isWhole(stdout) ? stdout.split("\n") : [];
    return new Map(rows.map((row) => /^([^ ]+ [^ ]+) (\d+ \d+)$/.exec(row)).filter(Boolean).map(([, key, counts]) => [key, counts]));
  } catch { return new Map(); } // unknown
}
async function countEach(git, baseOid, branches) {
  const counts = await fewAtATime(branches, async (branch) => {
    try {
      const { code, stdout } = await git(["rev-list", "--left-right", "--count", "--end-of-options", `${branch.oid}...${baseOid}`, "--"]);
      return code === 0 ? stdout.trim().replace("\t", " ") : "";
    } catch { return ""; } // unknown
  });
  return new Map(branches.map((branch, i) => [keyOf(branch), counts[i]]));
}

// Branches, remote branches and tags, each at the commit it leads to (one that leads to none is left out), with how far
// each branch is from `base` (from defaultBase). `ahead` and `behind` are null for tags, and whenever they're unknown.
// It rejects unless the whole list came back.
export async function readBranches(given, base) {
  const git = asStored(given);
  const format = "--format=%(refname)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)";
  const listed = (await askLines(git, ["for-each-ref", format, "refs/heads", "refs/remotes", "refs/tags"])).flatMap((line) => {
    const [ref, type, id, innerType, inner] = line.split("\0");
    const oid = type === "commit" ? id : innerType === "commit" ? inner : null;
    const label = refOf(ref.replace(/^refs\/tags\//, "tag: $&")); // as `git log` writes a tag
    return oid && label ? [{ ref, ...label, oid }] : [];
  });
  const branches = listed.filter(({ kind }) => kind !== "tag");
  const counts = FULL_ID.test(base?.oid) ? await countAll(git, base.oid, branches) : new Map();
  return listed.map((branch) => {
    const [, ahead, behind] = /^(\d+) (\d+)$/.exec(counts.get(keyOf(branch)) ?? "") ?? [];
    return { ...branch, ahead: ahead ? Number(ahead) : null, behind: behind ? Number(behind) : null };
  });
}

// A common Git folder as Git spells it (the whole answer, never trimmed or changed), or null if the answer is anything else.
const commonFolder = ({ code, stdout, stderr }) => (code === 0 && stderr === "" && stdout.startsWith("/") && stdout.endsWith("\n") ? stdout : null);

// A worktree's path, HEAD's commit and branch, and how many files have changed. Each is null if it's unknown: if that
// were an error, one broken worktree would hide every other change. HEAD comes first, so it's right even when the list
// of files was cut off. Git can leave files out and still exit with 0, with only a warning (such as a folder it can't
// open), so the number is known only if it printed nothing to stderr. `ownTurn` waits for a turn that parses no other.
// Last, whether its place check found the top of a work tree (`path` is where its files are).
// `repo` is the log's own common Git folder (from commonFolder), or null.
// `status` describes whatever repo Git finds from this folder, and runs the programs in that repo's config (a filter,
// for one). So two checks come first, here, where no caller can skip them. Neither runs a program: they print paths.
// 1. Its place, which catches a worktree with no .git inside the log's own repo (Git reads the repo around it). The
//    first line is Git's own "true" or "false". Git prints the prefix as it is, so it's last: one that isn't empty ends
//    in "/" and a newline, never two newlines, whatever the folders are called. So these three answers can only mean
//    that the prefix is empty, and that Git opened a repo with this folder at its top (or in one of the last two
//    layouts). A bare repo, and one with core.bare=true, print the last two as well: `status` fails there, so it's null.
// 2. Whose it is, which catches another repo: one around it, in its place or in its own files, or one that its .git or
//    commondir leads to. Its common Git folder must be the log's own, in exactly the same text.
// Known limits. Both paths are Git's own text: if the repo's folder, or one above it, was renamed only in letter case
// or Unicode form after the worktree was made, they differ, so the worktree is unknown until the folder is renamed
// back. So is one whose .git or commondir spells the same folder another way (such as through /System/Volumes/Data):
// written by hand, or by `git --git-dir=<another spelling>/.git worktree add`. A linked worktree with its own
// core.worktree elsewhere is unknown too: it can't be told from a broken one. Asking Git again inside the folder it
// named wouldn't be safe: a Git folder anywhere whose own commondir names this repo's would give this repo's answer.
// Neither check catches a mix-up inside the log's own repo. A .git, a link or a commondir that leads to another of its
// worktrees, to its main Git folder or to any Git folder whose commondir names it gives that one's state; so does a
// broken worktree if the repo's core.worktree is this very folder. No config from that Git folder is used then, unless
// the repo has extensions.worktreeConfig: `status` then also runs programs from that Git folder's config.worktree. The
// worktree's own files can be such a folder (HEAD, commondir, config.worktree and index, with .git gone); READ's
// safe.bareRepository stops that one, but not in a folder called .git, or under .git/modules or .git/worktrees.
// `status` also runs Git in each checked-out submodule (any repo at a gitlink), with that repo's own config, filters
// included. safe.bareRepository doesn't stop that, and a plain `git status` does the same.
// The commands aren't one, so a swap after the checks isn't caught. And if the log itself is opened where Git reads
// another repo, both answers are that repo's: for example inside a committed Git folder; in a work tree whose .git
// names another repo, or whose Git folder's path ends in newlines or carriage returns (which Git drops from a .git
// file); in a repo whose main .git has a commondir naming another; or where .git is gone, inside another repo. A
// committed Git folder whose commondir is ../.git leads to the log's own repo instead, and with
// extensions.worktreeConfig its filter could run there: safe.bareRepository refuses that folder.
async function worktreeState(git, path, repo, ownTurn) {
  if (repo === null) return [path, null, null, null]; // unknown: there's nothing to compare it with
  let answer, top;
  try {
    const { code, stdout, stderr } = await git(["-C", path, "rev-parse", "--is-inside-work-tree", "--git-dir", "--show-prefix"]);
    top = stdout.startsWith("true\n") && stdout.endsWith("\n\n"); // the top of a work tree, wherever its Git folder is
    const known = top
      || stdout === "false\n.\n\n" // a Git folder whose files are elsewhere: Git lists a submodule's main checkout as one
      || stdout === "false\n.git\n\n"; // .git is here, but core.worktree says its files are elsewhere
    if (code !== 0 || stderr !== "" || !known) return [path, null, null, null]; // unknown
    const common = commonFolder(await git(["-C", path, "rev-parse", "--path-format=absolute", "--git-common-dir"]));
    if (common !== repo) return [path, null, null, null]; // unknown, or another repo's
    answer = await git(["-C", path, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]);
  } catch { return [path, null, null, null]; } // unknown
  if (typeof answer?.stdout !== "string") return [path, null, null, null]; // unknown: there's nothing to parse
  await ownTurn();
  const { code, stdout, stderr } = answer;
  const whole = isWhole(stdout) && stdout.endsWith("\0");
  const rows = stdout.slice(0, stdout.lastIndexOf("\0", whole ? stdout.length : STATUS_START - 1) + 1); // each row ends with a NUL
  if (!rows.startsWith("# branch.oid ")) return [path, null, null, null]; // unknown: Git always puts this first
  const { oid, branch, changed, fresh, conflicts } = parseStatus(rows);
  return [path, oid, branch, code === 0 && stderr === "" && whole ? changed + fresh + conflicts : null, top];
}

// The common Git folder of the repo the log is open in, or null if it's unknown (a read that's rejected is unknown too).
async function ownRepo(git) {
  try {
    return commonFolder(await git(["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  } catch { return null; } // unknown
}

// Text that changes when the log would: the refs, whether the repo is shallow (so when its other commits arrive, but not
// when only some of them do), and each worktree's HEAD, branch and number of changed files, as worktreeState gives
// them. Each of `worktrees` is `{ path, bare, prunable, unsure }`: bare and prunable ones are left out, and an unsure one
// is unknown without being read. A worktree that isn't this repo's is unknown (nulls), and a submodule is a repo of its
// own. Every one is unknown if this repo's own common Git folder can't be read: no worktree is read then, and it isn't
// asked for if there's none to read. It rejects when the refs, or whether it's shallow, can't be read: that's unknown,
// not a change. It never looks at the objects in .git, so a conflict check can't change it. `pause` is the same as
// readLog's. There's one for each status, and only one at a time, so two are never parsed in the same turn.
async function readStates(given, worktrees, pause) {
  const git = asStored(given);
  let turn = Promise.resolve();
  const ownTurn = () => (turn = turn.then(() => pause()));
  const listed = worktrees.filter(({ bare, prunable }) => !bare && !prunable);
  const [refs, shallow, repo] = await allEnded([ // all three before any worktree, so at most AT_ONCE commands run at once
    askLines(git, ["for-each-ref", "--format=%(objectname) %(refname) %(symref)", "refs/heads", "refs/remotes", "refs/tags"]),
    askLines(git, ["rev-parse", "--is-shallow-repository"]),
    listed.some(({ unsure }) => !unsure) ? ownRepo(git) : null,
  ]);
  const states = await fewAtATime(listed, ({ path, unsure }) => worktreeState(git, path, unsure ? null : repo, ownTurn));
  return { print: JSON.stringify([[refs, shallow], ...states.map((state) => state.slice(0, 4))]), states }; // top changes only with the layout or config
}
export const fingerprint = async (given, worktrees, pause) => (await readStates(given, worktrees, pause)).print;

// `git worktree list --porcelain -z` -> each record's path, and whether it's bare or prunable. Each field ends in a NUL,
// and each record in an empty field. A field is never empty, and only a record's first is its path, so nothing in a path
// or a lock reason can make a field or a record. It throws unless each record is a path, then `bare` or a full HEAD.
function parseList(out) {
  if (!out.endsWith("\0\0")) throw new Error("Git's list of worktrees stopped early");
  return out.slice(0, -2).split("\0\0").map((record) => {
    const [first, second = "", ...rest] = record.split("\0");
    const head = second === "bare" || (second.startsWith("HEAD ") && FULL_ID.test(second.slice(5)));
    if (!first.startsWith("worktree ") || !head || rest.some((field) => field === "" || field.startsWith("worktree "))) throw new Error("Git's list of worktrees didn't make sense");
    return { path: first.slice(9), bare: second === "bare", prunable: rest.some((field) => field.startsWith("prunable ")) };
  });
}

const NO_BRANCH = new Set(["(unknown)", "(null)"]); // what status says when HEAD isn't a branch it can name

// A worktree as worktreeState left it. It's known only if its status was whole and had a full ID or none: else every
// field but its path is null, so it has no label, uncommitted row or count, and its HEAD never goes to readLog.
function asWorktree([path, oid, branch, files, top]) {
  if (files === null || (oid !== null && !FULL_ID.test(oid))) return { path, ref: null, head: null, files: null };
  return { path, ref: branch === null || NO_BRANCH.has(branch) ? null : `refs/heads/${branch}`, head: oid, files, ...(top ? {} : { elsewhere: true }) };
}

// The repo's worktrees, from its own list, each read through its own folder. `print` is fingerprint's text for them:
// compare it with an older one to know if the log would change, and never parse it. Each worktree is
// `{ path, ref, head, files }`, in the list's order. `ref` is the full branch name, or null when detached or when status
// can't name the branch ("(unknown)" or "(null)"); `head` is null when there's no commit yet; `files` is how many
// changed. All three come from the worktree's own status, never from the list, which can describe another repo. A
// worktree that fails a check has all three null. So does one whose path is empty or relative (Git would read the log's
// own folder), or listed twice. `path` is Git's listed path: for a submodule, or with core.worktree, it isn't where the
// files are, and a known one then has `elsewhere: true`. Bare and prunable worktrees are left out. It rejects if Git
// can't list the worktrees (one linked worktree with a missing or empty commondir is enough, and -z needs Git 2.36), if
// the list isn't whole or a record is broken, if the refs or whether the repo is shallow can't be read, or if a pause
// rejects. `pause` is readLog's. Never run it at the same time as readLog.
export async function look(given, pause) {
  const records = parseList(await ask(asStored(given), ["worktree", "list", "--porcelain", "-z"]));
  const counts = new Map();
  for (const { path, bare, prunable } of records) if (!bare && !prunable) counts.set(path, (counts.get(path) ?? 0) + 1);
  const worktrees = [...counts].map(([path, count]) => ({ path, unsure: count > 1 || !path.startsWith("/") }));
  const { print, states } = await readStates(given, worktrees, pause);
  return { print, worktrees: states.map(asWorktree) };
}
