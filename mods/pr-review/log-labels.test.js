// The Git log's labels (labelsOf in log-lib.js): which a row has, in what order, and what each says. One table.
import { test, expect } from "bun:test";
import { labelsOf } from "./log-lib.js";

const ID = (n) => n.toString(16).padStart(40, "0");
const A = ID(10), B = ID(11);
const row = (refs = [], oid = A) => ({ oid, parents: [B], refs, subject: "s" });
const branch = (name) => ({ kind: "branch", name }), remote = (name) => ({ kind: "remote", name }), tag = (name) => ({ kind: "tag", name });
const tree = (path, ref, head = A, more) => ({ path, ref, head, files: 0, ...more });
const NOT_PUSHED = { icon: "arrow-up", text: "Not pushed", strong: false, state: null, title: "No remote branch known here has this commit." };
const L = (icon, text, title, more) => ({ icon, text, strong: false, state: null, title, ...more });
const MAIN = L("folder-git-2", "main", ["main", "Checked out in /r/shop"], { strong: true });
const LONG = `x${"y".repeat(300)}\n${String.fromCharCode(0x2028)}\x00`;

const CASES = {
  "nothing: no labels": [row(), {}, []],
  "HEAD alone gives none: its worktree's own label says where it is": [row([{ kind: "head", name: "HEAD" }]), {}, []],
  "a branch checked out, by its full ref, with the agent's state": [row([branch("main")]), { worktrees: [tree("/r/shop", "refs/heads/main", A, { state: "working" })] },
    [{ ...MAIN, state: "working" }]],
  "a checked-out branch with no state has no mark, never idle": [row([branch("main")]), { worktrees: [tree("/r/shop", "refs/heads/main")] }, [MAIN]],
  "a branch whose short name matches but whose full ref doesn't is a plain branch": [row([branch("main")]), { worktrees: [tree("/r/shop", "refs/heads/refs/heads/main")] },
    [L("git-branch", "main", "refs/heads/main")]],
  "a remote and a tag": [row([remote("origin/main"), tag("v1")]), {}, [L("cloud", "origin/main", "refs/remotes/origin/main"), L("tag", "v1", "refs/tags/v1")]],
  "a detached worktree on this commit, by its whole ID": [row(), { worktrees: [tree("/r/shop-2", null, A, { state: "blocked" })] },
    [L("folder-git-2", "shop-2", ["/r/shop-2", "Detached HEAD"], { strong: true, state: "blocked" })]],
  "a detached worktree on the start of this ID isn't on it": [row(), { worktrees: [tree("/r/shop-2", null, A.slice(0, 12))] }, []],
  "an unknown worktree has no label": [row(), { worktrees: [{ path: "/r/x", ref: null, head: null, files: null }] }, []],
  "two worktrees on one commit both keep theirs, worktrees first": [row([tag("v1"), branch("feat"), branch("main")]),
    { worktrees: [tree("/r/shop", "refs/heads/main"), tree("/r/feat", "refs/heads/feat", A, { state: "done" })] },
    [L("folder-git-2", "feat", ["feat", "Checked out in /r/feat"], { strong: true, state: "done" }), MAIN, L("tag", "v1", "refs/tags/v1")]],
  "an open PR at this commit, by its whole ID": [row(), { prs: [{ number: 7, oid: A }] }, [L("git-pull-request", "#7", "Pull request #7")]],
  "a PR at the start of this ID, or another commit, isn't here": [row(), { prs: [{ number: 7, oid: A.slice(0, 7) }, { number: 8, oid: B }], merged: [{ number: 9, oid: A.slice(0, 7) }] }, []],
  "a merge commit's PR number appears once, though its branch is open there too": [row(), { prs: [{ number: 7, oid: A }], merged: [{ number: 7, oid: A }] },
    [L("git-merge", "#7", "Merged as pull request #7")]],
  "not pushed, by the whole ID": [row(), { unpushed: new Set([A]) }, [NOT_PUSHED]],
  "a commit that isn't listed as not pushed says nothing, never that it's pushed": [row(), { unpushed: new Set([A.slice(0, 7), B]) }, []],
  "three: all shown": [row([branch("a"), branch("b"), tag("c")]), {}, [L("git-branch", "a", "refs/heads/a"), L("git-branch", "b", "refs/heads/b"), L("tag", "c", "refs/tags/c")]],
  "four: three, then +1 with the rest in its tooltip": [row([branch("a"), branch("b"), remote("o/c")]), { unpushed: new Set([A]) },
    [L("git-branch", "a", "refs/heads/a"), L("git-branch", "b", "refs/heads/b"), L("cloud", "o/c", "refs/remotes/o/c"), L(null, "+1", ["Not pushed"])]],
  "long and odd names stay exactly as they are: the view cuts them": [row([branch(LONG)]), {}, [L("git-branch", LONG, `refs/heads/${LONG}`)]],
  "an uncommitted row has its worktree's label and state": [{ uncommitted: true, oid: "wip:/r/feat", parents: [A], path: "/r/feat", files: 2 },
    { worktrees: [tree("/r/shop", "refs/heads/main"), tree("/r/feat", "refs/heads/feat", A, { state: "working", files: 2 })], unpushed: new Set([A]) },
    [L("folder-git-2", "feat", ["feat", "Checked out in /r/feat"], { strong: true, state: "working" })]],
  "a detached one's is its folder's name": [{ uncommitted: true, oid: "wip:/r/x/", parents: [A], path: "/r/x/", files: 1 }, { worktrees: [tree("/r/x/", null)] },
    [L("folder-git-2", "x", ["/r/x/", "Detached HEAD"], { strong: true })]],
};

test.each(Object.keys(CASES))("labelsOf: %s", (name) => {
  const [r, given, want] = CASES[name];
  const before = structuredClone([r, given]);
  expect(labelsOf(r, given)).toEqual(want);
  expect([r, given]).toEqual(before); // nothing it's given changes
});
