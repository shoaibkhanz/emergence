"""omp: a running omp writes ~/.omp/agent/terminal-sessions/<tty> (its folder, then its session file), so the pane's
tty names the session exactly. A side chat is a fresh omp given the conversation as background (pi_format): never the
session file itself, which omp writes into on quit. It allows only omp's read and search tools; omp adds
write back to any --tools list (18.20.2), so always-ask makes it wait for the person's yes. No find: it needs a
judge model, and omp won't start at all when one isn't there (18.20.3)."""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

from sessions import omp_session

from . import pi_format


def locate(req: dict, env) -> dict:
    file, folder = omp_session(int(req["pid"]), env.home, env.procs)
    if not file:
        return {"error": {"code": "not-found", "message": "no ~/.omp/agent/terminal-sessions/<tty> for this pane"}}
    return {"session": {"harness": "omp", "id": pi_format.session_id(file), "file": file, "cwd": req.get("cwd") or folder},
            "confidence": "exact"}


def copy(req: dict, env) -> dict:
    return pi_format.copy(req, env, "omp", ["--tools", "read,grep,glob", "--approval-mode", "always-ask"])
