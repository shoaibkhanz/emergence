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

NO_ANSWER = "GitHub didn't answer"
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
    """One check, across its runs on a commit: its workflow (or app), what started it, and its name. A workflow run
    again is the same check; its push run and its pull_request run (on the merge with main) are two."""
    suite = c.get("checkSuite") or {}
    run = suite.get("workflowRun") or {}
    owner = (run.get("workflow") or {}).get("name") or (suite.get("app") or {}).get("slug") or c["__typename"]
    return owner, run.get("event"), name_of(c)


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


def grouped(xs):
    """{check: its runs} on one commit."""
    out = {}
    for x in xs:
        out.setdefault(key_of(x), []).append(x)
    return out


def advice(per, head, required):
    """On a merged pull request, the checks the team merged past: not required, failing on the merged head, and never
    passed on any commit of it (a benchmark report, say). A check that stopped running, or a required one an admin
    overrode, isn't advice."""
    if required:
        return set()
    passed = {k for _, g in per for k, rs in g.items() if outcome(rs) == "SUCCESS"}
    last = dict(per).get(head, {})
    return {k for k, rs in last.items() if outcome(rs) in FAILED and k not in passed}


def cancelled(per):
    """{commit: {workflow: when its first check there was cancelled}} where the next push cancelled a check that finished
    on another commit. A pass there is unknown, and so is a failure in that workflow that ended after the cancelling (a
    summary job fails when the jobs under it are cancelled). A failure that ended first is real: a fail-fast matrix
    cancels the rest because of it. Every counted check, required or not: a required summary runs whatever happens."""
    finished = {}
    for oid, g in per:
        for k, rs in g.items():
            if outcome(rs) not in VOID | {"RUNNING"}:
                finished.setdefault(k, set()).add(oid)
    out = {}
    for oid, g in per:
        for k, rs in g.items():
            if outcome(rs) in VOID and finished.get(k, set()) - {oid}:
                cut = out.setdefault(oid, {})
                cut[k[0]] = min(cut.get(k[0], float("inf")), min(ended(x) for x in rs))
    return out


def ended(x):
    return secs(x.get("completedAt") or x.get("createdAt")) or float("inf")


def started(x):
    return secs(x.get("startedAt") or x.get("createdAt")) or float("inf")


def verdict(pr, since, done=False):
    """{"ci", "failed": names, "end": when the deciding commit's checks ended (s) or None}. The deciding commit is the
    first, by when its checks started, whose checks answered. Once the pull request is done (closed 2 days, or 14 days
    old), a check still running says nothing: a preview deploy or an approval can stay pending for ever."""
    per = [(c["oid"], grouped(x for x in checks(c) if counted(x, since))) for c in heads(pr)]
    now = [x["commit"]["oid"] for x in pr["commits"]["nodes"] if x and x.get("commit")]
    head = now[-1] if now else None
    stopped = cancelled(per)
    required = any(x.get("isRequired") for _, g in per for rs in g.values() for x in rs)
    skip = advice(per, head, required) if pr.get("state") == "MERGED" else set()
    per = [(oid, {k: rs for k, rs in g.items() if k not in skip and (not required or any(x.get("isRequired") for x in rs))
                  and not (done and outcome(rs) == "RUNNING")}) for oid, g in per]
    for oid, g in sorted((og for og in per if og[1]), key=lambda og: min(started(x) for rs in og[1].values() for x in rs)):
        cut = stopped.get(oid, {})
        states = {k: outcome(rs) for k, rs in g.items()}
        bad = {k for k, st in states.items() if st in FAILED
               and min(ended(x) for x in g[k] if state_of(x) in FAILED) <= cut.get(k[0], float("inf"))}
        end = max((e for e in (ended(x) for rs in g.values() for x in rs) if e != float("inf")), default=None)
        if bad:  # failure wins, whatever was cancelled beside it (a fail-fast matrix)
            return {"ci": "failed", "failed": sorted({k[2] for k in bad}), "end": end}
        if "RUNNING" in states.values():
            if oid == head:
                return {"ci": "waiting", "failed": [], "end": None}
            continue  # left running on an old head (a pending status, an approval): no answer there
        if not cut and "SUCCESS" in states.values():
            return {"ci": "passed", "failed": [], "end": end}
    return {"ci": "none", "failed": [], "end": None}


def settled(v, pr, now):
    """Whether the answer can be kept for good."""
    closed = secs(pr.get("closedAt"))
    if v["ci"] == "passed":
        return v["end"] is not None and now - v["end"] > SETTLE
    if v["ci"] == "failed":  # merging past it later would make the check advice; one left open is final after GIVE_UP
        return (closed is not None and now - max(closed, v["end"] or 0) > SETTLE) or now - (v["end"] or now) > GIVE_UP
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
    return Unreachable(NO_ANSWER)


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
        raise Unreachable(NO_ANSWER) from None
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

UNASKED = {"ci": "unasked", "failed": []}  # GitHub couldn't be asked
QUEUED = {"ci": "queued", "failed": []}  # not asked yet: its turn comes in a later run
ODD = (KeyError, TypeError, IndexError, ValueError, AttributeError)  # an answer of a shape not expected


def answer_for(p, pr, now):
    """(the row, what to remember) for one pull request GitHub answered about."""
    if secs(pr["createdAt"]) < p["since"]:  # opened before this session: gh printed someone else's pull request
        return None, {"final": True, "row": None}
    closed = secs(pr.get("closedAt"))
    done = (closed is not None and now - closed > SETTLE) or now - secs(pr["createdAt"]) > GIVE_UP
    v = verdict(pr, max(p["since"], secs(pr["createdAt"]) - BEFORE), done)
    row = {"ci": v["ci"], "failed": v["failed"]}
    return row, {"final": settled(v, pr, now), "row": row}


def check(wanted, known, ask, now, calls=CALLS):
    """([{"h", "id", "url", "ci", "failed"}], what to remember, why GitHub couldn't be asked or None). The newest pull
    requests are asked first; one that isn't final yet is asked again next run. A pull request GitHub refuses, or
    fails on twice running, waits a day, so it can't hold up the older ones."""
    known, rows, error = dict(known), {}, None
    for p in sorted(wanted, key=lambda p: (-p["since"], -p["n"])):
        url, kept = p["url"], known.get(p["url"]) or {}
        if kept.get("final") or now < kept.get("retry", 0):
            rows[url] = kept.get("row", UNASKED)
        elif now - p["since"] > OLD:
            rows[url] = {"ci": "old", "failed": []}
        elif error or calls <= 0:
            rows[url] = kept.get("row") or (UNASKED if error else QUEUED)
        else:
            try:
                pr, used = ask(p["owner"], p["name"], p["n"])
                calls -= used
                rows[url], known[url] = answer_for(p, pr, now)
            except TooBig:
                calls -= PER_PR
                rows[url], known[url] = UNASKED, {"final": True, "row": UNASKED}
            except (Refused, *ODD) as ex:
                if isinstance(ex, ODD):
                    print(f"usage ci: {url}: {type(ex).__name__}: {ex}", file=sys.stderr)
                calls -= 1
                rows[url], known[url] = UNASKED, {"retry": now + RETRY}
            except Unreachable as ex:
                error = str(ex)
                rows[url] = kept.get("row") or UNASKED
                if error == NO_ANSWER:  # this pull request's trouble, maybe: twice running, and it waits a day
                    fails = kept.get("fails", 0) + 1
                    known[url] = {**kept, "fails": fails, **({"retry": now + RETRY} if fails >= 2 else {})}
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
