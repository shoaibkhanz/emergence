"""Codex: each thread is a rollout, ~/.codex/sessions/<y>/<m>/<d>/rollout-<time>-<thread id>.jsonl, whose first line
(session_meta) names its id and, for a sub-agent's, its parent. A running Codex holds its own rollout and its
sub-agents' open, so its session is the one of its own (no sub-agent's) that its codex process holds open: two of
its own is no answer, never a guess. From 0.180 a background server holds every terminal's: see
_served. A side chat is `codex fork <thread id>`, Codex's own copy of the conversation, in its read-only sandbox: a
command that would write stops and asks you first (checked live)."""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

import json
import os
import re

from sessions import codex_meta, codex_own, codex_served, codex_server, lstart_ms

THREAD = re.compile(r"^[0-9A-Za-z][0-9A-Za-z-]{0,63}$")  # a thread id (a UUID): never an option in argv
TAIL = 4 << 20  # its model: from the last turn_context in this much of its end
MODEL = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$")  # a model name: never an option in argv


def _codex(args: list[str]) -> bool:
    """Is it Codex: its program, or a path to it further on (`node …/bin/codex`, or a folder with a space, which ps
    splits)? Its tools aren't (an MCP server, `rg codex`): the files they hold open aren't its own."""
    return bool(args) and (os.path.basename(args[0]).startswith("codex")
                           or any("/" in a and os.path.basename(a) in ("codex", "codex.js") for a in args[1:]))


def _sessions(files) -> list:
    return [(f, tid) for f in files if THREAD.match(tid := str(codex_meta(f).get("id") or ""))]


def _served(server: int, mine: list, cwd: str, env) -> tuple:
    """This pane's session among those Codex's background server holds open, as ([(file, id)], is it certain): the one
    begun in its folder since its Codex started, else the one its command resumed. Several, or another Codex in the
    folder (this one may have no session yet): the newest, not certain."""
    args, held = [a for p in mine for a in p.args], env.files([server])
    fork = "fork" in args
    since = lstart_ms(env.run(["env", "LC_ALL=C", "ps", "-o", "lstart=", "-p", str(mine[0].pid)])[1])
    begun = _sessions(codex_served(held, env.home, cwd, since, args if fork else (None,)))
    named = [] if fork else [x for x in _sessions(codex_own(held, env.home)) if x[1] in args]
    if not begun:
        return named, True
    if len(begun) > 1 or named:
        return begun[-1:], False
    pids = {p.pid for p in mine}
    others = [p.pid for p in ([] if fork else env.procs(1)) if p.tty and p.pid not in pids and _codex(p.args) and "fork" not in p.args]
    # Its folder is among the files a process holds open.
    beside = any(os.path.realpath(f) == os.path.realpath(cwd) for f in (env.files(others) if others else []))
    return begun, not beside


def locate(req: dict, env) -> dict:
    cwd = req.get("cwd") or ""
    if not req.get("pid"):
        return {"error": {"code": "not-found", "message": "no process for this pane"}}
    mine = [p for p in env.procs(int(req["pid"])) if _codex(p.args)]
    own, exact = _sessions(codex_own(env.files([p.pid for p in mine]) if mine else [], env.home)), True
    server = codex_server(env.home) if mine and not own else None
    if server:
        own, exact = _served(server, mine, cwd, env)
    if len(own) != 1:
        return {"error": {"code": "not-found", "message": "several Codex sessions open in this pane" if own else
                          "no Codex session open in this pane"}}
    f, tid = own[0]
    return {"session": {"harness": "codex", "id": tid, "file": f, "cwd": cwd}, "confidence": "exact" if exact else "guess"}


def model(path: str) -> str | None:
    """The model its last turn used (its last turn_context), so the copy talks to the same one."""
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            f.seek(max(0, size - TAIL))
            lines = f.read().splitlines()
    except OSError:
        return None
    for line in reversed(lines):
        if b'"turn_context"' not in line:
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        m = (o.get("payload") or {}).get("model") if isinstance(o, dict) and isinstance(o.get("payload"), dict) else None
        if isinstance(m, str) and MODEL.match(m):
            return m
    return None


def copy(req: dict, env) -> dict:
    s = req["session"]
    if not THREAD.match(str(s.get("id") or "")):
        return {"error": {"code": "bad-request", "message": "expected a Codex thread id"}}
    cwd, m = s.get("cwd") or "", model(s["file"]) if isinstance(s.get("file"), str) else None
    return {"launch": {"argv": ["codex", "fork", "--sandbox", "read-only", *(["-m", m] if m else []), *(["-C", cwd] if cwd else []), s["id"]],
                       "cwd": cwd}}
