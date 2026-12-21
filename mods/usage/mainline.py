"""What a repo's main branch holds, when each commit landed on it, and whose each line is. Read-only, and it runs none
of the programs a repo's author can name. A git call that fails raises: a failure is never an answer."""
from __future__ import annotations

import os
import re
import subprocess
import threading
from collections import defaultdict

from output import GENERATED, SAFE_GIT

DAY = 86400
TIMEOUT = 60
BIG = 1_000_000  # bytes: a file over this is data
ARGS = 500  # paths in one call
GIT = [*SAFE_GIT, "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false",
       "-c", "blame.ignoreRevsFile="]
DATA = re.compile(r"(^|/)(node_modules|vendor|dist|build)/|\.(lock|json|snap|csv|tsv|txt|ipynb|excalidraw|map|svg|png|jpe?g|gif|"
                  r"webp|ico|icns|pdf|woff2?|ttf|otf|mp[34]|mov|wav|zip|gz|wasm|bin)$", re.I)
WORDS = re.compile(r"\w.*\w")
COMMENT = re.compile(r"\s*(#(?![\w\[])|//|/\*|\*|<!--|--\s|\"\"\"|''')")
BLAMED = re.compile(r"[0-9a-f]{40} \d+ \d+")


class GitFailed(Exception):
    pass


def git(repo, *args, stdin=None):
    env = {**{k: v for k, v in os.environ.items() if not k.startswith("GIT_") or k.startswith("GIT_CONFIG")},
           "GIT_NO_LAZY_FETCH": "1"}
    try:
        p = subprocess.run([*GIT, "-C", repo, *args], input=stdin, capture_output=True, encoding="utf-8",
                           errors="surrogateescape", env=env, timeout=TIMEOUT)
    except (OSError, subprocess.SubprocessError) as ex:
        raise GitFailed(f"{args[0]}: {type(ex).__name__}") from ex
    if p.returncode:
        raise GitFailed(f"{args[0]}: {p.stderr.strip()[:200]}")
    return p.stdout


def is_code(path):
    return not (DATA.search(path) or GENERATED.search(path))


def is_line(text):
    """Worth counting: not blank, a lone bracket or a comment."""
    return len(text.strip()) > 3 and bool(WORDS.search(text)) and not COMMENT.match(text)


def _ref(repo, name):
    try:
        return git(repo, "rev-parse", "--verify", "-q", f"{name}^{{commit}}").strip() or None
    except GitFailed:  # there is none
        return None


def tip(repo):
    """The main branch's newest commit, or None: the remote's default branch or the local one of that name, whichever
    holds the other, the local one when they split."""
    try:
        names = [git(repo, "symbolic-ref", "-q", "refs/remotes/origin/HEAD").strip()]
    except GitFailed:
        names = ["refs/remotes/origin/main", "refs/remotes/origin/master"]
    remote = next((n for n in names if _ref(repo, n)), None)
    local = [remote.split("/", 3)[3]] if remote else ["main", "master"]
    here = next((h for h in (_ref(repo, f"refs/heads/{n}") for n in local) if h), None)
    there = _ref(repo, remote) if remote else None
    if not (here and there):
        return here or there
    ahead, behind = git(repo, "rev-list", "--left-right", "--count", f"{here}...{there}").split()
    return there if ahead == "0" and behind != "0" else here


class Main:
    """The main branch since a time (seconds). `line`: its own commits, oldest first. `lands`: {sha: the place in `line`
    that brought it}."""

    def __init__(self, repo, since):
        self.repo, self.tip = repo, tip(repo)
        self.at, self.parents, self.alike = {}, {}, defaultdict(list)
        out = git(repo, "log", "-z", "--format=%H%x1f%P%x1f%ct%x1f%at%x1f%s", f"--since={int(since)}", self.tip) if self.tip else ""
        for row in filter(None, out.split("\0")):
            sha, parents, committed, authored, subject = row.split("\x1f", 4)
            self.parents[sha], self.at[sha] = parents.split(), int(committed)
            self.alike[subject].append((int(authored), sha))
        self.line, at = [], self.tip
        while at in self.parents:
            self.line.append(at)
            at = (self.parents[at] or [None])[0]
        self.line.reverse()
        self.place = {sha: i for i, sha in enumerate(self.line)}
        self.lands, self.brings = {}, defaultdict(set)
        for i, sha in enumerate(self.line):
            todo = [sha]
            while todo:
                x = todo.pop()
                if x in self.parents and x not in self.lands:
                    self.lands[x] = i
                    self.brings[i].add(x)
                    todo += self.parents[x]
        self.ignored = self._ignored()
        self.shallow = git(repo, "rev-parse", "--is-shallow-repository").strip() == "true"
        self.touched, self.read_from, self.reading = {}, len(self.line), threading.Lock()
        self.changed = {}

    def _ignored(self):
        """Commits the repo says to look past (bulk reformatting), as its newest main lists them."""
        if not self.tip or not git(self.repo, "ls-tree", "--name-only", self.tip, "--", ".git-blame-ignore-revs").strip():
            return set()
        words = git(self.repo, "cat-file", "blob", f"{self.tip}:.git-blame-ignore-revs").split()
        return {w for w in words if w in self.parents}

    def read_changes(self, start):
        """Learn the files every landing after `start` (a place in `line`) changed. One thread at a time: a narrower answer
        must never take the place of a wider one."""
        with self.reading:
            self._read_changes(start)

    def _read_changes(self, start):
        if start >= self.read_from or start + 1 >= len(self.line):
            return
        out = git(self.repo, "log", "-z", "--first-parent", "-m", "--name-only", "--no-renames", "--format=%x1e%H",
                  f"{self.line[start]}..{self.tip}")
        touched, now = {}, set()
        for part in out.split("\0"):
            if part.startswith("\x1e"):
                now = touched[self.place[part[1:41]]] = set()
            elif part.strip("\n"):
                now.add(part.lstrip("\n"))
        self.touched, self.read_from = touched, start  # whole, never filled in place: other threads look at it

    def change(self, sha):
        """patch_id of a commit on main, worked out once."""
        if sha not in self.changed:
            self.changed[sha] = patch_id(self.repo, sha)
        return self.changed[sha]

    def changes(self, i):
        """The code files landing i changed; none when all it brought is ignored."""
        own = {c for c in self.brings[i] if len(self.parents[c]) < 2}
        return set() if own and own <= self.ignored else {p for p in self.touched.get(i, ()) if is_code(p)}

    def files(self, rev, paths):
        """{path: size} of those that are ordinary files at rev."""
        found, paths = {}, sorted(paths)
        for i in range(0, len(paths), ARGS):
            for row in filter(None, git(self.repo, "ls-tree", "-z", "-l", "--full-tree", rev, "--", *paths[i:i + ARGS]).split("\0")):
                what, path = row.split("\t", 1)
                mode, _, _, size = what.split()
                if not mode.startswith("100"):
                    continue
                if not size.isdigit():  # "BAD": its contents are missing from the repo
                    raise GitFailed("ls-tree: a file's contents are missing")
                found[path] = int(size)
        return found

    def renames(self, a, b):
        parts = git(self.repo, "diff", "-z", "--name-status", "-M", "--diff-filter=R", "--no-ext-diff", "--no-textconv", a, b).split("\0")
        return dict(zip(parts[1::3], parts[2::3]))

    def owners(self, rev, path):
        """The commit each counted line of path came from, as git blame tells it."""
        skip = [x for sha in sorted(self.ignored) for x in ("--ignore-rev", sha)]
        out, sha = [], None
        for row in git(self.repo, "blame", "-w", "-M", "--no-textconv", "--line-porcelain", *skip, rev, "--", path).split("\n"):
            if row.startswith("\t"):
                if is_line(row[1:]):
                    out.append(sha)
            elif BLAMED.match(row):
                sha = row[:40]
        return out

    def added_to(self, shas):
        """{code file these commits added lines to: one of the commits that did}."""
        out = git(self.repo, "diff-tree", "--stdin", "-r", "--root", "--numstat", "-z", "--no-renames",
                  "--no-ext-diff", "--no-textconv", stdin="".join(f"{s}\n" for s in sorted(shas)))
        found, sha = {}, None
        for row in out.split("\0"):
            added, *rest = row.split("\t", 2)
            if not rest:
                sha = row
            elif added.isdigit() and int(added) and is_code(rest[-1]):
                found[rest[-1]] = sha
        return found

    def cut_off(self, shas):
        """Whether one of these is where a shallow clone starts: Git would call the whole project its work."""
        return self.shallow and any(not self.parents[s] for s in shas)


def known(repo, shas):
    """{sha: (author time, subject)} for those that are commits in repo, landed or not."""
    if not shas:
        return {}
    rows = git(repo, "cat-file", "--batch-check", stdin="".join(f"{s}\n" for s in sorted(shas))).split("\n")
    have = [r[:40] for r in rows if r[40:48] == " commit "]
    out = git(repo, "log", "-z", "--no-walk=unsorted", "--stdin", "--format=%H%x1f%at%x1f%s",
              stdin="".join(f"{s}\n" for s in have)) if have else ""
    rows = [r.split("\x1f", 2) for r in out.split("\0") if r]
    return {sha: (int(at), subject) for sha, at, subject in rows}


def patch_id(repo, sha, base=None):
    """What the commit changed (or all that changed since `base`), whatever it sits on; "" when nothing did."""
    diff = git(repo, "diff-tree", "-p", "--root", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", *([base] if base else []), sha)
    return git(repo, "patch-id", "--stable", stdin=diff).split(" ")[0]
