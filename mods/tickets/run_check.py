"""Runs one check of a ticket that the person approved, and leaves its result for Emergence (worker.js) to take.

run_check.py <data folder> <name> <{"ticket", "n", "cmd", "on", "cwd", "limit"}>

A result is about one commit, so the folder has to be on it, unchanged, before and after."""
import json
import os
import subprocess
import sys
import tempfile

import job

KEEP = 4000  # characters of what it printed: the end


def moved(check, env):
    """Why the folder isn't what was handed in, or None. What a check leaves behind (new files) isn't the work."""
    limit = check.get("git", job.GIT_LIMIT)
    try:
        if job.git(check["cwd"], env, "rev-parse", "HEAD", limit=limit).strip() != check["on"]:
            return "The folder isn't on that commit any more."
        # Against an index made from the commit: the folder's own can be told to overlook a file.
        with tempfile.TemporaryDirectory() as folder:
            fresh = {**env, "GIT_INDEX_FILE": os.path.join(folder, "index")}
            job.git(check["cwd"], fresh, "read-tree", "HEAD", limit=limit)
            if job.git(check["cwd"], fresh, "status", "--porcelain", "--untracked-files=no", "--ignore-submodules=none", "--", ".", ":(exclude).ticket", limit=limit):
                return "Files in the folder changed after they were handed in."
    except (OSError, subprocess.SubprocessError):
        return "Git couldn't read its folder."
    return None


def untried(why):
    return {"got": "untried", "out": None, "why": why}


def run(check, ticket, note):
    env = job.clean_env()
    why = moved(check, env)
    if why:
        return untried(why)
    code, words = job.run(["sh", "-c", check["cmd"]], check["cwd"], env, check["limit"], ticket, note, KEEP)
    why = moved(check, env)
    return {"got": "untried" if why else "passed" if code == 0 else "failed", "out": words or None, "why": why}


if __name__ == "__main__":
    folder, name, check = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    ticket = os.path.join(folder, f"{check['ticket']}.json")
    sys.exit(job.once(folder, name, {k: check[k] for k in ("n", "cmd", "on")}, lambda note: run(check, ticket, note), untried))
