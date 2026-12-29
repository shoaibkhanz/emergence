#!/usr/bin/env python3
"""Which agent session made a commit? For the Git log's details of a picked commit (pr-review's log-detail.js).

    python3 blame.py --json '{"repo": folder, "oid": the commit's full id}'
        ->  {"h", "id", "start" (ms)}: the session; a sub-agent's commit is its session's
            {"unread": true}: none found, but the commit is newer than Usage's last read of the logs
            {}: not known (a person's, or an agent's with no record of it)
        An exit code: Git failed. Ask again.

A session made it if one of its `git commit` calls recorded that id. A rebase gives a commit a new id but keeps its author
time, so else by its subject and time, in the same repo or a folder no longer known, when only one session fits.

Reads scan.py's cache and local git. Writes nothing.
"""
from __future__ import annotations

import json
import os
import re
import sys

import mainline
import outcomes
import repos
import scan

SCAN = 60  # seconds a scan can take: a commit made during one may not be in it
FULL_ID = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")


def made_it(sha, authored, subject, repo, cache, known):
    """The (harness, id) of the session that made it, or None."""
    recs, owners = scan.sessions(cache)
    ids = [k if not r["sub"] else owners.get(k) for k, r in recs.items() for c in r.get("commitLog") or ()
           if isinstance(c.get("sha"), str) and c["sha"] and sha.startswith(c["sha"].lower())]
    ids = [k for k in ids if k in recs]
    if ids:
        return min(ids, key=lambda k: (recs[k]["start"], k))  # in two sessions' logs (a copied one), it's the older's
    low, high = outcomes.NEAR
    close = [(who, c) for who, commits in outcomes.runs(cache) for c in commits if c.get("s") == subject and low <= authored - c["t"] <= high]
    there = mainline.known(repo, {c["sha"] for _, c in close if len(c.get("sha") or "") == 40})
    close = [(who, c.get("dir")) for who, c in close if there.get(c.get("sha"), (authored,))[0] == authored]  # else that call made another
    at, _ = repos.resolve({repo, *(d for _, d in close if d)}, known)
    fits = {who for who, d in close if at.get(d) in (None, at[repo])}
    return fits.pop() if len(fits) == 1 else None


def answer(ask, data):
    """`data`: Usage's own folder."""
    repo, sha, path = ask["repo"], ask["oid"], os.path.join(data, "cache.json")
    cache = scan.load_cache(path)
    if not cache or not FULL_ID.fullmatch(sha):
        return {}
    authored, committed, subject = mainline.git(repo, "show", "-s", "--format=%at%x00%ct%x00%s", sha, "--").rstrip("\n").split("\0")
    who = made_it(sha, int(authored), subject, repo, cache, repos.load(os.path.join(data, "repos.json")))
    if who:
        return {"h": who[0], "id": who[1], "start": scan.sessions(cache)[0][who]["start"]}
    return {"unread": True} if int(committed) > os.path.getmtime(path) - SCAN else {}


def main():
    app = os.environ.get("HERDR_APP_HOME") or os.path.join(os.path.expanduser("~"), ".config", "herdr-app")
    json.dump(answer(json.loads(sys.argv[2]), os.path.join(app, "data", "usage")), sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
