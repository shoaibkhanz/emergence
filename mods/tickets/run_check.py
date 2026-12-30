"""Runs one check of a ticket that the person approved, and leaves its result for Emergence (worker.js) to take.

run_check.py <data folder> <ticket> <{"n", "cmd", "on", "cwd", "limit"}>

It goes on by itself, so a reload of Herdr doesn't lose the check or start it twice: while it runs it holds
<ticket>.lock, and it ends by writing <ticket>.ran. Called again meanwhile, or before that was taken, it only exits
with BUSY. A result is about one commit, so the folder has to be on it, unchanged, before and after.

shortcut: a filter or a program of the agent's own can still hide what it does (it runs with your rights, as the check
itself does), and a program that leaves the check's process group outlives it. Run checks in a sandbox if that bites."""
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
BUSY = 3  # exit code
STARTS = 3  # times one check is started, when it dies before it says how it went
GIT = ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.ignoreStat=false", "-c", "safe.bareRepository=explicit"]
GIT_LIMIT = 120  # seconds
CODES = re.compile(r"\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|.)")
HIDDEN = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")


def end(group):
    for sign in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(group, sign)
        except OSError:
            return  # nothing of it is left
        time.sleep(0.2)


def git(check, env, *args):
    # A group of its own: what Git starts (a filter of the repository's) ends with it.
    child = subprocess.Popen([*GIT, "-C", check["cwd"], "--work-tree", check["cwd"], *args], env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    try:
        out, _ = child.communicate(timeout=check.get("git", GIT_LIMIT))
    except subprocess.TimeoutExpired:
        end(child.pid)
        child.communicate()
        raise
    if child.returncode:
        raise subprocess.CalledProcessError(child.returncode, args)
    return out


def moved(check, env):
    """Why the folder isn't what was handed in, or None. What a check leaves behind (new files) isn't the work."""
    try:
        if git(check, env, "rev-parse", "HEAD").strip() != check["on"]:
            return "The folder isn't on that commit any more."
        # Against an index made from the commit: the folder's own can be told to overlook a file.
        with tempfile.TemporaryDirectory() as folder:
            fresh = {**env, "GIT_INDEX_FILE": os.path.join(folder, "index")}
            git(check, fresh, "read-tree", "HEAD")
            if git(check, fresh, "status", "--porcelain", "--untracked-files=no", "--ignore-submodules=none", "--", ".", ":(exclude).ticket"):
                return "Files in the folder changed after they were handed in."
    except (OSError, subprocess.SubprocessError):
        return "Git couldn't read its folder."
    return None


def born(pid):
    return subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()


def is_stopped(ticket):
    try:
        with open(ticket) as file:
            return json.load(file)["events"][-1]["type"] == "stopped"
    except (OSError, ValueError, LookupError, TypeError):
        return False


def printed(out):
    size = out.seek(0, os.SEEK_END)
    out.seek(max(0, size - KEEP * 8))
    text = HIDDEN.sub("", CODES.sub("", out.read().decode("utf-8", "replace").replace("\r\n", "\n")))
    return text.strip()[-KEEP:].strip()


def run(check, ticket, note):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    why = moved(check, env)
    if why:
        return {"got": "untried", "out": None, "why": why}
    with tempfile.TemporaryFile() as out:
        began, stopped = time.monotonic(), None
        # A group of its own: what the command starts there (a server) ends with it.
        child = subprocess.Popen(["sh", "-c", check["cmd"]], cwd=check["cwd"], env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=out, start_new_session=True)
        note(child.pid)
        looked = began
        while child.poll() is None and not stopped:
            time.sleep(0.05)
            if time.monotonic() - began > check["limit"]:
                stopped = "Stopped: it was still running after its time limit."
            elif os.fstat(out.fileno()).st_size > PRINTED_MAX:
                stopped = "Stopped: it printed too much."
            elif time.monotonic() - looked > 1:
                looked = time.monotonic()
                stopped = "Stopped, with its ticket." if is_stopped(ticket) else None
        end(child.pid)
        child.wait()
        words = "\n\n".join(filter(None, [printed(out), stopped]))
    why = moved(check, env)
    return {"got": "untried" if why else "passed" if child.returncode == 0 and not stopped else "failed", "out": words or None, "why": why}


def write(path, result):
    with open(f"{path}.new", "w") as file:
        json.dump(result, file)
    os.replace(f"{path}.new", path)


def main():
    folder, ticket, check = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    ran, about = os.path.join(folder, f"{ticket}.ran"), {k: check[k] for k in ("n", "cmd", "on")}
    lock = open(os.path.join(folder, f"{ticket}.lock"), "a+")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return BUSY
    if os.path.exists(ran):
        return BUSY

    # What runs is written in the lock's file, for the next one if this one is killed.
    def note(what):
        lock.truncate(0)
        lock.write(json.dumps(what) if what else "")
        lock.flush()

    lock.seek(0)
    try:
        last = json.loads(lock.read())
    except ValueError:
        last = {}
    if last.get("pid") and last["born"] and born(last["pid"]) == last["born"]:
        end(last["pid"])
    times = last["times"] + 1 if last.get("about") == about else 1
    if times > STARTS:
        write(ran, {**about, "got": "untried", "out": None, "why": f"It was started {STARTS} times, and never finished."})
        return note(None)
    note({"about": about, "times": times})
    if os.fork():
        return 0  # the child has the lock too
    os.setsid()
    nothing = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(nothing, fd)
    try:
        result = run(check, os.path.join(folder, f"{ticket}.json"), lambda pid: note({"about": about, "times": times, "pid": pid, "born": born(pid)}))
    except Exception as error:  # it has to say something, or the ticket would wait for ever
        result = {"got": "untried", "out": None, "why": f"It couldn't be started: {error}"}
    write(ran, {**about, **result})
    note(None)


if __name__ == "__main__":
    sys.exit(main())
