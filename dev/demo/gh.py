#!/usr/bin/env python3
"""The demo's `gh`: the one made-up pull request, from the demo repo itself. It never reaches the network."""
import json
import subprocess
import sys

HOST = "github.example"  # made up: PR review wants an https address with a host, owner and name
BRANCH = "feat/checkout"


def git(*a):
    return subprocess.run(["git", *a], capture_output=True, text=True).stdout


def without_target(args):
    """The arguments without `-R <host/owner/name>` and `--hostname <host>`, wherever they are: the demo has one project."""
    rest, i = [], 0
    while i < len(args):
        if args[i] in ("-R", "--hostname") and i + 1 < len(args):
            i += 2
        else:
            rest.append(args[i])
            i += 1
    return rest


A = without_target(sys.argv[1:])


def out(v):
    print(json.dumps(v))
    sys.exit(0)


name = git("remote", "get-url", "origin").strip().rstrip("/").split("/")[-1].removesuffix(".git")
head = git("rev-parse", BRANCH).strip()
who = lambda n: {"login": n}


def merge_of(oid):
    """The merge on main that brought in this commit: the one with it as a later parent."""
    return next((l.split()[0] for l in git("log", "--merges", "--format=%H %P", "main").splitlines() if oid in l.split()[2:]), "")


# 40 is from a fork: its branch has the name of a worktree here (whose agent mustn't show on it), and its head isn't here.
# Its number is below 42's, so the Agents graph, which takes the newest PR of a branch's name, still shows 42.
FORK, FORK_HEAD = 40, "f0e1d2c3b4a5968778695a4b3c2d1e0f12345678"
rows = [(42, "Validate the delivery address", "OPEN", BRANCH, "maya", 18, 2, "2026-11-29T00:50:00Z"),
        (41, "Round tax once, on the basket", "OPEN", "fix/tax-rounding", "sam", 24, 9, "2026-11-28T17:20:00Z"),
        (FORK, "Let guests check out without an account", "OPEN", BRANCH, "dana", 31, 4, "2026-11-28T09:40:00Z"),
        (39, "Remember the basket for 30 days", "MERGED", "feat/basket", "maya", 61, 12, "2026-11-27T11:05:00Z")] if name == "acme-shop" else []
prs = [{"number": n, "title": t, "state": s, "isDraft": False, "author": who(a), "additions": add, "deletions": rm, "updatedAt": at,
        "headRefName": b, "baseRefName": "main", "isCrossRepository": n == FORK, "url": "", "reviewDecision": "",
        "headRefOid": FORK_HEAD if n == FORK else git("rev-parse", "--verify", "-q", b).strip() or "0" * 40,
        **({"mergeCommit": {"oid": merge_of(git("rev-parse", "--verify", "-q", b).strip())}} if s == "MERGED" else {})}
       for n, t, s, b, a, add, rm, at in rows]


def thread(n, line, talk):
    return {"id": f"t{n}", "isResolved": False, "isOutdated": False, "path": "src/checkout/address.ts", "line": line, "startLine": None,
            "originalLine": line, "originalStartLine": None, "diffSide": "RIGHT", "comments": {"nodes": [
                {"id": f"c{n}{i}", "databaseId": n * 10 + i, "body": b, "author": who(a), "createdAt": at, "viewerCanDelete": False,
                 "viewerCanUpdate": False, "diffHunk": "", "originalCommit": {"oid": head}} for i, (a, b, at) in enumerate(talk)]}}


tag = lambda t, b: f"![{t}](https://img.shields.io/badge/{t}-blue)\n{b}"  # as pr-review lib.js tagBody writes it
if A[:2] == ["repo", "view"]:
    out({"nameWithOwner": f"acme/{name}", "url": f"https://{HOST}/acme/{name}", "defaultBranchRef": {"name": "main"}})
if A[:2] == ["pr", "list"]:
    want = A[A.index("--state") + 1]
    out([p for p in prs if want == "all" or (want == "open") == (p["state"] == "OPEN")])
if A[:2] == ["pr", "diff"]:
    print(git("diff", f"main...{BRANCH}"), end="")
    sys.exit(0)
if A[:2] == ["pr", "view"]:
    if A[-1] == "commits":
        out({"commits": [{"oid": l.split("\t")[0], "messageHeadline": l.split("\t")[1], "authors": [who("maya")], "committedDate": l.split("\t")[2]}
                         for l in git("log", "--reverse", "--format=%H%x09%s%x09%cI", f"main..{BRANCH}").splitlines()]})
    p = next(p for p in prs if str(p["number"]) == A[2])
    if A[-1] == "headRefOid,mergeable,statusCheckRollup":  # checks and conflicts: 40's running; 42's passed; 41's failed, and it conflicts with main
        ok = p["number"] != 41
        run = {"status": "IN_PROGRESS", "conclusion": None} if p["number"] == FORK else {"status": "COMPLETED", "conclusion": "SUCCESS" if ok else "FAILURE"}
        out({"headRefOid": p["headRefOid"], "mergeable": "MERGEABLE" if ok else "CONFLICTING", "statusCheckRollup": [{"__typename": "CheckRun", **run}]})
    out(p)
asked = next((p for p in prs if f"number={p['number']}" in A), None)  # whose threads; only 42 (at `head`) has any
if A[:2] == ["api", "graphql"] and asked and asked["headRefOid"] != head:
    out({"data": {"repository": {"pullRequest": {"headRefOid": asked["headRefOid"], "body": asked["title"] + ".", "createdAt": asked["updatedAt"],
                                                  "author": asked["author"], "comments": {"nodes": []}, "reviews": {"nodes": []}, "reviewThreads": {"nodes": []}}}}})
if A[:2] == ["api", "graphql"]:
    out({"data": {"repository": {"pullRequest": {
        "headRefOid": head, "body": "An address now needs a first line and a valid postcode before payment.", "createdAt": "2026-11-28T16:00:00Z",
        "author": who("maya"), "comments": {"nodes": []}, "reviews": {"nodes": []}, "reviewThreads": {"nodes": [
            thread(1, 6, [("sam", tag("question", "Should this accept a postcode without the space, like `SW1A1AA`?"), "2026-11-28T18:10:00Z"),
                          ("maya", "Yes, the space is optional. I'll add a test for it.", "2026-11-28T18:22:00Z")]),
            thread(2, 13, [("sam", tag("nit", "`trim()` once at the top, and both checks can use it."), "2026-11-28T18:14:00Z")])]}}}}})
if A[0] == "api" and "/contents/" in A[-1]:
    path, ref = A[-1].split("/contents/")[1].split("?ref=")
    print(git("show", f"{ref}:{path}"), end="")
    sys.exit(0)
print("gh: not in the demo", file=sys.stderr)
sys.exit(1)
