"""The focused agent's context, for the status bar: the tokens its last request held, and where it compacts.

`python3 context.py --json '{"harness", "pid", "cwd"}'` prints one line: {harness, model, used, point, window,
estimate, source} or {harness, error}. Claude Code and omp only. The session is found by side's adapters (mods/side); its file
is read backwards from the end, at most LIMIT bytes, and only numbers and the model id leave this file.
`--sessions '[{address, harness, session}]'`: the same for the Agents list (agent-graph), by the sessions its scan found,
as {address: answer}.
"""
from __future__ import annotations  # stock macOS python3 is 3.9

import glob
import json
import os
import re
import sqlite3
import sys
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "side"))
import side  # noqa: E402

CHUNK = 256 << 10
LIMIT = 4 << 20  # the last usage record has been seen 380 KB from the end; single lines run past 1 MB
BUFFER = 33_000  # Claude Code compacts this far below its window
DEFAULT_AUTO = 400_000  # Claude Code's documented default: a 1M window compacts near 400K, a 200K one at 200K
CLAUDE_USAGE = ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
KEYS = {"claude": (b'"usage"', b"compact_boundary"), "omp": (b'"usage"', b'"compaction"')}
SESSION_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")  # a Claude Code session id: a path part, never a path


def backwards(path: str, chunk: int = CHUNK, limit: int = LIMIT):
    """The file's complete lines, last first, from at most `limit` bytes before its end."""
    with open(path, "rb") as f:
        end = pos = f.seek(0, 2)
        tail = b""
        while pos > 0 and end - pos < limit:
            step = min(chunk, pos)
            pos -= step
            f.seek(pos)
            lines = (f.read(step) + tail).split(b"\n")
            tail = lines[0]
            yield from reversed(lines[1:])
        if pos == 0:
            yield tail


def _dict(o, key) -> dict:
    v = o.get(key)
    return v if isinstance(v, dict) else {}


def claude_record(o: dict):
    if o.get("isSidechain"):
        return None
    if o.get("type") == "system" and o.get("subtype") == "compact_boundary":
        return "compaction", _dict(o, "compactMetadata").get("postTokens"), None
    m = _dict(o, "message")
    u = _dict(m, "usage")
    n = sum(u[k] for k in CLAUDE_USAGE if isinstance(u.get(k), int))
    return ("request", n, m.get("model")) if o.get("type") == "assistant" and n > 0 else None  # errors carry zeros


def omp_record(o: dict):
    if o.get("type") == "compaction":
        return "compaction", o.get("tokensAfter"), None
    m = _dict(o, "message")
    if o.get("type") != "message" or m.get("role") != "assistant":
        return None
    n = _dict(m, "contextSnapshot").get("promptTokens") or _dict(m, "usage").get("totalTokens")
    return ("request", n, [m.get("provider"), m.get("model")]) if isinstance(n, int) and n > 0 else None


def scan(path: str, harness: str, chunk: int = CHUNK, limit: int = LIMIT) -> tuple:
    """(used, model): the last request's tokens, or the size after a compaction that came after it; the model of that
    last request either way. (None, None) when neither is within the limit."""
    record, keys = (claude_record if harness == "claude" else omp_record), KEYS[harness]
    used, compacted = None, False
    for line in backwards(path, chunk, limit):
        if not any(k in line for k in keys):
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        kind, n, model = (isinstance(o, dict) and record(o)) or (None, None, None)
        if kind == "request":
            return (used if compacted else n), model
        if kind == "compaction" and not compacted:
            used, compacted = n, True
    return used, None


def _json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            o = json.load(f)
        return o if isinstance(o, dict) else {}
    except (OSError, ValueError):
        return {}


def claude_window(home: str, model: str):
    """The model's full window from Claude Code's model catalog cache (undocumented), or None. Some of its files name
    the model without one."""
    for f in sorted(glob.glob(os.path.join(home, ".claude", "cache", "model-catalog", "*.json"))):
        for m in _dict(_dict(_json(f), "catalog"), "config").get("models") or []:
            n = isinstance(m, dict) and m.get("id") == model and _dict(m, "runtime").get("max_input_tokens")
            if isinstance(n, int) and n > 0:
                return n
    return None


def claude_point(home: str, model, used: int, window) -> tuple:
    """(point, source): an estimate of where Claude Code compacts. Its autoCompactWindow (else the documented default)
    less the buffer; once used is past that, the model's full window less the buffer. (None, why) with neither."""
    s = _json(os.path.join(home, ".claude", "settings.json"))
    auto = _dict(_dict(s, "modelSettings"), model).get("autoCompactWindow") or s.get("autoCompactWindow")
    why = f"autoCompactWindow {auto // 1000}k, less {BUFFER // 1000}k" if isinstance(auto, int) else None
    if not why and isinstance(window, int):
        auto, why = min(window, DEFAULT_AUTO), f"Claude Code's default, less {BUFFER // 1000}k"
    if not why:
        return None, "no window known for this model"
    if used > auto - BUFFER and isinstance(window, int) and window > auto:
        return window - BUFFER, f"the model's full window, less {BUFFER // 1000}k"
    return auto - BUFFER, why


def omp_window(home: str, provider, model):
    db = os.path.join(home, ".omp", "agent", "models.db")
    try:
        con = sqlite3.connect(f"file:{urllib.request.pathname2url(db)}?mode=ro", uri=True, timeout=1)
        try:
            row = con.execute("select json_extract(m.value, '$.contextWindow') from model_cache, json_each(model_cache.models) m"
                              " where (provider_id = ? or provider_id like ? || ':%') and json_extract(m.value, '$.id') = ?"
                              " order by updated_at desc limit 1", (provider, provider, model)).fetchone()
        finally:
            con.close()
    except sqlite3.Error:
        return None
    return row[0] if row and isinstance(row[0], int) else None


def omp_threshold(home: str):
    try:
        with open(os.path.join(home, ".omp", "agent", "config.yml"), encoding="utf-8") as f:
            block = re.search(r"^compaction:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)", f.read(), re.M)
    except OSError:
        return None
    m = block and re.search(r"^[ \t]+thresholdPercent:[ \t]*(\d+(?:\.\d+)?)", block.group(1), re.M)
    return float(m.group(1)) if m else None


def omp_point(home: str, window) -> tuple:
    """(point, source): where omp compacts, exactly: window × compaction.thresholdPercent, else omp's default."""
    if not window:
        return None, "no window for this model in ~/.omp/agent/models.db"
    pct = omp_threshold(home)
    if pct:
        return int(window * pct / 100), f"compaction.thresholdPercent {pct:g}%"
    return window - max(window * 15 // 100, 16384), "omp's default, 15% below the window"


def claude_file(home: str, sid):
    return (glob.glob(os.path.join(home, ".claude", "projects", "*", f"{sid}.jsonl")) or [None])[0]


def read(req: dict, env) -> dict:
    h = req.get("harness")
    if h not in KEYS:
        return {"harness": h, "error": "not read for this agent"}
    found = side.handle("locate", {"harness": h, "pid": req.get("pid"), "cwd": req.get("cwd")}, env)
    err = found.get("error")
    if err:
        return {"harness": h, "error": "couldn't look up its session" if err.get("code") == "internal" else err.get("message")}
    s = found["session"]
    return numbers(req, s.get("file") or claude_file(env.home, s.get("id")), env)


def numbers(req: dict, path, env) -> dict:
    """The context in session file `path` of the agent req names ({harness}, as read's)."""
    h = req.get("harness")
    try:
        used, model = scan(path, h)
    except (OSError, TypeError):
        return {"harness": h, "error": "couldn't read its session"}
    if not isinstance(used, int):
        return {"harness": h, "error": f"no usage in the last {LIMIT >> 20} MB of its session"}
    if h == "claude":
        name, window = model, claude_window(env.home, model)
        point, why = claude_point(env.home, model, used, window)
    else:
        provider, name = (model or [None, None])[:2]
        window = omp_window(env.home, provider, name)
        point, why = omp_point(env.home, window)
    return {"harness": h, "model": name if isinstance(name, str) else None, "used": used, "point": point,
            "window": window, "estimate": h == "claude", "source": why}


def given_file(h, session, home: str):
    """A session as agent-graph's scan names it -> its file: Claude Code's by its id, omp's by its path, only under
    ~/.omp/agent. None for anything else."""
    if not isinstance(session, str):
        return None
    if h == "claude":
        return claude_file(home, session) if SESSION_ID.match(session) else None
    root = os.path.realpath(os.path.join(home, ".omp", "agent")) + os.sep
    return session if h == "omp" and session.endswith(".jsonl") and os.path.realpath(session).startswith(root) else None


def batch(reqs, env) -> dict:
    """The Agents list's (agent-graph): [{address, harness, session}] -> {address: read's answer}, by the session its scan
    found; nothing for an agent whose session isn't a file here, and one agent's failure is that agent's error."""
    out = {}
    for r in reqs if isinstance(reqs, list) else []:
        path = isinstance(r, dict) and isinstance(r.get("address"), str) and given_file(r.get("harness"), r.get("session"), env.home)
        if not path:
            continue
        try:
            out[r["address"]] = numbers(r, path, env)
        except Exception as e:  # noqa: BLE001 (a bad file is that agent's error, never the list's)
            out[r["address"]] = {"harness": r["harness"], "error": f"couldn't read its session ({type(e).__name__})"}
    return out


if __name__ == "__main__":
    if "--sessions" in sys.argv:
        print(json.dumps(batch(json.loads(sys.argv[sys.argv.index("--sessions") + 1]), side.real_env())))
    else:
        print(json.dumps(read(json.loads(sys.argv[sys.argv.index("--json") + 1]), side.real_env())))
