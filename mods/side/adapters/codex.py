"""Codex: each thread is a rollout, ~/.codex/sessions/<y>/<m>/<d>/rollout-<time>-<thread id>.jsonl, whose first line
(session_meta) names its id and, for a sub-agent's, its parent. A running Codex holds its own rollout and its
sub-agents' open, so its session is the one of its own (no sub-agent's) that its codex process holds open: two of
its own is no answer, never a guess. From 0.180 a background server holds every terminal's: then it's the one its
command names, else the newest begun in its folder since it started. A side chat is `codex fork <thread id>`, Codex's own copy of the conversation,
in its read-only sandbox: a command that would write stops and asks you first (checked live)."""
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


def locate(req: dict, env) -> dict:
    cwd = req.get("cwd") or ""
    if not req.get("pid"):
        return {"error": {"code": "not-found", "message": "no process for this pane"}}
    mine = [p for p in env.procs(int(req["pid"])) if _codex(p.args)]
    pids, exact = [p.pid for p in mine], True
    ids = lambda files: [(f, tid) for f in files if THREAD.match(tid := str(codex_meta(f).get("id") or ""))]
    own = ids(codex_own(env.files(pids) if pids else [], env.home))
    server = codex_server(env.home) if pids and not own else None
    if server:
        held = env.files([server])
        named = [x for x in ids(codex_own(held, env.home)) if any(x[1] in p.args for p in mine)]
        since = lstart_ms(env.run(["env", "LC_ALL=C", "ps", "-o", "lstart=", "-p", str(pids[0])])[1])
        fits = named or ids(codex_served(held, env.home, cwd, since))
        own, exact = fits[-1:], len(fits) == 1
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
