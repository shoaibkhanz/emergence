#!/usr/bin/env python3
"""Did an agent's work last? For the Usage panel: each piece of work (a session's commits in one repo, with no gap over a
day), and what became of it once its project had changed on 7 more days, whoever changed it.

    python3 outcomes.py   ->   {"pieces": [{"h", "id", "repo", "t": its last commit (ms), "n": commits, "group", …}]}

group: "stayed" (most of its lines are in files that were changed again, and at least half of all its lines are still
there), "alone" (the same, but most are in files left alone), "replaced" (under half are there), each with "lines", "kept",
"again" [lines, kept] in files changed again and "near" [its share kept, the older lines' share] in those that had older
lines; "waiting" (with "days" so far, of 7); "no_lines"; "recent" and "not_on_main"; "unknown"; "pending" (git failed or
time ran out: asked again next time). The rules, and why, are in docs/implementation-notes.md.

Reads scan.py's cache and local git. Writes only Usage's own outcomes.json (an answer is worked out once) and, with a
folder's repo newly learned, repos.json.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import mainline
import scan
import squash
from pin import SHORT

VERSION = 1
DAY = 86400
ACTIVE_DAYS = 7  # days on which the project changed
GAP = DAY  # a longer one starts another piece of work
SETTLE = 14 * DAY  # younger work that isn't on main is only recent
NEAR = (-10, 900)  # seconds from the recorded command to the commit's author time
BUDGET = 120  # seconds of measuring; the oldest go first, and the rest have their turn next time
WORKERS = 8


# ---------- which commits ----------

def made(calls):
    """What the session's `git commit` calls left, oldest first: without the failed, the ones its next --amend replaced,
    and --amends of commits that aren't its own."""
    out, last = [], {}
    for c in sorted(calls, key=lambda c: c["t"]):
        if c.get("ok") is False:
            continue
        if c.get("amend"):
            i = last.get(c.get("dir"))
            if i is None:
                continue
            c = {**c, "s": c.get("s") or out[i].get("s"), "t": out[i]["t"]}  # an amend keeps the author time
            out[i] = None
        last[c.get("dir")] = len(out)
        out.append(c)
    return [c for c in out if c]


def runs(cache):
    """[((harness, id), its commits and its sub-agents')], the oldest session first."""
    recs, owners = scan.sessions(cache)
    calls = {}
    for k, r in recs.items():
        owner = owners.get(k) if r["sub"] else k
        if owner in recs:
            calls.setdefault(owner, []).extend({**c, "t": (c.get("t") or r["start"]) / 1000} for c in r.get("commitLog") or ())
    return [(k, made(calls[k])) for k in sorted(calls, key=lambda k: (recs[k]["start"], k))]


def near(main, c):
    """[(author time, sha)] on main with the recorded subject, from about when the command ran."""
    return [x for x in main.alike.get(c.get("s"), ()) if NEAR[0] <= x[0] - c["t"] <= NEAR[1]]


class Finder:
    """Where each recorded commit is: {"repo", "sha", "t", "on": its sha on main or None}, or no "sha" when not found."""

    def __init__(self, repos, commits):
        self.repos, self.mains, self.have, self.failed = repos, {}, {}, set()
        shas = {c["sha"] for c in commits if len(c.get("sha") or "") == 40}
        since = min((c["t"] for c in commits), default=0) - DAY
        places = sorted({r for r in repos.values() if r and os.path.isdir(r)})

        def read(repo):
            try:
                return mainline.Main(repo, since), mainline.known(repo, shas)
            except Exception as ex:  # one odd repo: the others go on
                print(f"usage outcomes: {type(ex).__name__}: {ex}", file=sys.stderr)
                return None
        with ThreadPoolExecutor(WORKERS) as ex:
            for repo, got in zip(places, ex.map(read, places)):
                if got:
                    self.mains[repo], self.have[repo] = got
                else:
                    self.failed.add(repo)
        self.repos = {**repos, **self.placed(commits)}

    def placed(self, commits):
        """{folder: repo} for folders whose repo isn't known (a removed worktree), from what was committed there: a short
        sha, subject and time that all agree with one commit, in one repo only."""
        fits = {}
        for c in commits:
            if c.get("dir") and not self.repos.get(c["dir"]) and SHORT.fullmatch(c.get("sha") or ""):
                fits.setdefault(c["dir"], set()).update(
                    r for r, main in self.mains.items() if any(s.startswith(c["sha"].lower()) for _, s in near(main, c)))
        return {folder: next(iter(rs)) for folder, rs in fits.items() if len(rs) == 1}

    def find(self, c):
        repo, sha = self.repos.get(c.get("dir")), c.get("sha")
        at = {"repo": repo, "t": c["t"], "dir": c.get("dir")}
        for r in [repo, *self.have]:
            if sha in self.have.get(r, ()):
                return {**at, "repo": r, "sha": sha, "t": self.have[r][sha][0], "on": self.on_main(r, sha)}
        main = self.mains.get(repo)
        close = near(main, c) if main else []
        return {**at, "sha": close[0][1], "t": close[0][0], "on": close[0][1]} if len(close) == 1 else at

    def squashed(self, commits, seen):
        """A session's commits, those that reached main in a squash merge now on it. `seen`: every session's (repo, commit)."""
        own, out = {(c["repo"], c.get("on")) for c in commits}, []
        for repo in dict.fromkeys(c["repo"] for c in commits):
            mine, main = [c for c in commits if c["repo"] == repo], self.mains.get(repo)
            if main and main.tip:
                try:
                    mine = squash.place(main, self.have[repo], mine, {s for r, s in seen - own if r == repo})
                except Exception as ex:  # a Git call that failed, or one odd repo: the others go on
                    print(f"usage outcomes: {type(ex).__name__}: {ex}", file=sys.stderr)
                    mine = [c if c.get("on") else {**c, "failed": True} for c in mine]
            seen |= {(repo, c["squash"]) for c in mine if c.get("squash")}  # the next session with this change can't have it too
            out += mine
        return out

    def on_main(self, repo, sha):
        main = self.mains[repo]
        if sha in main.lands:
            return sha
        authored, subject = self.have[repo][sha]
        copies = [s for t, s in main.alike.get(subject, ()) if t == authored]
        if len(copies) != 1:
            return None
        mine = mainline.patch_id(repo, sha)
        return copies[0] if mine and mine == mainline.patch_id(repo, copies[0]) else None


def split(found):
    """A session's commits, per repo (per folder when it has none), cut where there's a gap."""
    by = {}
    for c in sorted(found, key=lambda c: c["t"]):
        parts = by.setdefault(c["repo"] or c["dir"], [])
        if parts and c["t"] - parts[-1][-1]["t"] <= GAP:
            parts[-1].append(c)
        else:
            parts.append([c])
    return [p for parts in by.values() for p in parts]


# ---------- what became of them ----------

def day(t):
    return time.strftime("%Y%m%d", time.localtime(t))


def wait(main, landed):
    """(the place in main's line where 7 more days had changes, or None; the days so far; files changed on the way)."""
    main.read_changes(landed)
    start, days, again = day(main.at[main.line[landed]]), set(), set()
    for i in range(landed + 1, len(main.line)):
        paths, on = main.changes(i), day(main.at[main.line[i]])
        if not paths:
            continue
        again |= paths
        if on > start:
            days.add(on)
        if len(days) == ACTIVE_DAYS:
            return i, ACTIVE_DAYS, again
    return None, len(days), again


def lines_at(main, rev, mine):
    """{file: who each of its counted lines is from} for the files holding lines of `mine`."""
    added = main.added_to(mine)
    sizes = main.files(rev, added)
    moved = {f: sha for f, sha in added.items() if f not in sizes}  # or gone: renamed on the branch before it landed
    for sha in set(moved.values()):
        new = main.renames(sha, rev)
        sizes.update(main.files(rev, {new[f] for f, at in moved.items() if at == sha and f in new}))
    got = {f: main.owners(rev, f) for f, size in sorted(sizes.items()) if size <= mainline.BIG}
    return {f: who for f, who in got.items() if any(s in mine for s in who)}


def compare(main, mine, landed, end, again, before):
    """What is left at `end` of the lines `mine` had when it landed."""
    a, b = main.line[landed], main.line[end]
    moved = main.renames(a, b)
    there = main.files(b, {moved.get(f, f) for f in before if f in again})
    total = kept = changed = stayed = 0  # counted lines
    beside = beside_kept = older_kept = 0.0  # in files that had older lines too
    for f, was in before.items():
        n = sum(s in mine for s in was)
        total += n
        if f not in again:
            kept += n
            continue
        g = moved.get(f, f)
        now = main.owners(b, g) if g in there else []
        left = min(n, sum(s in mine for s in now))
        kept, changed, stayed = kept + left, changed + n, stayed + left
        if len(was) > n:  # each file weighs as much as it has of its lines
            older = sum(s not in mine and main.lands.get(s, -1) <= landed for s in now)
            beside, beside_kept = beside + n, beside_kept + left
            older_kept += n * min(1, older / (len(was) - n))
    group = "replaced" if kept * 2 < total else "stayed" if changed * 2 >= total else "alone"
    return {"group": group, "lines": total, "kept": kept, "again": [changed, stayed],
            "near": [round(beside_kept / beside, 4), round(older_kept / beside, 4)] if beside else None}


def measure(main, mine, old):
    """(what to show, what to remember) for commits on main; `old` is what was remembered."""
    landed = max(main.lands[s] for s in mine)
    at = main.line[landed]
    old = old if old and old["at"] == at else {}
    if old.get("end") in main.place:
        return old["answer"], old
    before = None
    if "lines" not in old:
        before = lines_at(main, at, mine)
        old = {"at": at, "lines": sum(s in mine for who in before.values() for s in who)}
    old = {"at": at, "lines": old["lines"]}
    if not old["lines"]:
        return {"group": "no_lines"}, old
    end, days, again = wait(main, landed)
    if end is None:
        return {"group": "waiting", "days": days, "lines": old["lines"]}, old
    answer = compare(main, mine, landed, end, again, lines_at(main, at, mine) if before is None else before)
    return answer, {**old, "end": main.line[end], "answer": answer}


def key_of(repo, mine):
    return hashlib.sha1("\n".join([repo, *sorted(mine)]).encode("utf-8", "surrogateescape")).hexdigest()


def judge(cache, repos, known, now, deadline):
    """([pieces], what to remember): `repos` {folder: repo}, `known` what was remembered, times in seconds (`deadline` on
    time.monotonic's clock)."""
    work = [(k, commits) for k, commits in runs(cache) if commits]
    finder = Finder(repos, [c for _, commits in work for c in commits])
    known, seen, pieces, todo, theirs = dict(known), set(), [], [], []
    for who, commits in work:
        try:
            found = [finder.find(c) for c in commits]
        except mainline.GitFailed as ex:
            print(f"usage outcomes: {ex}", file=sys.stderr)
            found = [{"repo": repos.get(c.get("dir")), "dir": c.get("dir"), "t": c["t"], "failed": True} for c in commits]
        fresh = []
        for c in found:  # a commit in two sessions' logs (a copied session) is the older session's
            mark = (c["repo"], c.get("on") or c.get("sha"))
            if not mark[1] or mark not in seen:
                fresh.append(c)
                seen.add(mark)
        theirs.append((who, fresh))
    for (h, id), fresh in theirs:
        for part in squash.join(split(finder.squashed(fresh, seen))):
            repo, have, on = part[0]["repo"], [c for c in part if c.get("sha")], {c["on"] for c in part if c.get("on")}
            piece = {"h": h, "id": id, "repo": repo, "t": int(part[-1]["t"] * 1000), "n": len(part)}
            if repo in finder.failed or any(c.get("failed") for c in part):
                piece["group"] = "pending"
            elif len(have) * 2 < len(part) or not finder.mains[repo].tip or finder.mains[repo].cut_off(on):
                piece["group"] = "unknown"
            elif sum(bool(c.get("on")) for c in have) * 2 < len(have):  # its commits: a squash is one for many
                piece["group"] = "recent" if now - part[-1]["t"] < SETTLE else "not_on_main"
            else:
                todo.append((piece, on))
            pieces.append(piece)

    def settle(job):
        piece, mine = job
        main, key = finder.mains[piece["repo"]], key_of(piece["repo"], mine)
        kept = known.get(key)
        if time.monotonic() >= deadline and not (kept and kept.get("end") in main.place):
            return key, {"group": "pending"}, kept
        try:
            return (key, *measure(main, mine, kept))
        except Exception as ex:  # a Git call that failed, or one odd repo: the others go on
            print(f"usage outcomes: {type(ex).__name__}: {ex}", file=sys.stderr)
            return key, {"group": "pending"}, kept
    todo.sort(key=lambda job: job[0]["t"])
    with ThreadPoolExecutor(WORKERS) as ex:
        for (piece, _), (key, answer, keep) in zip(todo, ex.map(settle, todo)):
            piece.update(answer)
            if keep:
                known[key] = keep
    return pieces, known


# ---------- the command ----------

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
    deadline = time.monotonic() + BUDGET
    app = os.environ.get("HERDR_APP_HOME") or os.path.join(os.path.expanduser("~"), ".config", "herdr-app")
    data = os.path.join(app, "data", "usage")
    cache, path = scan.load_cache(os.path.join(data, "cache.json")), os.path.join(data, "outcomes.json")
    pieces = []
    if cache:
        repos = scan.known_repos(cache, os.path.join(data, "repos.json"))
        pieces, known = judge(cache, repos, load(path), time.time(), deadline)
        save(path, known)
    json.dump({"pieces": pieces}, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
