"""omp (pi's transcript format): its sessions and task sub-agents, nested ones too, and what its lines mean. It records
its own cost."""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

import json
import os
import re
import sys

from transcripts import (
    RECENT, RUN_LABEL, STALE, _abs, Dirty, edited, Env, error, first_line, Harness, metrics, mtime_ms, _parts, _pend,
    read, subagent, _text,
)

EDIT_HEAD = re.compile(r"^\[(.+?)#\w+\]")  # omp's edit input starts with [<path>#<hash>]


def omp_path(name: str, args: dict) -> str | None:
    if name == "edit":
        m = EDIT_HEAD.match(args.get("input") or "") if isinstance(args.get("input"), str) else None
        return m.group(1) if m else args.get("path")
    return args.get("path") if isinstance(args.get("path"), str) else None


def omp_label(name: str, args: dict, intent) -> str:
    """omp's own one-line intent for a call, else the tool and file."""
    if first_line(intent):
        return first_line(intent)
    if name == "bash":
        return RUN_LABEL
    p = omp_path(name, args)
    return f"{name.capitalize()} {os.path.basename(p)}" if p else name.capitalize()


def count_omp(u, st: dict) -> None:
    """omp records each request's tokens and its real cost."""
    if not isinstance(u, dict):
        return
    n = st["n"]
    tok = u.get("totalTokens") if isinstance(u.get("totalTokens"), int) else \
        sum(u.get(k) for k in ("input", "output", "cacheRead", "cacheWrite") if isinstance(u.get(k), int))
    n["tokens"] += tok
    usd = (u.get("cost") or {}).get("total") if isinstance(u.get("cost"), dict) else None
    if isinstance(usd, (int, float)):
        n["cost"] += usd
        n["priced"] += 1


def parse_omp(o: dict, st: dict, at: int) -> None:
    """One omp (pi format) line: written and edited paths, calls in flight with their intent, session_exit, usage and
    calls."""
    kind = o.get("type")
    if kind == "model_usage":  # side requests (titles): spend, not turns
        count_omp(o.get("usage"), st)
    elif kind == "session":
        st["cwd"] = o.get("cwd") or st.get("cwd")
    elif kind == "custom":
        d = o.get("data") if isinstance(o.get("data"), dict) else {}
        if o.get("customType") == "tool_execution_start":
            args = d.get("args") if isinstance(d.get("args"), dict) else {}
            _pend(st, d.get("toolCallId"), omp_label(str(d.get("toolName") or ""), args, d.get("intent") or args.get("i")))
        elif o.get("customType") == "session_exit":
            st["done"] = True
    elif kind == "message":
        m = o["message"] if isinstance(o.get("message"), dict) else {}
        if m.get("role") == "assistant":
            count_omp(m.get("usage"), st)
            for p in _parts(o):
                if p.get("type") != "toolCall":
                    continue
                st["n"]["tools"] += 1
                name, args = str(p.get("name") or ""), p.get("arguments") if isinstance(p.get("arguments"), dict) else {}
                if name in ("edit", "write"):
                    path = _abs(omp_path(name, args), st.get("cwd"))
                    if path:
                        st["edits"][path] = at
                _pend(st, p.get("id"), omp_label(name, args, p.get("intent") or args.get("i")))
        elif m.get("role") == "toolResult":
            st["pending"].pop(m.get("toolCallId"), None)
            d = m.get("details") if isinstance(m.get("details"), dict) else {}
            path = _abs(d.get("path"), st.get("cwd")) if m.get("toolName") in ("edit", "write") else None
            if path:
                st["edits"][path] = at


def omp_events(o: dict) -> list:
    t, m = o.get("type"), o.get("message") if isinstance(o.get("message"), dict) else {}
    if t == "model_change":
        return [("model", o.get("model"))]
    if t != "message":
        return []
    role = m.get("role")
    if role == "user":
        return [("task", _text(m.get("content")))]
    if role == "toolResult":
        return [("result", m.get("toolCallId"), not m.get("isError"), m.get("content"))]
    if role != "assistant":
        return []
    out = []
    for p in _parts(o):
        args = p.get("arguments") if isinstance(p.get("arguments"), dict) else {}
        if p.get("type") == "text" and isinstance(p.get("text"), str) and p["text"].strip():
            out.append(("say", p["text"]))
        elif p.get("type") == "toolCall":
            name = str(p.get("name") or "")
            out.append(("call", p.get("id"), name, args, omp_label(name, args, p.get("intent") or args.get("i")), omp_path(name, args)))
    return out


def omp_session(a: dict, env: Env) -> str | None:
    """The remembered session file of an ended omp (only one under ~/.omp/agent: a path out is ignored), else the
    session file of the omp under a's foreground pid (its tty's terminal-sessions pointer, line 2)."""
    given, root = a.get("session"), os.path.realpath(os.path.join(env.home, ".omp", "agent")) + os.sep
    if isinstance(given, str) and given.endswith(".jsonl") and os.path.realpath(given).startswith(root) and os.path.isfile(given):
        return given
    if not a.get("pid"):
        return None
    for p in env.procs(int(a["pid"])):
        ptr = os.path.join(env.home, ".omp", "agent", "terminal-sessions", p.tty or "")
        if p.tty and os.path.isfile(ptr):
            with open(ptr, encoding="utf-8") as f:
                lines = f.read().splitlines()
            if len(lines) > 1 and lines[1].endswith(".jsonl") and os.path.isfile(lines[1]):
                return lines[1]
    return None


def finished(log: str) -> bool:
    """omp 19 writes a finished sub-agent's result beside its log (<name>.md) and no session_exit line."""
    return os.path.isfile(log[:-6] + ".md")


def journal(log: str) -> bool:
    """omp's journal of file changes in a session folder (changes.jsonl, {"type":"change"} lines), not a sub-agent."""
    with open(log, "rb") as f:
        for line in f.read(65536).splitlines()[:8]:  # its first record (a cut or bad line skipped)
            try:
                first = json.loads(line)
            except ValueError:
                continue
            return isinstance(first, dict) and first.get("type") == "change"
    return False


def scan(a: dict, env: Env, cache: dict, dirty: Dirty) -> dict:
    """An omp agent: its tty -> ~/.omp/agent/terminal-sessions/<tty> (line 2: the session file) -> task sub-agents
    as <session without .jsonl>/<Task>.jsonl, nested ones a level down (<Task>/<Task.Sub>.jsonl); __* are omp's own."""
    session = omp_session(a, env)
    out = {"edited": [], "subagents": [], **metrics(None, None)}
    if not session:
        return out
    top = a.get("top")
    st = read(session, cache, parse_omp, mtime_ms(session), tail=True)
    out = {**out, "session": session, "edited": edited(st, top, dirty, env.now - RECENT), **metrics(st, "recorded")}
    root = session[:-6]
    for d, _, files in os.walk(root):
        for name in files:
            if not name.endswith(".jsonl") or name.startswith("__"):
                continue
            log = os.path.join(d, name)
            try:
                if journal(log):
                    continue
                mt = mtime_ms(log)
                st = read(log, cache, parse_omp, mt)
                # done: its session_exit (omp before 19), or its result beside its log (omp 19)
                running = not st.get("done") and not finished(log) and env.now - mt < STALE
                rel = os.path.relpath(log, root)[:-6]
                out["subagents"].append(subagent(rel, name[:-6], st, running, None, top, mt, dirty, "recorded"))
            except (OSError, ValueError) as ex:
                print(f"subagents: {log}: {type(ex).__name__}: {ex}", file=sys.stderr)
    return out


def locate(req: dict, sid: str, env: Env) -> dict:
    session = omp_session(req, env)
    if not session:
        return error("no-session", "Its agent's session isn't running any more.")
    log = os.path.join(session[:-6], sid + ".jsonl")
    return {"log": log if os.path.isfile(log) else None, "kind": "recorded",
            "meta": {"description": os.path.basename(sid), "finished": finished(log)}}


KINDS = {"read": "read", "edit": "edit", "write": "edit", "bash": "run", "grep": "search", "glob": "search",
         "find": "search", "ls": "search", "fetch": "web", "task": "agent"}
HARNESS = Harness(scan, locate, parse_omp, omp_events, "Its transcript is gone.", KINDS)
