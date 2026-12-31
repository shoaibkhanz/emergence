"""Where each harness keeps the session a process is on. One place, because these are the harnesses' own facts, mostly
undocumented: when one changes, it changes for side chats, the status bar (through side) and the Agents graph at once.
Each caller keeps its own rule for when nothing is certain. Source of truth: shared/; copies are made by
scripts/sync-shared.sh and checked in CI. `procs`: pid -> that pid's Proc, then its descendants'."""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

import glob
import json
import os
import re
import sys
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime

FIRST = 4 << 20  # a Codex rollout's first line carries its instructions: tens of KB
CLAUDE_ID = re.compile(r"[A-Za-z0-9-]{1,64}")  # a Claude Code session id: a path part, never a path
JOB_ID = re.compile(r"[A-Za-z0-9_.:-]{1,128}")  # a background job's (its form isn't documented): only ever compared


@dataclass(frozen=True)
class Proc:
    pid: int
    args: list[str] = field(default_factory=list)
    tty: str | None = None


def procs_from(ps: str, pid: int) -> list[Proc]:
    """`ps -axo pid=,ppid=,tty=,args=` text (args= may be left out) -> pid and its descendants, breadth-first."""
    rows, kids = {}, {}
    for line in ps.splitlines():
        parts = line.split(None, 3)
        if len(parts) < 3 or not parts[0].isdigit() or not parts[1].isdigit():
            continue
        p = int(parts[0])
        rows[p] = Proc(p, parts[3].split() if len(parts) > 3 else [], None if parts[2] in ("??", "-") else parts[2])
        kids.setdefault(int(parts[1]), []).append(p)
    out, todo = [], deque([pid])
    while todo:
        p = todo.popleft()
        if p in rows:
            out.append(rows[p])
        todo.extend(kids.get(p, []))
    return out


def under(path, *root: str) -> bool:
    """Is path an existing .jsonl inside that folder, links followed?"""
    return isinstance(path, str) and path.endswith(".jsonl") and os.path.isfile(path) \
        and os.path.realpath(path).startswith(os.path.realpath(os.path.join(*root)) + os.sep)


def _record(path: str) -> dict:
    """A ~/.claude/sessions/<pid>.json, {} when there is none, or (said on stderr) it's damaged."""
    try:
        with open(path, encoding="utf-8") as f:
            r = json.load(f)
    except (FileNotFoundError, IsADirectoryError):
        return {}
    except (OSError, ValueError, RecursionError) as e:
        print(f"sessions: {path}: {type(e).__name__}", file=sys.stderr)
        return {}
    return r if isinstance(r, dict) else {}


def _background(job, home: str, procs) -> tuple | None:
    """(process, record) of the background session that has this job (a record's parkedJobId), else None. Its process
    may be outside the terminal's tree. These fields are Claude Code's own and may be left behind: only one "bg" record
    may have that jobId, under its own pid, running now."""
    if not isinstance(job, str) or not JOB_ID.fullmatch(job):
        return None
    found = [(f, r) for f in glob.glob(os.path.join(glob.escape(home), ".claude", "sessions", "*.json"))
             if (r := _record(f)).get("kind") == "bg" and r.get("jobId") == job]
    if len(found) != 1:
        return None
    f, r = found[0]
    pid, sid = r.get("pid"), r.get("sessionId")
    if type(pid) is not int or os.path.basename(f) != f"{pid}.json" or not isinstance(sid, str) or not CLAUDE_ID.fullmatch(sid):
        return None
    return next(((p, r) for p in procs(pid) if p.pid == pid), None)


def claude_owner(pid: int, home: str, procs) -> tuple:
    """(the process, its session record) of the session the Claude Code under this pid shows: the background session
    it's parked on, else its own; (None, None) without one. The first process with a record is the pane's, also when
    that record is damaged: one below it is another Claude Code that it runs."""
    for p in procs(pid):
        f = os.path.join(home, ".claude", "sessions", f"{p.pid}.json")
        if os.path.exists(f):
            own = _record(f)
            return (_background(own.get("parkedJobId"), home, procs) or (p, own)) if own else (None, None)
    return None, None


def codex_meta(path: str) -> dict:
    """A rollout's own session_meta (its first line), {} if it isn't one."""
    try:
        with open(path, "rb") as f:
            o = json.loads(f.readline(FIRST))
    except (OSError, ValueError):
        return {}
    p = o.get("payload") if isinstance(o, dict) and o.get("type") == "session_meta" else None
    return p if isinstance(p, dict) else {}


def codex_rollout(path, home: str) -> bool:
    return under(path, home, ".codex", "sessions") and os.path.basename(path).startswith("rollout-")


def codex_own(files, home: str) -> list:
    """Of the files a Codex holds open, its own rollouts, sorted: not its sub-agents', which it holds open too."""
    def own(f):
        meta = codex_meta(f) if codex_rollout(f, home) else {}
        return bool(meta) and not (isinstance(meta.get("source"), dict) and "subagent" in meta["source"])
    return [f for f in sorted(set(files)) if own(f)]


def lstart_ms(text: str) -> int | None:
    """`LC_ALL=C ps -o lstart` ("Sat Dec 12 03:18:40 2026", local time) -> epoch ms. A fixed start, unlike etime,
    so a scan's answer doesn't change between runs."""
    try:
        return int(time.mktime(time.strptime(" ".join(text.split()), "%a %b %d %H:%M:%S %Y")) * 1000)
    except (ValueError, OverflowError):
        return None


def codex_server(home: str) -> int | None:
    """Codex 0.180 and later runs every terminal's session in one background server, which holds their rollouts open
    in the terminals' place. Its pid, None without one."""
    try:
        with open(os.path.join(home, ".codex", "app-server-daemon", "daemon.pid"), encoding="utf-8") as f:
            pid = json.load(f).get("pid")
    except (OSError, ValueError, AttributeError):
        return None
    return pid if isinstance(pid, int) and pid > 1 else None


def codex_served(files, home: str, cwd, since, parents=(None,)) -> list:
    """Of the files Codex's server holds open, the rollouts that can be those of a Codex started in cwd at `since` (ms),
    oldest first. One begun before it is another's, or ended: the server keeps those open too. A fork is a side chat's:
    left out, unless `parents` (the ids the fork's own command names) has the session it was copied from.
    shortcut: a session resumed from Codex's own list began earlier, so it isn't found; when Codex records a terminal's."""
    out = []
    for f in codex_own(files, home) if cwd and since else []:
        meta = codex_meta(f)
        try:
            at = datetime.fromisoformat(str(meta.get("timestamp")).replace("Z", "+00:00")).timestamp() * 1000
            here = os.path.realpath(str(meta.get("cwd"))) == os.path.realpath(cwd)
        except ValueError:
            continue
        if at >= since and here and meta.get("forked_from_id") in parents:
            out.append((at, f))
    return [f for _, f in sorted(out)]


def omp_session(pid: int, home: str, procs) -> tuple:
    """(session file, its folder) the omp under this pid is on, by its terminal's pointer; (None, None) without one."""
    for p in procs(pid):
        ptr = os.path.join(home, ".omp", "agent", "terminal-sessions", p.tty or "")
        if not p.tty or not os.path.isfile(ptr):
            continue
        with open(ptr, encoding="utf-8") as f:
            lines = f.read().splitlines()
        if len(lines) > 1 and lines[1].endswith(".jsonl") and os.path.isfile(lines[1]):
            return lines[1], lines[0]
    return None, None


def pi_folder(home: str, cwd: str) -> str:
    """Where pi keeps a folder's sessions: pi's own naming (session-manager.js)."""
    return os.path.join(home, ".pi", "agent", "sessions", "--" + re.sub(r"[/\\:]", "-", re.sub(r"^[/\\]", "", cwd)) + "--")


def session_flag(args: list[str], *names: str) -> str | None:
    """What a command line gives for --session (or another of `names`), as two words or --session=…"""
    for i, a in enumerate(args):
        if a in ("--session", *names) and i + 1 < len(args):
            return args[i + 1]
        if a.startswith("--session="):
            return a.split("=", 1)[1]
    return None
