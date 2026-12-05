"""Pin each agent commit's full SHA while git can still find it (reflog keeps deleted branches a while)."""
from __future__ import annotations

import os
import re
import subprocess
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from output import SAFE_GIT  # a repo's committed Git folder runs none of its author's programs

DAY = 86400
HOUR_MS = 3600 * 1000
SHORT = re.compile(r"[0-9a-fA-F]{7,39}")
GIT_TIMEOUT = 5


def listing(folder, lo_ms, hi_ms):
    """{full sha: (commit time ms, subject)} for commits near the window, or None when git can't say."""
    cmd = [*SAFE_GIT, "log", "--all", "--reflog", "--format=%H%x00%ct%x00%s",
           f"--since={lo_ms // 1000 - DAY}", f"--until={hi_ms // 1000 + DAY}"]
    try:
        p = subprocess.run(cmd, cwd=folder, capture_output=True, encoding="utf-8", errors="replace", timeout=GIT_TIMEOUT)
    except (OSError, subprocess.SubprocessError):
        return None
    if p.returncode != 0:
        return None
    out = {}
    for line in p.stdout.splitlines():
        parts = line.split("\0", 2)
        if len(parts) == 3 and parts[1].isdigit():
            out[parts[0]] = (int(parts[1]) * 1000, parts[2])
    return out


def _git(repo, args, lines):
    try:
        p = subprocess.run([*SAFE_GIT, *args], cwd=repo, input="".join(f"{x}\n" for x in lines), capture_output=True,
                           encoding="utf-8", errors="replace", timeout=GIT_TIMEOUT)
    except (OSError, subprocess.SubprocessError):
        return None
    return p.stdout if p.returncode == 0 else None


def expand(repo, shorts):
    """{short sha: (full sha, commit time ms)} for each that names exactly one commit in repo's objects (a deleted
    branch's too, until git prunes them), or None when git can't say."""
    out = _git(repo, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], [f"{s}^{{commit}}" for s in shorts])
    if out is None:
        return None
    fulls = {}
    for short, line in zip(shorts, out.splitlines()):  # one line per sha asked: "<asked> missing|ambiguous" or not
        full, _, kind = line.partition(" ")
        if kind == "commit" and full.startswith(short.lower()):
            fulls[short] = full
    times = _git(repo, ["log", "--no-walk=unsorted", "--stdin", "--format=%H %ct"], sorted(set(fulls.values()))) if fulls else ""
    if times is None:
        return None
    at = dict(line.split(" ", 1) for line in times.splitlines() if " " in line)
    return {s: (f, int(at[f]) * 1000) for s, f in fulls.items() if at.get(f, "").isdigit()}


def _sha(e):
    """An entry's sha; anything but a string (a malformed record) is none."""
    sha = e.get("sha")
    return sha if isinstance(sha, str) else None


def pin_entry(e, commits):
    sha = _sha(e)
    if sha:
        hits = [h for h in commits if h.startswith(sha.lower())]
        return {**e, "sha": hits[0], "resolved": True} if len(hits) == 1 else {**e, "resolved": False}
    t = e.get("t")
    hits = [h for h, (ct, s) in commits.items()
            if e.get("s") is not None and s == e["s"] and t is not None and abs(ct - t) <= HOUR_MS]
    return {**e, "sha": hits[0], "resolved": True} if len(hits) == 1 else {**e, "resolved": False}


def pin(entries_by_dir, repos=None):
    """New entries per folder, each with "resolved": checked against a git listing that answered (an entry git can't
    place keeps its sha, even None: never guessed), or needing no check. A folder that is not a repo, or whose git call
    fails or times out stays unresolved and is tried again next scan. One git call per folder with work. A folder
    that is gone is looked up in its repo (`repos`: {folder: repo}) by short sha only: the repo may hold a rebased
    copy under the same subject."""
    result, work, gone = {}, {}, {}
    for folder, entries in entries_by_dir.items():
        out = [dict(e) for e in entries]
        for i, e in enumerate(out):
            if not e.get("resolved") and (e.get("ok") is False or len(_sha(e) or "") == 40):
                out[i] = {**e, "resolved": True}  # no commit made / already complete: git has nothing to add
        todo = [i for i, e in enumerate(out) if not e.get("resolved") and e.get("t")]  # t 0 would list nothing
        if todo and os.path.isdir(folder):
            work[folder] = todo
        elif todo and os.path.isdir((repos or {}).get(folder) or ""):
            for i in todo:
                if SHORT.fullmatch(_sha(out[i]) or ""):
                    gone.setdefault(repos[folder], []).append((folder, i))
        result[folder] = out

    def ask(folder):
        ts = [result[folder][i]["t"] for i in work[folder]]
        return listing(folder, min(ts), max(ts))

    def ask_repo(repo):
        return expand(repo, sorted({_sha(result[f][i]) for f, i in gone[repo]}))

    with ThreadPoolExecutor(8) as ex:
        listings = dict(zip(work, ex.map(ask, work)))
        found = dict(zip(gone, ex.map(ask_repo, gone)))
    for folder, commits in listings.items():
        if commits is not None:
            for i in work[folder]:
                result[folder][i] = {**pin_entry(result[folder][i], commits), "resolved": True}
    for repo, fulls in found.items():
        if fulls is not None:
            for f, i in gone[repo]:
                e = result[f][i]
                full, ct = fulls.get(_sha(e), (None, None))
                near = full and abs(ct - e["t"]) <= DAY * 1000  # else a later commit with its prefix, the first pruned
                result[f][i] = {**e, "sha": full if near else _sha(e), "resolved": True}
    return {f: [{**e, "resolved": bool(e.get("resolved"))} for e in out] for f, out in result.items()}


def _key(r, e):
    return r.get("id"), e.get("t"), e.get("dir"), e.get("s"), e.get("amend")


def _kept(e, o):
    """e with what pin found for o (the same call, parsed before), where it agrees with e's own evidence."""
    if not o or not o.get("resolved") or e.get("ok") is False:
        return e
    old, sha = _sha(o), _sha(e)
    if old is None:  # git was asked and couldn't place it: again only if the result changed since
        return {**e, "resolved": True} if sha is None and o.get("ok") == e.get("ok") else e
    if sha is None or old.startswith(sha.lower()):
        return {**e, "sha": old, "resolved": True}
    return e  # a different commit's: never overwritten


def carry(old, new):
    """new, a source's re-parsed records, keeping the SHAs pin found for its old entry's (git may have lost them since:
    a removed worktree or branch). Matched on (record id, t, dir, subject, amend); a key twice on either side carries
    nothing."""
    olds, found = Counter(), {}
    for r in (old or {}).get("r") or ():
        for e in r.get("commitLog") or ():
            k = _key(r, e)
            olds[k] += 1
            if e.get("resolved"):
                found[k] = e
    if not found:
        return new
    news = Counter(_key(r, e) for r in new for e in r.get("commitLog") or ())

    def keep(r, e):
        k = _key(r, e)
        return _kept(e, found.get(k)) if olds[k] == news[k] == 1 else e
    return [{**r, "commitLog": [keep(r, e) for e in r["commitLog"]]} if r.get("commitLog") else r for r in new]


def pin_cache(cache, repos=None):
    """The cache with every record's unresolved commitLog entries pinned (new dicts; input untouched)."""
    where, by_dir = [], {}
    for k, e in cache.items():
        for ri, r in enumerate(e["r"]):
            for ei, c in enumerate(r.get("commitLog") or []):
                if not c.get("resolved") and c.get("dir"):
                    where.append((k, ri, ei, c["dir"], len(by_dir.setdefault(c["dir"], []))))
                    by_dir[c["dir"]].append(c)
    pinned = pin(by_dir, repos)
    new = dict(cache)
    for k, ri, ei, d, n in where:
        e = new[k] = dict(new[k])
        e["r"] = list(e["r"])
        r = e["r"][ri] = dict(e["r"][ri])
        r["commitLog"] = list(r["commitLog"])
        r["commitLog"][ei] = pinned[d][n]
    return new
