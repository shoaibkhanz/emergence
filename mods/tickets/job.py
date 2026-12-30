"""Work that goes on by itself for a ticket: its checks (run_check.py) and its reviews (run_review.py).

A reload of Herdr doesn't lose a job or start it twice: while it runs it holds <name>.lock, and it ends by writing
<name>.ran. Started again meanwhile, or before that was taken, it only gives BUSY.

shortcut: a program that leaves the job's process group outlives it, and a filter the agent wrote in Git's settings can
hide a change (it runs with your rights, as a check does). Run them in a sandbox if that bites."""
import fcntl
import json
import os
import re
import signal
import subprocess
import tempfile
import time

BUSY = 3  # exit code
STARTS = 3  # times one job is started, when it dies before it says how it went
PRINTED_MAX = 200_000_000  # bytes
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


def clean_env():
    return {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}


def git(folder, env, *args, limit=GIT_LIMIT, out=subprocess.PIPE):
    # A group of its own: what Git starts (a filter of the repository's) ends with it.
    child = subprocess.Popen([*GIT, "-C", folder, "--work-tree", folder, *args], env=env, stdout=out, stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    try:
        said, _ = child.communicate(timeout=limit)
    except subprocess.TimeoutExpired:
        end(child.pid)
        child.communicate()
        raise
    if child.returncode:
        raise subprocess.CalledProcessError(child.returncode, args)
    return said


def plain(raw):
    """What a terminal would show of these bytes, without colours and keys."""
    return HIDDEN.sub("", CODES.sub("", raw.decode("utf-8", "replace").replace("\r\n", "\n"))).strip()


def tail(out, keep):
    size = out.seek(0, os.SEEK_END)
    out.seek(max(0, size - keep * 8))
    return plain(out.read())[-keep:].strip()


def is_stopped(ticket):
    try:
        with open(ticket) as file:
            return json.load(file)["events"][-1]["type"] == "stopped"
    except (OSError, ValueError, LookupError, TypeError):
        return False


def run(argv, cwd, env, limit, ticket, note, keep, apart=False):
    """Runs it to its end, or to its time limit, or until its ticket (that file) is stopped: its exit code (None: it was
    stopped), and the end of what it printed. apart: (what it answered, what else it said), as two."""
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as aside:
        began, stopped = time.monotonic(), None
        # A group of its own: what it starts there (a server) ends with it.
        child = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=aside if apart else out, start_new_session=True)
        note(child.pid)
        looked = began
        while child.poll() is None and not stopped:
            time.sleep(0.05)
            if time.monotonic() - began > limit:
                stopped = "Stopped: it was still running after its time limit."
            elif max(os.fstat(f.fileno()).st_size for f in (out, aside)) > PRINTED_MAX:
                stopped = "Stopped: it printed too much."
            elif time.monotonic() - looked > 1:
                looked = time.monotonic()
                stopped = "Stopped, with its ticket." if is_stopped(ticket) else None
        end(child.pid)
        child.wait()
        code, more = None if stopped else child.returncode, "\n\n".join(filter(None, [tail(aside if apart else out, keep), stopped]))
        return code, (tail(out, keep), more) if apart else more


def born(pid):
    return subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()


def write(path, result):
    with open(f"{path}.new", "w") as file:
        json.dump(result, file)
    os.replace(f"{path}.new", path)


def once(folder, name, about, work, failed):
    """Does work(note) in the background, unless it's at it already, and leaves its result with about in <name>.ran.
    failed(why): the result when it couldn't be done. Gives the exit code."""
    ran = os.path.join(folder, f"{name}.ran")
    lock = open(os.path.join(folder, f"{name}.lock"), "a+")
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
        write(ran, {**about, **failed(f"It was started {STARTS} times, and never finished.")})
        note(None)
        return 0
    note({"about": about, "times": times})
    if os.fork():
        return 0  # the child has the lock too
    os.setsid()
    nothing = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(nothing, fd)
    try:
        result = work(lambda pid: note({"about": about, "times": times, "pid": pid, "born": born(pid)}))
    except Exception as error:  # it has to say something, or the ticket would wait for ever
        result = failed(f"It couldn't be started: {error}")
    write(ran, {**about, **result})
    note(None)
    return 0
