// ⌘E's c: past the newest 1,000. Git writes a repo's whole history, one commit a line, to a file in the machine's temp
// folder; fzf when it's there, else /usr/bin/grep on a lowercased copy, finds candidate lines; Jump keeps those whose
// subject fits ⌘E's fuzzy rule (commits.js fuzzyHit) and ranks them by it, then newest, so both list the same commits.
// Every script is a fixed string: what's typed, file names and Git's arguments go in as arguments, never as code.
// `run(cmd, args)` is exec with cwd and machine bound by the caller; a rejected run counts as a failed one.
import { READ } from "./git-read.js";
import { FULL_ID } from "./log-format.js";
import { fuzzyHit, wordsOf } from "./commits.js";

export const OLDER = 200; // older commits listed
export const CANDIDATES = 5000; // lines fzf (its best) or grep (the newest) hand back, before the fuzzy rule ranks them
const US = "\x1f";
export const FORMAT = "%H%x1f%an%x1f%aI%x1f%s"; // the subject last: a US inside it only joins back
const FIELDS = 4;

const lastWord = (r, fallback) => (r.stderr ?? "").trim().split("\n").filter(Boolean).at(-1) || fallback;
const safe = (run) => (cmd, args) => run(cmd, args).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
// FNV-1a, 32 bits, as 8 hex digits: names a repo, and the refs it's at.
const hash = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
};

export async function findFzf(run) {
  const r = await safe(run)("sh", ["-c", "command -v fzf"]);
  const path = r.code === 0 ? r.stdout.trim() : "";
  return path || null;
}

// $1 the repo's name, $2 its refs', $3 1 for the lowercased copy, then Git's command. The file is <temp>/emergence-commits-
// <uid>/<repo>-<refs>.log, in a folder only this user can open (a shared remote /tmp): kept while it's there, else
// each build writes its own temp file and moves it in, so two at once both leave it whole; the repo's other files are
// removed. The lowercased copy's lines are the subject lowercased, a US, then the line. It prints the file's path.
const BUILD = `umask 077; d="\${TMPDIR:-/tmp}/emergence-commits-$(id -u)"; mkdir -p "$d" 2>/dev/null
[ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] || { echo "$d isn't a folder of yours" >&2; exit 1; }
f="$d/$1-$2.log"; low=$3; repo=$1; shift 3
find "$d" -name '.build.*' -mmin +60 -exec rm -f {} + 2>/dev/null
if [ ! -s "$f" ]; then t=$(mktemp "$d/.build.XXXXXX") || exit 1; "$@" > "$t" && mv "$t" "$f" || { rm -f "$t"; exit 1; }; fi
if [ "$low" = 1 ] && [ ! -s "$f.lower" ]; then
  t=$(mktemp "$d/.build.XXXXXX") || exit 1
  LC_ALL=C awk -v u="$(printf '\\037')" '{ s = $0; for (i = 0; i < 3; i++) s = substr(s, index(s, u) + 1); print tolower(s) u $0 }' "$f" > "$t" \\
    && mv "$t" "$f.lower" || { rm -f "$t"; exit 1; }
fi
for o in "$d/$repo"-*; do case "$o" in "$f"|"$f.lower") ;; *) rm -f "$o" ;; esac; done
printf '%s\\n' "$f"`;

// { top, head (HEAD has a commit), heads (worktrees' full IDs), fzf (its path or null) } -> { file } | { error }
export async function buildIndex(run, { top, head, heads, fzf }) {
  const go = safe(run);
  // one file per repo: its worktrees share Git's folder, and the same history
  const common = await go("git", [...READ, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const out = common.code === 0 ? common.stdout.trim() : "";
  const repo = /^\/[^\n]*$/.test(out) ? out : top; // Git before 2.31 echoes the flag: name it after the work tree
  // the fingerprint: only what the log walks, the same from every worktree (not one's bisect refs, or its HEAD)
  const refs = await go("git", [...READ, "for-each-ref", "--format=%(objectname)", "refs/heads", "refs/remotes", "refs/tags"]);
  if (refs.code !== 0) return { error: lastWord(refs, "Couldn't read the branches") };
  const revs = ["--branches", "--remotes", "--tags", "--end-of-options", ...(head ? ["HEAD"] : []), ...heads, "--"]; // the Git log's (log-format.js logArgs)
  const git = ["git", ...READ, "--no-replace-objects", "log", "--topo-order", "--encoding=UTF-8", `--format=${FORMAT}`, ...revs];
  const r = await go("sh", ["-c", BUILD, "_", hash(repo), hash(`${refs.stdout}${heads.join(" ")}`), fzf ? "0" : "1", ...git]);
  const file = r.code === 0 ? r.stdout.trim().split("\n").at(-1) : "";
  return file ? { file } : { error: lastWord(r, "Couldn't read older commits") };
}

// Each pattern narrows the lines in turn, so both engines hand back the same lines: those whose subject may fit.
const NARROW = `narrow() { if [ $# -eq 0 ]; then cat; else p=$1; shift; LC_ALL=C /usr/bin/grep -E $i -- "$p" | narrow "$@"; fi; }`;
// $1 the words, $2 the file, $3 US, $4 how many lines, $5 fzf, then a pattern a word. fzf (none of the user's
// defaults) finds lines whose subject has the letters in order, its best first; the patterns keep those in one word.
const FZF = `${NARROW}
q=$1; f=$2; u=$3; n=$4; z=$5; i=-i; shift 5
FZF_DEFAULT_OPTS= FZF_DEFAULT_OPTS_FILE= "$z" --filter "$q" -i --delimiter "$u" --nth 4.. < "$f" | narrow "$@" | head -n "$n"`;
// $1 the file, $2 how many lines, then a pattern a word, read from the lowercased copy, newest first.
const GREP = `${NARROW}
f=$1; n=$2; i=; shift 2
narrow "$@" < "$f.lower" | head -n "$n"`;
// A typed word (letters and digits only, wordsOf), and what comes before the subject (^, or ^ then 3 fields) -> grep's
// pattern for a subject it may fit: its letters in order inside one word from the word's start, or the word inside one.
// Neither reaches past the subject's first US. Lines with more are dropped by fuzzyHit.
const SEP = "[[:space:][:punct:]]", IN = "[^[:space:][:punct:][:cntrl:]]*", OUT = `[^${US}]*`;
// A non-ASCII letter with a capital is either one ((ä|Ä), byte by byte): neither engine lowercases past ASCII.
const either = (c) => (c > "\x7f" && c.toUpperCase() !== c ? `(${c}|${c.toUpperCase()})` : c);
const patternOf = (w, lead) => {
  const letters = [...w].map(either);
  return `${lead}(${OUT}${SEP})?${letters.join(IN)}|${lead}${OUT}${letters.join("")}`;
};
const LEAD = { lowered: "^", line: `^(${OUT}${US}){3}` };

// A line of the file, or of its lowercased copy (the subject lowercased, a US, then the line) -> a commit, lit not yet
// set. A subject with k USes makes 2k + 5 parts in the copy, its lowercased one the first k + 1.
function commitOf(text, lowered) {
  const parts = text.split(US), own = lowered ? parts.slice((parts.length - 5) / 2 + 1) : parts;
  const [oid, author, at] = own;
  return own.length >= FIELDS && FULL_ID.test(oid) ? { oid, author, at, subject: own.slice(FIELDS - 1).join(US), refs: [] } : null;
}

// { file, fzf, typed, recent: Set of the newest list's IDs } -> { commits: up to OLDER, best rank first, then newest,
// more: true when CANDIDATES lines came back, so others may fit too } | { error }
export async function searchOlder(run, { file, fzf, typed, recent }) {
  const words = wordsOf(typed);
  if (!words.length) return { commits: [], more: false };
  const r = await safe(run)("sh", fzf
    ? ["-c", FZF, "_", words.join(" "), file, US, String(CANDIDATES), fzf, ...words.map((w) => patternOf(w, LEAD.line))]
    : ["-c", GREP, "_", file, String(CANDIDATES), ...words.map((w) => patternOf(w, LEAD.lowered))]);
  const lines = r.stdout.split("\n").filter(Boolean);
  if (!lines.length && (r.code > 1 || (r.stderr ?? "").trim())) return { error: lastWord(r, "Couldn't search older commits") };
  const hits = [];
  for (const text of lines) {
    const c = commitOf(text, !fzf), hit = c && !recent.has(c.oid) ? fuzzyHit(c.subject, typed) : null;
    if (hit) hits.push({ c: { ...c, lit: hit.lit }, tier: hit.tier, ms: Date.parse(c.at) || 0 });
  }
  hits.sort((a, b) => a.tier - b.tier || b.ms - a.ms || (a.c.oid < b.c.oid ? -1 : 1));
  return { commits: hits.slice(0, OLDER).map((h) => h.c), more: lines.length >= CANDIDATES };
}

// 4 to 64 hex digits -> that commit, of any age, or null. Anything else asks Git nothing.
export async function findById(run, typed) {
  const text = typed.trim().toLowerCase();
  if (!/^[0-9a-f]{4,64}$/.test(text)) return null;
  const go = safe(run);
  const id = await go("git", [...READ, "rev-parse", "--verify", "-q", "--end-of-options", `${text}^{commit}`]);
  const oid = id.code === 0 ? id.stdout.trim() : "";
  if (!FULL_ID.test(oid) || !oid.startsWith(text)) return null; // a branch named "face" isn't an ID match
  const one = await go("git", [...READ, "--no-replace-objects", "log", "-1", `--format=${FORMAT}`, "--end-of-options", oid]);
  const c = one.code === 0 ? commitOf(one.stdout.replace(/\n$/, ""), false) : null;
  return c && { ...c, lit: [] };
}
