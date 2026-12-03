"""The focused agent's context, for the status bar: the tokens its last request held, and where it compacts.

`python3 context.py --json '{"harness", "pid", "cwd"}'` prints one line: {harness, model, used, point, window,
estimate, source, set_by} or {harness, error}. Claude Code and omp only. The session is found by side's adapters
(mods/side); its file is read backwards from the end, at most LIMIT bytes. From it and the settings files only numbers,
the model id and the deciding key's name leave this file.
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
ENV_KEY = "CLAUDE_CODE_AUTO_COMPACT_WINDOW"  # beats every settings file
DEFAULT_AUTO = 400_000  # Claude Code's documented default: a 1M window compacts near 400K, a 200K one at 200K
CLAUDE_USAGE = ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
KEYS = {"claude": (b'"usage"', b"compact_boundary"), "omp": (b'"usage"', b'"compaction"')}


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


def tokens(v):
    """A window setting -> tokens: 400000, "400000", "400k", "1M"; else None ("auto" included)."""
    if isinstance(v, int) and not isinstance(v, bool):
        return v if v > 0 else None
    m = isinstance(v, str) and re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*([kKmM]?)\s*", v)
    return int(float(m.group(1)) * {"": 1, "k": 1000, "m": 1_000_000}[m.group(2).lower()]) if m else None


def _project(home: str, cwd) -> bool:
    return bool(cwd) and os.path.realpath(cwd) != os.path.realpath(home)


def claude_setting(home: str, cwd, model, environ) -> tuple:
    """(tokens or None, set_by): Claude Code's auto-compact window and what decided it. The env var first, then in
    the settings files (the project's settings.local.json, its settings.json, then ~/.claude/settings.json) an `env`
    entry for it, then modelSettings.<model>.autoCompactWindow, then autoCompactWindow. "auto" is the default."""
    if tokens(environ.get(ENV_KEY)):
        return tokens(environ[ENV_KEY]), ENV_KEY
    names = [".claude/settings.local.json", ".claude/settings.json"] if _project(home, cwd) else []
    files = [(f"the project's {n}", _json(os.path.join(cwd, n))) for n in names]
    files.append(("~/.claude/settings.json", _json(os.path.join(home, ".claude", "settings.json"))))
    keys = ((f"env.{ENV_KEY}", lambda s: _dict(s, "env").get(ENV_KEY)),
            (f"modelSettings.{model}.autoCompactWindow", lambda s: _dict(_dict(s, "modelSettings"), model).get("autoCompactWindow")),
            ("autoCompactWindow", lambda s: s.get("autoCompactWindow")))
    for key, get in keys:
        for label, s in files:
            v = get(s)
            if tokens(v):
                return tokens(v), f"{key} in {label}"
            if v == "auto":
                return None, f"{key} auto in {label}"
    return None, "Claude Code's default"


def claude_point(auto, used: int, window) -> tuple:
    """(point, source): an estimate of where Claude Code compacts. Its auto-compact window (else the documented
    default) less the buffer; once used is past that, the model's full window less the buffer. (None, why) with neither."""
    why = f"autoCompactWindow {auto // 1000}k, less {BUFFER // 1000}k" if auto else None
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


def omp_value(path: str, key: str):
    """compaction.<key>'s number in an omp config.yml, or None."""
    try:
        with open(path, encoding="utf-8") as f:
            block = re.search(r"^compaction:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)", f.read(), re.M)
    except OSError:
        return None
    m = block and re.search(rf"^[ \t]+{key}:[ \t]*(-?\d+(?:\.\d+)?)", block.group(1), re.M)
    return float(m.group(1)) if m else None


def omp_setting(home: str, cwd) -> tuple:
    """(key, value, set_by): compaction.thresholdTokens, then thresholdPercent, each in the project's .omp/config.yml
    then ~/.omp/agent/config.yml; a file that sets one to 0 or less unsets it. (None, None, "omp's default")."""
    files = ([("the project's .omp/config.yml", os.path.join(cwd, ".omp", "config.yml"))] if _project(home, cwd) else [])
    files.append(("~/.omp/agent/config.yml", os.path.join(home, ".omp", "agent", "config.yml")))
    for key in ("thresholdTokens", "thresholdPercent"):
        for label, path in files:
            v = omp_value(path, key)
            if v is not None and v > 0:
                return key, v, f"compaction.{key} in {label}"
            if v is not None:
                break
    return None, None, "omp's default"


def omp_point(window, key, value) -> tuple:
    """(point, source): where omp compacts, exactly: compaction.thresholdTokens (below the window), else window ×
    thresholdPercent, else omp's default."""
    if not window:
        return None, "no window for this model in ~/.omp/agent/models.db"
    if key == "thresholdTokens":
        return min(window - 1, int(value)), f"compaction.thresholdTokens {int(value) // 1000}k"
    if key:
        return int(window * value / 100), f"compaction.thresholdPercent {value:g}%"
    return window - max(window * 15 // 100, 16384), "omp's default, 15% below the window"


def read(req: dict, env, environ=None) -> dict:
    h = req.get("harness")
    if h not in KEYS:
        return {"harness": h, "error": "not read for this agent"}
    found = side.handle("locate", {"harness": h, "pid": req.get("pid"), "cwd": req.get("cwd")}, env)
    err = found.get("error")
    if err:
        return {"harness": h, "error": "couldn't look up its session" if err.get("code") == "internal" else err.get("message")}
    s = found["session"]
    path = s.get("file") or (glob.glob(os.path.join(env.home, ".claude", "projects", "*", f"{s.get('id')}.jsonl")) or [None])[0]
    try:
        used, model = scan(path, h)
    except (OSError, TypeError):
        return {"harness": h, "error": "couldn't read its session"}
    if not isinstance(used, int):
        return {"harness": h, "error": f"no usage in the last {LIMIT >> 20} MB of its session"}
    cwd = req.get("cwd") if isinstance(req.get("cwd"), str) else None
    if h == "claude":
        name, window = model, claude_window(env.home, model)
        auto, set_by = claude_setting(env.home, cwd, model, environ or {})
        point, why = claude_point(auto, used, window)
    else:
        provider, name = (model or [None, None])[:2]
        window = omp_window(env.home, provider, name)
        key, value, set_by = omp_setting(env.home, cwd)
        point, why = omp_point(window, key, value)
    return {"harness": h, "model": name if isinstance(name, str) else None, "used": used, "point": point,
            "window": window, "estimate": h == "claude", "source": why, "set_by": set_by}


if __name__ == "__main__":
    print(json.dumps(read(json.loads(sys.argv[sys.argv.index("--json") + 1]), side.real_env(), os.environ)))
