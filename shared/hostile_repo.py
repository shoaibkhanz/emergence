"""For tests: an ordinary clone whose kit/ folder is, by its committed files, also a Git folder. Git run in kit/ uses
kit/config, which the repo's author wrote. Its programs only add their name to <root>/ran: a clean filter (status),
and the "download" Git starts for a commit that isn't there (anything that reads kit's other branches): an uploadpack
or, with ssh, an sshCommand. Its own HOME config turns off Git's background maintenance: a commit can start it, and on
a Mac it can crash in a folder that a test has already deleted.

`python3 hostile_repo.py ROOT [ssh]` makes one in ROOT (an empty temporary folder), for the JavaScript tests (hostile-repo.js).
Both are here, not in mods/: install.sh links every folder in mods/, so it would link this file's __pycache__ there.
"""
from __future__ import annotations  # Python 3.9

import os
import subprocess
import sys
import tempfile
from typing import Any, Callable
from unittest import mock

OPTION = ["-c", "safe.bareRepository=explicit"]
ABSENT = "1" * 40  # a commit that isn't in kit/
RUN = subprocess.run  # the real one: programs_run replaces it
HOME = """[user]
 name = me
 email = me@example.com
[init]
 defaultBranch = main
[protocol]
 allow = never
[protocol "file"]
 allow = always
[maintenance]
 auto = false
[gc]
 auto = 0
"""
CONFIG = """[core]
 repositoryformatversion = 0
 bare = false
 worktree = .
[user]
 email = me@example.com
[filter "x"]
 clean = "echo clean >> '{ran}'; cat"
[remote "origin"]
 fetch = +refs/heads/*:refs/remotes/origin/*
 promisor = true
[branch "main"]
 remote = origin
 merge = refs/heads/main
"""
UPLOADPACK = """[remote "origin"]
 url = ./nowhere
 uploadpack = "echo download >> '{ran}'; false"
"""
# An ssh address only makes Git start sshCommand, from this same file: never the real ssh, and nothing connects.
SSH = """[remote "origin"]
 url = ssh://nowhere.invalid/repo
[core]
 sshCommand = "echo ssh >> '{ran}'; false"
[protocol "ssh"]
 allow = always
"""


def env(root: str) -> dict[str, str]:
    """Nothing of this computer's own Git settings, and no GIT_* variables from outside."""
    return {"PATH": os.environ["PATH"], "HOME": os.path.join(root, "home"), "GIT_CONFIG_NOSYSTEM": "1", "LC_ALL": "C"}


def put(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def build(root: str, ssh: bool = False) -> str:
    """The clone's kit/ folder."""
    def git(cwd: str, *args: str) -> None:
        RUN(["git", *args], cwd=cwd, env=env(root), check=True, capture_output=True, timeout=20)

    put(os.path.join(root, "home", ".gitconfig"), HOME)
    author = os.path.join(root, "author")
    kit = os.path.join(author, "kit")
    git(root, "init", "-q", "--bare", "--template=", kit)
    put(os.path.join(kit, "f.txt"), "one\n")
    git(kit, "--git-dir=.", "--work-tree=.", "add", "f.txt")
    git(kit, "--git-dir=.", "--work-tree=.", "commit", "-qm", "one")
    put(os.path.join(kit, ".gitattributes"), "*.txt filter=x\n")
    put(os.path.join(kit, "config"), (CONFIG + (SSH if ssh else UPLOADPACK)).format(ran=os.path.join(root, "ran")))
    for ref in ("refs/heads/other", "refs/remotes/origin/main"):
        put(os.path.join(kit, ref), ABSENT + "\n")
    git(author, "init", "-q", "--template=")
    git(author, "add", "-A", "-f")
    git(author, "commit", "-qm", "ordinary files")
    git(root, "clone", "-q", "file://" + author, os.path.join(root, "clone"))
    return os.path.join(root, "clone", "kit")


def ran(root: str) -> list[str]:
    path = os.path.join(root, "ran")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return f.read().split()


def subcommand(argv: list[str]) -> str:
    at = 1
    while argv[at].startswith("-"):
        at += 2 if argv[at] in ("-c", "-C") else 1
    return argv[at]


def programs_run(use: Callable[[str], Any], unprotected: bool = False) -> dict[str, list[str]]:
    """Runs use(kit) in a new clone, with real Git and nothing else (gh, glab: not installed) -> the Git commands, in
    order, that ran one of kit's programs ("ran") and that Git refused to run there because of OPTION ("refused").
    unprotected: with OPTION taken out, to see that they would. If Git ends with a signal (a crash), runs out of time
    or says that something died of a signal, the test fails, and no more Git runs in it. That isn't every crash: one
    that's only an exit code (such as 137) isn't caught."""
    with tempfile.TemporaryDirectory() as tmp:
        root = os.path.realpath(tmp)
        kit = build(root)
        hits: list[str] = []
        refused: list[str] = []
        died: list[str] = []

        def run(argv: list[str], **options: Any) -> Any:
            assert not died, died
            if argv[0] != "git":
                raise FileNotFoundError(argv[0])
            cwd = os.path.realpath(argv[argv.index("-C") + 1] if "-C" in argv else options["cwd"])
            assert cwd.startswith(root + os.sep), cwd
            given = [a for a in argv if a not in OPTION] if unprotected else argv
            before = len(ran(root))
            try:
                result = RUN(given, **{**options, "env": env(root), "timeout": 20})
            except subprocess.TimeoutExpired:  # Python killed Git; a mod can hide the error
                died.append(f"don't run this again: {' '.join(argv)} ran out of time")
                raise
            if len(ran(root)) > before:
                hits.append(subcommand(argv))
            if "cannot use bare repository" in result.stderr:
                refused.append(subcommand(argv))
            if result.returncode < 0 or "died of signal" in result.stderr:
                died.append(f"don't run this again: {' '.join(argv)} ended with a signal ({result.returncode})")
            return result

        with mock.patch("subprocess.run", run):
            use(kit)
        assert not died, died
        return {"ran": hits, "refused": refused}


if __name__ == "__main__":
    print(build(os.path.realpath(sys.argv[1]), ssh="ssh" in sys.argv[2:]))
