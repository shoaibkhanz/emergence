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

// $1 the repo's name, $2 its refs', $3 1 for the lowercased copy, then Git's command. The file is <temp>/emergence-commits
// /<repo>-<refs>.log: kept while it's there, else written to a .tmp and moved in; the repo's other files are removed.
// It prints the file's path.
const BUILD = `d="\${TMPDIR:-/tmp}/emergence-commits"; mkdir -p "$d" || exit 1
f="$d/$1-$2.log"; low=$3; repo=$1; shift 3
if [ ! -s "$f" ]; then "$@" > "$f.tmp" || { rm -f "$f.tmp"; exit 1; }; mv "$f.tmp" "$f" || exit 1; fi
if [ "$low" = 1 ] && [ ! -s "$f.lower" ]; then
  LC_ALL=C tr 'A-Z' 'a-z' < "$f" | paste -d "$(printf '\\037')" "$f" - > "$f.lower.tmp" && mv "$f.lower.tmp" "$f.lower" || exit 1
fi
for o in "$d/$repo"-*; do case "$o" in "$f"|"$f.lower") ;; *) rm -f "$o" ;; esac; done
printf '%s\\n' "$f"`;

// { top, head (HEAD has a commit), heads (worktrees' full IDs), fzf (its path or null) } -> { file } | { error }
export async function buildIndex(run, { top, head, heads, fzf }) {
  const go = safe(run);
  const refs = await go("git", [...READ, "for-each-ref", "--format=%(objectname)"]);
  if (refs.code !== 0) return { error: lastWord(refs, "Couldn't read the branches") };
  const revs = ["--branches", "--remotes", "--tags", "--end-of-options", ...(head ? ["HEAD"] : []), ...heads, "--"]; // the Git log's (log-format.js logArgs)
  const git = ["git", ...READ, "--no-replace-objects", "log", "--topo-order", "--encoding=UTF-8", `--format=${FORMAT}`, ...revs];
  const r = await go("sh", ["-c", BUILD, "_", hash(top), hash(`${refs.stdout}${head ? "HEAD" : ""}${heads.join(" ")}`), fzf ? "0" : "1", ...git]);
  const file = r.code === 0 ? r.stdout.trim().split("\n").at(-1) : "";
  return file ? { file } : { error: lastWord(r, "Couldn't read older commits") };
}

const FZF = `"$5" --filter "$1" -i --delimiter "$3" --nth 4.. < "$2" | head -n "$4"`;
// $1 the file, $2 how many lines, then a pattern a word: the first reads the lowercased copy, each next one narrows it.
const GREP = `f=$1; n=$2; shift 2
narrow() { if [ $# -eq 0 ]; then cat; else p=$1; shift; LC_ALL=C /usr/bin/grep -E -- "$p" | narrow "$@"; fi; }
p=$1; shift
LC_ALL=C /usr/bin/grep -E -- "$p" "$f.lower" | narrow "$@" | head -n "$n"`;
// A typed word (letters and digits only, wordsOf) -> grep's pattern for lines it may fit: its letters in order inside
// one word from the word's start, or the word anywhere. Lines with more are dropped by fuzzyHit.
const SEP = "[[:space:][:punct:][:cntrl:]]", IN = "[^[:space:][:punct:][:cntrl:]]*";
const patternOf = (w) => `(^|${SEP})${[...w].join(IN)}|${w}`;

// A line of the file, or of its lowercased copy (the original, a US, then it lowercased) -> a commit, lit not yet set.
function commitOf(text, lowered) {
  const parts = text.split(US), own = lowered ? parts.slice(0, parts.length / 2) : parts;
  const [oid, author, at] = own;
  return own.length >= FIELDS && FULL_ID.test(oid) ? { oid, author, at, subject: own.slice(FIELDS - 1).join(US), refs: [] } : null;
}

// { file, fzf, typed, recent: Set of the newest list's IDs } -> { commits: up to OLDER, best rank first, then newest } | { error }
export async function searchOlder(run, { file, fzf, typed, recent }) {
  const words = wordsOf(typed);
  if (!words.length) return { commits: [] };
  const r = await safe(run)("sh", fzf ? ["-c", FZF, "_", words.join(" "), file, US, String(CANDIDATES), fzf] : ["-c", GREP, "_", file, String(CANDIDATES), ...words.map(patternOf)]);
  const lines = r.stdout.split("\n").filter(Boolean);
  if (!lines.length && (r.code > 1 || (r.stderr ?? "").trim())) return { error: lastWord(r, "Couldn't search older commits") };
  const hits = [];
  for (const text of lines) {
    const c = commitOf(text, !fzf), hit = c && !recent.has(c.oid) ? fuzzyHit(c.subject, typed) : null;
    if (hit) hits.push({ c: { ...c, lit: hit.lit }, tier: hit.tier, ms: Date.parse(c.at) || 0 });
  }
  hits.sort((a, b) => a.tier - b.tier || b.ms - a.ms || (a.c.oid < b.c.oid ? -1 : 1));
  return { commits: hits.slice(0, OLDER).map((h) => h.c) };
}

// 4 to 64 hex digits -> that commit, of any age, or null. Anything else asks Git nothing.
export async function findById(run, typed) {
  const text = typed.trim().toLowerCase();
  if (!/^[0-9a-f]{4,64}$/.test(text)) return null;
  const go = safe(run);
  const id = await go("git", [...READ, "rev-parse", "--verify", "-q", "--end-of-options", `${text}^{commit}`]);
  const oid = id.code === 0 ? id.stdout.trim() : "";
  if (!FULL_ID.test(oid)) return null;
  const one = await go("git", [...READ, "--no-replace-objects", "log", "-1", `--format=${FORMAT}`, "--end-of-options", oid]);
  const c = one.code === 0 ? commitOf(one.stdout.replace(/\n$/, ""), false) : null;
  return c && { ...c, lit: [] };
}
