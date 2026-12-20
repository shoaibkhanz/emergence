"""Claude Code: a running claude writes ~/.claude/sessions/<pid>.json (sessionId, cwd); Herdr's foreground pid may
be a shell above it, so the process tree is walked. A side chat is a fresh session (empty screen, original untouched)
given the conversation as background: `--append-system-prompt-file` with the side-chat instruction, the latest
compaction summary and the most recent exchanges, plus the path of a plain-text digest of the whole conversation it
can read when asked about something older. Files, never argv: argv shows in `ps`. Always plan mode: a side chat never edits."""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

import glob
import json
import os
import re

from .chat import carried, digest, recent, write_chat  # noqa: F401 (digest, recent: tests)

CARRY = ("--model", "--effort")  # the copy talks to the same model; every other flag is dropped
SESSION_ID = re.compile(r"[A-Za-z0-9-]{1,64}")  # a Claude Code session id: a path part, never a path
JOB_ID = re.compile(r"[A-Za-z0-9_.:-]{1,128}")  # a background job's (its form isn't documented): only ever compared


def _record(path: str) -> dict:
    """A ~/.claude/sessions/<pid>.json, {} when it's missing or damaged."""
    try:
        with open(path, encoding="utf-8") as f:
            r = json.load(f)
    except (OSError, ValueError, RecursionError):
        return {}
    return r if isinstance(r, dict) else {}


def _background(job, env) -> tuple | None:
    """(process, record) of the background session that has this job (a record's parkedJobId), else None: only one
    running "bg" record with that jobId, under its own pid. Its process may be outside the pane's tree. Claude Code's
    own fields, undocumented; agent-graph's adapters/claude.py reads them the same way (shared/test_sessions.py)."""
    if not isinstance(job, str) or not JOB_ID.fullmatch(job):
        return None
    found = [(f, r) for f in glob.glob(os.path.join(env.home, ".claude", "sessions", "*.json"))
             if (r := _record(f)).get("kind") == "bg" and r.get("jobId") == job]
    if len(found) != 1:
        return None
    f, r = found[0]
    pid, sid = r.get("pid"), r.get("sessionId")
    if type(pid) is not int or os.path.basename(f) != f"{pid}.json" or not isinstance(sid, str) or not SESSION_ID.fullmatch(sid):
        return None
    return next(((p, r) for p in env.procs(pid) if p.pid == pid), None)


def owner(pid, env) -> tuple:
    """(the process, its session record) of the session the Claude Code under this pid shows: the background session
    it's parked on, else its own; (None, None) without one. The first process with a record is the pane's, also when
    that record is damaged: one below it is another Claude Code that it runs."""
    for p in env.procs(int(pid)):
        f = os.path.join(env.home, ".claude", "sessions", f"{p.pid}.json")
        if os.path.exists(f):
            own = _record(f)
            return (_background(own.get("parkedJobId"), env) or (p, own)) if own else (None, None)
    return None, None


def locate(req: dict, env) -> dict:
    _, s = owner(req["pid"], env)
    if not s or not s.get("sessionId"):
        return {"error": {"code": "not-found", "message": "no ~/.claude/sessions/<pid>.json under this pane"}}
    return {"session": {"harness": "claude", "id": s["sessionId"], "cwd": s.get("cwd") or req.get("cwd")},
            "confidence": "exact"}


def entries(lines) -> tuple:
    """Transcript lines -> ([(role, text)], latest compaction summary or None). Only what was said: no tool results,
    meta records, sidechains, slash-command wrappers or thinking; a tool use is one "[used <name>]" line."""
    out, summary = [], None
    for line in lines:
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if o.get("type") not in ("user", "assistant") or o.get("isSidechain") or o.get("isMeta"):
            continue
        c = (o.get("message") or {}).get("content")
        parts = [{"type": "text", "text": c}] if isinstance(c, str) else c if isinstance(c, list) else []
        for p in parts:
            if not isinstance(p, dict):
                continue
            if o["type"] == "user" and p.get("type") == "text":
                text = p.get("text") or ""
                if o.get("isCompactSummary"):
                    summary = text
                elif text.strip() and not text.startswith(("<command-", "<local-command-")):
                    out.append(("user", text))
            elif o["type"] == "assistant" and p.get("type") == "text" and (p.get("text") or "").strip():
                out.append(("agent", p["text"]))
            elif o["type"] == "assistant" and p.get("type") == "tool_use":
                out.append(("agent", f"[used {p.get('name')}]"))
    return out, summary


def copy(req: dict, env) -> dict:
    p, _ = owner(req["pid"], env)
    args = p.args if p and p.args else ["claude"]
    # ps splits a path with spaces (the desktop app's "…/Application Support/…"): then run claude from PATH
    prog = args[0] if "/" not in args[0] or os.path.exists(args[0]) else "claude"
    sid = req["session"]["id"]
    found = glob.glob(os.path.join(env.home, ".claude", "projects", "*", f"{sid}.jsonl"))
    if not found:  # the pid file exists from start, the transcript only from the first prompt
        return {"error": {"code": "not-found", "message": "this Claude session has no conversation yet"}}
    with open(found[0], encoding="utf-8") as f:
        es, summary = entries(f)
    bg = write_chat(sid, es, summary, req["dataDir"])
    argv = [prog, "--permission-mode", "plan", "--append-system-prompt-file", bg, *carried(args, CARRY)]
    return {"launch": {"argv": argv, "cwd": req["session"]["cwd"]}}
