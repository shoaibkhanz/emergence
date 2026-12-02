// A picked commit's details in the Git log: its message, the branches that have it, and its changes, each as a view
// (against each parent, Git's own view of a merge's conflicts, or the working tree). The reads take
// `git(args) -> Promise<{ code, stdout, stderr }>`, with READ put in front by the caller, and only ever read.
// What a commit is, its message and its diffs never change; the branches that have it do.
import { PREFIXES, SAFE_DIFF, SAFE_LINES, complete, firstLine } from "./changes-lib.js";
import { parseStatus } from "./git-read.js";
import { parseDiff } from "./lib.js";
import { FULL_ID } from "./log-lib.js";

const STORED = ["--no-replace-objects"]; // what's really in the repo, as the log's rows show
const NAMES = 6; // branches named
const MAX_TEXT = 2000000; // characters of a diff that are drawn

const checked = (oid) => {
  if (typeof oid !== "string" || !FULL_ID.test(oid)) throw new Error(`${JSON.stringify(oid)} isn't a commit's full ID`);
  return oid;
};
const failure = ({ code, stderr }) => new Error(firstLine(stderr, `Git stopped with code ${code}`));
async function ask(git, args) {
  const answer = await git(args);
  if (answer.code !== 0) throw failure(answer);
  if (!complete(answer.stdout)) throw new Error("That's too much for Git to show at once");
  return answer.stdout;
}

// `show` doesn't run gpg (log.showSignature) or put its text in what it prints.
const showArgs = (more, oid) => [...STORED, ...SAFE_LINES, "show", "--no-show-signature", ...SAFE_DIFF, ...PREFIXES, "--format=", ...more, oid];
const diffArgs = (...revs) => [...STORED, ...SAFE_LINES, "diff", ...SAFE_DIFF, ...PREFIXES, ...revs, "--"];

// Its whole message, without the blank lines Git puts after it.
export async function commitMessage(git, oid) {
  const text = await ask(git, [...STORED, "show", "-s", "--no-show-signature", ...SAFE_DIFF, "--encoding=UTF-8", "--format=%B", checked(oid)]);
  return text.replace(/\n+$/, "");
}

// The local and remote branches that have it, in Git's order (local first): the first six names, and how many more.
export async function holding(git, oid) {
  const lines = (await ask(git, [...STORED, "for-each-ref", "--format=%(refname)%00%(symref)", `--contains=${checked(oid)}`, "refs/heads", "refs/remotes"])).split("\n");
  if (lines.pop() !== "") throw new Error("Git's answer stopped early");
  const names = lines.flatMap((line) => { const [ref, symref] = line.split("\0"); return symref ? [] : [ref.replace(/^refs\/(heads|remotes)\//, "")]; });
  return { names: names.slice(0, NAMES), more: Math.max(0, names.length - NAMES) };
}

// What can be shown of a commit ({ oid, parents }, from the log's row): a view against each parent, or against nothing
// for a first commit. A merge of two whose result isn't what Git would make by itself (its conflicts were resolved, or it
// was changed by hand) has "Conflicts" first: Git's own --remerge-diff. A Git without it (before 2.36) exits 128 or
// 129, and then there are only the parents. Git has no such view for a merge of three or more, so it isn't asked.
export async function views(git, { oid, parents }) {
  checked(oid);
  parents.forEach(checked);
  if (!parents.length) return [{ id: "parent", name: "Changes", args: showArgs(["--root"], oid) }];
  const own = parents.map((parent, i) => ({ id: "parent", name: parents.length === 1 ? "Changes" : `Parent ${i + 1} · ${parent.slice(0, 7)}`, args: diffArgs(parent, oid) }));
  if (parents.length !== 2) return own;
  const args = showArgs(["--remerge-diff"], oid), answer = await git(args);
  if (answer.code === 128 || answer.code === 129) return own;
  if (answer.code !== 0) throw failure(answer);
  return answer.stdout.trim() ? [{ id: "conflicts", name: "Conflicts", args }, ...own] : own;
}

// The working tree against the commit. It's read only when the person asks for it.
export const compare = (oid) => ({ id: "work", name: "Working tree", args: diffArgs(checked(oid)) });

// A view's files, as parseDiff gives them ({ files, note }), or what to say instead ({ say }). note: what the working
// tree's view leaves out.
export async function loadView(git, { id, args }) {
  const note = id === "work" && parseStatus(await ask(git, [...STORED, "status", "--porcelain=v2", "-z", "--untracked-files=normal"])).fresh ? "New files aren't compared" : null;
  const answer = await git(args);
  if (answer.code !== 0) throw failure(answer);
  if (!complete(answer.stdout) || answer.stdout.length > MAX_TEXT) return { say: "Too large to preview" };
  const files = parseDiff(answer.stdout);
  return files.length ? { files, note } : { say: id === "work" ? "The working tree is the same as this commit" : "No changes" };
}
