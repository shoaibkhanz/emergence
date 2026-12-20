#!/usr/bin/env python3
"""Did the pull requests your agents opened pass their checks the first time CI answered? For the Usage panel.

    python3 ci.py   ->   {"prs": [{"h", "id", "url", "ci", "failed": [check names]}], "error": why GitHub couldn't be asked, or null}

ci: "passed" / "failed" (the first answer), "waiting" (checks still going), "none" (CI gave no answer), "old" (GitHub
drops checks after about 9 months), "unasked" (gh missing, signed out, offline or refused; asked again later).

Which pull requests: those a session (or its sub-agents) opened with `gh pr create` (scan.py's `prs`), each once. Its
commits: every head it ever had, force-pushed ones too. Only checks that started after the session did count. The rules,
and why, are in docs/implementation-notes.md.

Asks GitHub's GraphQL API through gh, the person's own sign-in: a pull request's number and its checks, never code or
commit messages. Answers are kept in Usage's own ci.json.
"""
from __future__ import annotations

import calendar
import json
import os
import re
import subprocess
import sys
import time

import scan

VERSION = 1
DAY = 86400
SETTLE = 2 * DAY  # an answer is final this long after its checks ended (a re-run can still turn a failure into a pass)
GIVE_UP = 14 * DAY  # no answer, or still waiting, after this: no CI
OLD = 250 * DAY  # GitHub drops checks after about 9 months; this leaves a margin
RETRY = DAY  # a pull request GitHub refused is asked again after this
BEFORE = 3600  # checks count from this long before the pull request was opened: its branch's first push, not another
# pull request's run on a commit the two share
CALLS = 40  # GraphQL calls a run, newest pull requests first
PER_PR = 20  # calls one pull request may take (a busy repo's commit can have 476 checks: 5 pages)
SPARE = 500  # points of the hourly 5,000 left for everything else that uses gh
TIMEOUT = 30
URL = re.compile(r"https://github\.com/([^/\s]+)/([^/\s]+)/pull/(\d+)")

COUNTED = {"push", "pull_request", "merge_group"}  # Actions runs about the change; not triage, reviews or schedules
FAILED = {"FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR"}
VOID = {"CANCELLED", "STALE"}
RUNNING = {"QUEUED", "IN_PROGRESS", "WAITING", "PENDING", "REQUESTED", "EXPECTED"}


class Unreachable(Exception):
    """gh or GitHub can't be asked now: the run stops, and nothing is stored."""


class Refused(Exception):
    """GitHub won't answer about this one pull request (gone, or no access): asked again after RETRY."""


class TooBig(Exception):
    """Too many commits or checks to read within PER_PR calls: never asked again, and never an answer."""


# ---------- which pull requests ----------

def pulls(cache):
    """[{"h", "id", "url", "owner", "name", "n", "since": its session's start (s)}], each pull request once: the oldest
    session's. A sub-agent's are its session's."""
    recs, owners = scan.sessions(cache)
    out, seen = [], set()
    for k, r in sorted(recs.items(), key=lambda kr: (kr[1]["start"], kr[0])):
        owner = owners.get(k) if r["sub"] else k
        if owner not in recs:
            continue
        for p in r.get("prs") or ():
            m = URL.fullmatch(str(p.get("url") or ""))
            if m and m.group(0) not in seen:
                seen.add(m.group(0))
                out.append({"h": owner[0], "id": owner[1], "url": m.group(0), "owner": m.group(1), "name": m.group(2),
                            "n": int(m.group(3)), "since": recs[owner]["start"] / 1000})
    return sorted(out, key=lambda p: p["since"])


# ---------- what CI said ----------

def secs(when):
    return calendar.timegm(time.strptime(when, "%Y-%m-%dT%H:%M:%SZ")) if when else None


def name_of(c):
    return c.get("name") or c.get("context") or "?"


def key_of(c):
    """One check, across the runs of it on a commit: its workflow's (or app's) and its own name. Two workflows' jobs
    that share a name are two checks; a workflow run again is the same one."""
    suite = c.get("checkSuite") or {}
    owner = ((suite.get("workflowRun") or {}).get("workflow") or {}).get("name") or (suite.get("app") or {}).get("slug")
    return owner or c["__typename"], name_of(c)


def outcome(xs):
    """A check's state from all its runs on one commit: passed if any run passed (the code didn't change), else failed
    if any failed, else still going, else the first run's (cancelled, skipped…)."""
    got = [state_of(x) for x in xs]
    for want in ("SUCCESS", *sorted(FAILED), "RUNNING"):
        if want in got:
            return want
    return got[0]


def state_of(c):
    """FAILURE, SUCCESS, CANCELLED…, or RUNNING."""
    if c["__typename"] == "StatusContext":
        return c.get("state") if c.get("state") not in RUNNING else "RUNNING"
    return c.get("conclusion") if c.get("status") == "COMPLETED" else "RUNNING"


def counted(c, since):
    if c["__typename"] == "CheckRun":
        run = (c.get("checkSuite") or {}).get("workflowRun")
        if run is not None and run.get("event") not in COUNTED:
            return False
    start = secs(c.get("startedAt") or c.get("createdAt"))
    return start is None or start >= since


def heads(pr):
    """Every commit the pull request had as its head, with its checks: those it has now and those force-pushes replaced."""
    replaced = [x.get("beforeCommit") for x in pr["timelineItems"]["nodes"]]
    return [c for c in replaced + [x["commit"] for x in pr["commits"]["nodes"]] if c]


def checks(c):
    return (c.get("statusCheckRollup") or {}).get("contexts", {}).get("nodes") or []


def decisive(every, merged):
    """Of each commit's counted checks, those that decide: only the required ones when the repo names some, and, on a
    merged pull request, not one that failed and never passed (the team merged past it: it's advice)."""
    required = any(x.get("isRequired") for _, xs in every for x in xs)
    every = [(c, [x for x in xs if x.get("isRequired") or not required]) for c, xs in every]
    if not merged:
        return every
    passed = {key_of(x) for _, xs in every for x in xs if state_of(x) == "SUCCESS"}
    advice = {key_of(x) for _, xs in every for x in xs if state_of(x) in FAILED} - passed
    return [(c, [x for x in xs if key_of(x) not in advice]) for c, xs in every]


def stopped(every):
    """{commit: when the first of its checks was cancelled} for the commits where the next push cancelled a check that
    finished on another commit: a pass there is unknown, and so is a failure that ended after the cancelling (a summary
    job fails when the jobs under it are cancelled). A failure that ended first is real: a fail-fast matrix cancels the
    rest because of it. Any counted check, required or not: a required summary runs even when the others were cancelled."""
    finished = {}
    for c, xs in every:
        for x in xs:
            if state_of(x) not in VOID | {"RUNNING"}:
                finished.setdefault(key_of(x), set()).add(c["oid"])
    out = {}
    for c, xs in every:
        cut = [ended(x) for x in xs if state_of(x) in VOID and finished.get(key_of(x), set()) - {c["oid"]}]
        if cut:
            out[c["oid"]] = min(cut)
    return out


def ended(x):
    return secs(x.get("completedAt") or x.get("createdAt")) or float("inf")


def verdict(pr, since):
    """{"ci", "failed": names, "end": when the deciding commit's checks ended (s) or None}. The deciding commit is the
    first, by when its checks started, whose checks answered."""
    every = [(c, [x for x in checks(c) if counted(x, since)]) for c in heads(pr)]
    unknown, every = stopped(every), decisive(every, pr.get("state") == "MERGED")
    started = lambda xs: min(secs(x.get("startedAt") or x.get("createdAt")) or float("inf") for x in xs)
    for c, xs in sorted(((c, xs) for c, xs in every if xs), key=lambda cx: started(cx[1])):
        cut = unknown.get(c["oid"], float("inf"))
        xs = [x for x in xs if not (state_of(x) in FAILED and ended(x) > cut)]
        runs = {}
        for x in xs:
            runs.setdefault(key_of(x), []).append(x)
        states = {k: outcome(rs) for k, rs in runs.items()}
        end = max((e for e in (secs(x.get("completedAt") or x.get("createdAt")) for x in xs) if e), default=None)
        if FAILED & set(states.values()):  # failure wins, whatever was cancelled beside it (a fail-fast matrix)
            return {"ci": "failed", "failed": sorted({n for (_, n), st in states.items() if st in FAILED}), "end": end}
        if "RUNNING" in states.values():
            return {"ci": "waiting", "failed": [], "end": None}
        if c["oid"] not in unknown and "SUCCESS" in states.values():
            return {"ci": "passed", "failed": [], "end": end}
    return {"ci": "none", "failed": [], "end": None}


def settled(v, pr, now):
    """Whether the answer can be kept for good."""
    closed = secs(pr.get("closedAt"))
    if v["ci"] == "passed":
        return v["end"] is not None and now - v["end"] > SETTLE
    if v["ci"] == "failed":  # merging past it later would make the check advice
        return closed is not None and now - max(closed, v["end"] or 0) > SETTLE
    if v["ci"] == "none":
        return (closed is not None and now - closed > SETTLE) or now - secs(pr["createdAt"]) > GIVE_UP
    return False


# ---------- asking GitHub ----------

CONTEXTS = ("contexts(first:100%s){totalCount pageInfo{hasNextPage endCursor} nodes{__typename "
            "... on CheckRun{name conclusion status startedAt completedAt isRequired(pullRequestNumber:$p) "
            "checkSuite{app{slug} workflowRun{event workflow{name}}}} "
            "... on StatusContext{context state createdAt isRequired(pullRequestNumber:$p)}}}")
COMMIT = "oid statusCheckRollup{" + CONTEXTS % "" + "}"
PUSHES = "pageInfo{hasNextPage endCursor} nodes{... on HeadRefForcePushedEvent{beforeCommit{" + COMMIT + "}}}"
HEADS = "pageInfo{hasNextPage endCursor} nodes{commit{" + COMMIT + "}}"
LISTS = {"timelineItems": "timelineItems(first:100,after:$after,itemTypes:[HEAD_REF_FORCE_PUSHED_EVENT]){" + PUSHES + "}",
         "commits": "commits(first:100,after:$after){" + HEADS + "}"}
PULL = ("query($o:String!,$n:String!,$p:Int!){rateLimit{remaining} repository(owner:$o,name:$n){pullRequest(number:$p){"
        "createdAt state closedAt "
        "timelineItems(first:100,itemTypes:[HEAD_REF_FORCE_PUSHED_EVENT]){" + PUSHES + "} commits(first:100){" + HEADS + "}}}}")
# The next 100 of a pull request's force pushes or commits, or of a commit's checks.
PAGE = ("query($o:String!,$n:String!,$p:Int!,$after:String!){rateLimit{remaining} repository(owner:$o,name:$n){"
        "pullRequest(number:$p){%s}}}")
MORE = ("query($o:String!,$n:String!,$p:Int!,$oid:GitObjectID!,$after:String!){rateLimit{remaining} "
        "repository(owner:$o,name:$n){object(oid:$oid){... on Commit{statusCheckRollup{" + CONTEXTS % ",after:$after" + "}}}}}")


def trouble(code, out, err):
    """What a failed gh call means: Refused for this pull request, else Unreachable."""
    if code == 127 or "command not found" in err or "executable file not found" in err:
        return Unreachable("gh isn't installed")
    if "gh auth login" in err or "HTTP 401" in err or "authentication" in err.lower():
        return Unreachable("gh isn't signed in to GitHub")
    try:
        kinds = {e.get("type") for e in json.loads(out).get("errors") or ()}
    except (ValueError, AttributeError):
        kinds = set()
    if kinds & {"NOT_FOUND", "FORBIDDEN"}:
        return Refused(sorted(kinds)[0])
    if "RATE_LIMITED" in kinds:
        return Unreachable("GitHub's hourly limit is used up")
    return Unreachable("GitHub didn't answer")


def gh(query, **values):
    """(data, points left) from one GraphQL call."""
    args = ["gh", "api", "graphql", "-f", f"query={query}"]
    for k, v in values.items():
        args += ["-F" if isinstance(v, int) else "-f", f"{k}={v}"]
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    except FileNotFoundError:
        raise Unreachable("gh isn't installed") from None
    except (OSError, subprocess.SubprocessError):
        raise Unreachable("GitHub didn't answer") from None
    try:
        d = json.loads(p.stdout)
    except ValueError:
        d = None
    if p.returncode or not isinstance(d, dict) or d.get("errors") or not d.get("data"):
        raise trouble(p.returncode or 1, p.stdout, p.stderr)
    return d["data"], d["data"]["rateLimit"]["remaining"]


def ask(owner, name, n):
    """(the pull request with every check of every head, calls used). One that needs over PER_PR calls: TooBig."""
    data, left = gh(PULL, o=owner, n=name, p=n)
    pr, used = (data.get("repository") or {}).get("pullRequest"), 1
    if not pr:
        raise Refused("not found")

    def finish(page, query, inside, **at):
        """Read the rest of a list into `page`, a page at a time."""
        nonlocal left, used
        while page and page["pageInfo"]["hasNextPage"]:
            if used >= PER_PR:
                raise TooBig("too many commits or checks to read")
            if left < SPARE:
                raise Unreachable("GitHub's hourly limit is nearly used up")
            got, left = gh(query, o=owner, n=name, p=n, after=page["pageInfo"]["endCursor"], **at)
            used += 1
            nxt = inside(got["repository"])
            page["nodes"], page["pageInfo"] = page["nodes"] + nxt["nodes"], nxt["pageInfo"]
    for key, part in LISTS.items():
        finish(pr[key], PAGE % part, lambda repo, key=key: repo["pullRequest"][key])
    for c in heads(pr):
        finish((c.get("statusCheckRollup") or {}).get("contexts"), MORE,
               lambda repo: repo["object"]["statusCheckRollup"]["contexts"], oid=c["oid"])
    if left < SPARE:
        raise Unreachable("GitHub's hourly limit is nearly used up")
    return pr, used


# ---------- the run ----------

UNASKED = {"ci": "unasked", "failed": []}


def check(wanted, known, ask, now, calls=CALLS):
    """([{"h", "id", "url", "ci", "failed"}], what to remember, why GitHub couldn't be asked or None). The newest pull
    requests are asked first; one that isn't final yet is asked again next run."""
    known, rows, error = dict(known), {}, None
    for p in sorted(wanted, key=lambda p: (-p["since"], -p["n"])):
        url, kept = p["url"], known.get(p["url"])
        if kept and (kept.get("final") or now < kept.get("retry", 0)):
            rows[url] = kept.get("row", UNASKED)
            continue
        if now - p["since"] > OLD:
            rows[url] = {"ci": "old", "failed": []}
            continue
        if error or calls <= 0:
            rows[url] = (kept or {}).get("row") or UNASKED
            continue
        try:
            pr, used = ask(p["owner"], p["name"], p["n"])
        except TooBig:
            known[url] = {"final": True, "row": UNASKED}
            rows[url] = UNASKED
            calls -= PER_PR
            continue
        except Refused:
            known[url] = {"retry": now + RETRY}
            rows[url] = UNASKED
            calls -= 1
            continue
        except Unreachable as ex:
            error = str(ex)
            rows[url] = (kept or {}).get("row") or UNASKED
            continue
        calls -= used
        if secs(pr["createdAt"]) < p["since"]:  # opened before this session: gh printed someone else's pull request
            known[url] = {"final": True, "row": None}
            rows[url] = None
            continue
        v = verdict(pr, max(p["since"], secs(pr["createdAt"]) - BEFORE))
        if v["ci"] == "waiting" and now - secs(pr["createdAt"]) > GIVE_UP:
            v = {**v, "ci": "none"}
        row = {"ci": v["ci"], "failed": v["failed"]}
        known[url] = {"final": settled(v, pr, now), "row": row}
        rows[url] = row
    out = [{"h": p["h"], "id": p["id"], "url": p["url"], **rows[p["url"]]} for p in wanted if rows.get(p["url"])]
    return out, known, error


def load(path):
    try:
        with open(path) as f:
            d = json.load(f)
        return d["known"] if d["v"] == VERSION and isinstance(d["known"], dict) else {}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def save(path, known):
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        json.dump({"v": VERSION, "known": known}, f, separators=(",", ":"))
    os.replace(tmp, path)


def main():
    app = os.environ.get("HERDR_APP_HOME") or os.path.join(os.path.expanduser("~"), ".config", "herdr-app")
    data = os.path.join(app, "data", "usage")
    cache, path = scan.load_cache(os.path.join(data, "cache.json")), os.path.join(data, "ci.json")
    rows, error = [], None
    if cache:
        rows, known, error = check(pulls(cache), load(path), ask, time.time())
        save(path, known)
    json.dump({"prs": rows, "error": error}, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
