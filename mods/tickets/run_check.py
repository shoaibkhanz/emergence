"""Runs one check of a ticket that the person approved, and leaves its result for Emergence (worker.js) to take.

run_check.py <data folder> <ticket> <{"n", "cmd", "on", "cwd", "limit"}>

It goes on by itself, so a reload of Herdr doesn't lose the check or start it twice: while it runs it holds
<ticket>.lock, and it ends by writing <ticket>.ran. Called again meanwhile, or before that was taken, it does nothing.
A result is about one commit, so the folder has to be on it, unchanged, before and after."""
import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import time

KEEP = 4000  # characters of what it printed: the end
PRINTED_MAX = 200_000_000  # bytes
GIT = ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit"]
CODES = re.compile(r"\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|.)")
HIDDEN = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")


def git(cwd, env, *args):
    return subprocess.run([*GIT, "-C", cwd, *args], env=env, capture_output=True, text=True, check=True).stdout


def moved(check, env):
    """Why the folder isn't what was handed in, or None. What a check leaves behind (new files) isn't the work."""
    try:
        if git(check["cwd"], env, "rev-parse", "HEAD").strip() != check["on"]:
            return "The folder isn't on that commit any more."
        if git(check["cwd"], env, "status", "--porcelain", "--untracked-files=no", "--", ".", ":(exclude).ticket"):
            return "Files in the folder changed after they were handed in."
    except (OSError, subprocess.CalledProcessError):
        return "Git couldn't read its folder."
    return None


def end(group):
    for sign in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(group, sign)
        except OSError:
            return  # nothing of it is left
        time.sleep(0.2)


def printed(out):
    size = out.seek(0, os.SEEK_END)
    out.seek(max(0, size - KEEP * 8))
    text = HIDDEN.sub("", CODES.sub("", out.read().decode("utf-8", "replace").replace("\r\n", "\n")))
    return text.strip()[-KEEP:].strip()


def run(check):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    why = moved(check, env)
    if why:
        return {"got": "untried", "out": None, "why": why}
    with tempfile.TemporaryFile() as out:
        began, stopped = time.monotonic(), None
        # A group of its own: what the command starts (an app, a server) ends with it.
        child = subprocess.Popen(["sh", "-c", check["cmd"]], cwd=check["cwd"], env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=out, start_new_session=True)
        while child.poll() is None and not stopped:
            time.sleep(0.05)
            if time.monotonic() - began > check["limit"]:
                stopped = "Stopped: it was still running after its time limit."
            elif os.fstat(out.fileno()).st_size > PRINTED_MAX:
                stopped = "Stopped: it printed too much."
        end(child.pid)
        child.wait()
        words = "\n\n".join(filter(None, [printed(out), stopped]))
    why = moved(check, env)
    return {"got": "untried" if why else "passed" if child.returncode == 0 and not stopped else "failed", "out": words or None, "why": why}


def main():
    folder, ticket, check = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    ran = os.path.join(folder, f"{ticket}.ran")
    lock = open(os.path.join(folder, f"{ticket}.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return  # one is running
    if os.path.exists(ran) or os.fork():
        return  # the child has the lock too
    os.setsid()
    nothing = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(nothing, fd)
    try:
        result = run(check)
    except Exception as error:  # it has to say something, or the ticket would wait for ever
        result = {"got": "untried", "out": None, "why": f"It couldn't be started: {error}"}
    with open(f"{ran}.new", "w") as file:
        json.dump({"n": check["n"], "cmd": check["cmd"], "on": check["on"], **result}, file)
    os.replace(f"{ran}.new", ran)


if __name__ == "__main__":
    main()
