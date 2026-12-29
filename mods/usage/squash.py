"""Work that reached main as a squash merge: a branch's commits made one, which has another SHA, subject and author time.
Local git only. A commit on main is the branch squashed when it holds exactly the branch's change; anything less is no match."""
from __future__ import annotations

import re

import mainline

PAIR = re.compile(r"([0-9a-f]{40} [0-9a-f]{40})\n")


def branches(main, tips, own):
    """{tip: (where it left main, its files, {sha: (author time, subject)} of its commits but merges)}, for the tips with
    history in common with main whose commits are all in `own` {(author time, subject)}. A few Git calls, however many tips."""
    repo = main.repo
    out = mainline.git(repo, "log", "-z", "--boundary", "--stdin", "--format=%H%x1f%m%x1f%P%x1f%T%x1f%at%x1f%s",
                       stdin="".join(f"{x}\n" for x in (f"^{main.tip}", *tips)))
    off, trees, left = {}, {}, {}
    for row in filter(None, out.split("\0")):
        sha, side, parents, tree, at, subject = row.split("\x1f", 5)
        trees[sha] = tree
        if side != "-":  # "-": where main begins
            off[sha] = (parents.split(), (int(at), subject))
    for tip in off.keys() & set(tips):
        its, bases, todo = set(), set(), [tip]
        while todo:
            sha = todo.pop()
            if sha not in off:
                bases.add(sha)
            elif sha not in its:
                its.add(sha)
                todo += off[sha][0]
        commits = {s: off[s][1] for s in its if len(off[s][0]) < 2}
        if bases and own >= set(commits.values()):  # more than one base: main was merged into the branch
            base = bases.pop() if len(bases) == 1 else mainline.git(repo, "merge-base", main.tip, tip).strip()
            left[tip] = base, f"{trees[base]} {trees[tip]}", commits
    paths, now = {}, set()
    pairs = "".join(f"{pair}\n" for _, pair, _ in left.values())
    for part in mainline.git(repo, "diff-tree", "--stdin", "-r", "-z", "--name-only", "--no-renames", stdin=pairs).split("\0") if pairs else ():
        while head := PAIR.match(part):  # a pair, then its files; two in a row when the first has none
            now, part = paths.setdefault(head[1], set()), part[head.end():]
        if part:
            now.add(part)
    return {tip: (base, paths.get(pair, set()), its) for tip, (base, pair, its) in left.items()}


def match(main, tip, base, paths):
    """The commit on main that is the branch squashed, or None: one landing after the branch left main, alone in having
    the branch's files and its exact change."""
    left = main.lands.get(base, -1)  # -1: it left before the part of main that was read
    main.read_changes(max(left, 0))
    alike = [s for i, s in enumerate(main.line) if i > left and len(main.parents[s]) == 1 and main.touched.get(i) == paths]
    change = mainline.patch_id(main.repo, tip, base) if paths and alike else ""
    same = [s for s in alike if change and main.change(s) == change]
    return same[0] if len(same) == 1 else None


def same_change(repo, a, b):
    change = mainline.patch_id(repo, a)
    return bool(change) and change == mainline.patch_id(repo, b)


def place(main, have, mine, taken):
    """`mine`, one session's commits in one repo, with "on" and "squash" set to the squash that brought each. Every commit
    of its branch must be the session's (or a rebased copy of one): blame can't tell apart whose lines a squash holds.
    `have`: {sha: (author time, subject)}; `taken`: commits on main another session made itself."""
    known = {c["sha"]: have[c["sha"]] for c in mine if c.get("sha") in have}
    copies, on = {}, {}
    for sha, mark in known.items():
        copies.setdefault(mark, []).append(sha)
    off = [c["sha"] for c in sorted(mine, key=lambda c: -c["t"]) if not c.get("on") and c.get("sha") in known]
    found = branches(main, off, copies.keys()) if off else {}
    for tip in off:  # the newest first: a branch's tip has all of it
        if tip in on or tip not in found:
            continue
        base, paths, its = found[tip]
        others = {s: copies[mark] for s, mark in its.items() if s not in known}
        landed = match(main, tip, base, paths)
        # a copy has the same change too: an amend by someone else keeps the subject and author time
        if landed and landed not in taken and all(any(same_change(main.repo, s, c) for c in cs) for s, cs in others.items()):
            on.update({s: landed for s, mark in known.items() if s in its or mark in its.values()})
    return [{**c, "on": on[c["sha"]], "squash": on[c["sha"]]} if not c.get("on") and c.get("sha") in on else c for c in mine]


def join(parts):
    """Pieces of work that went into one squash are one piece, with the session's own squash commit: its lines can only be
    counted once."""
    squashes, out = {c["squash"] for part in parts for c in part if c.get("squash")}, []
    for part in parts:
        its = {c.get("on") for c in part} & squashes
        same = [p for p in out if its & {c.get("on") for c in p}]
        out = [p for p in out if p not in same] + [sorted([c for p in (*same, part) for c in p], key=lambda c: c["t"])]
    return out
