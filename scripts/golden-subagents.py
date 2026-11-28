"""The sub-agent reader's answers on real sessions, for refactors that must not change them.

    python3 scripts/golden-subagents.py <out.json> [--like <recorded.json>]
    python3 scripts/golden-subagents.py --compare <recorded.json> <now.json> [key,key…]

Runs mods/agent-graph/subagents.py --json, then --detail and --step for a few sub-agents of each, and writes the
requests and every answer to one JSON file. The requests: the Agents graph's remembered ended Claude agents (shared
"agent-graph.ended") and omp sessions with sub-agents, nested ones first, all untouched for a day, so their
transcripts no longer change. --like asks exactly what a recorded file asked: the sample can't drift as agents end.
Each run has a throwaway cache (the panel's own is untouched) and no git (GIT_DIR points nowhere): `dirty` follows
whatever is uncommitted right now; its own unit tests cover it. Two runs on the same code are byte-identical;
scripts/verify.sh compares a run with the one recorded by --record-golden. --compare ignores the keys named (a change
meant to add or alter them: GOLDEN_IGNORE=bare scripts/verify.sh), so a pass proves nothing else moved, and prints the
first path that differs. PYTHON picks the interpreter the reader runs under (/usr/bin/python3: stock macOS 3.9).
"""
from __future__ import annotations

import glob
import json
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
READER = os.path.join(ROOT, "mods", "agent-graph", "subagents.py")
SHARED = os.path.expanduser("~/.config/herdr-app/shared.json")
OMP = os.path.expanduser("~/.omp/agent/sessions")
AGENTS, SUBS, STEPS = 8, 3, 3  # of each harness; sub-agents of each agent; steps of each sub-agent
SETTLED_S = 24 * 3600  # untouched this long: its transcript no longer changes
MAX_BYTES = 20 << 20  # an omp session and its sub-agents, together


def ended_agents() -> list:
    try:
        with open(SHARED) as f:
            ended = json.load(f).get("agent-graph.ended", {})
    except (OSError, ValueError):
        return []
    return [{"address": f"ended:{e['session']}", "session": e["session"], "harness": e["harness"], "top": e.get("top"),
             "kind": e.get("kind")} for e in ended.values() if e.get("endedAt") is not None][:AGENTS]


def omp_sessions() -> list:
    found = []
    for path in sorted(glob.glob(os.path.join(OMP, "**", "*.jsonl"), recursive=True)):
        subs = [p for p in glob.glob(os.path.join(glob.escape(path[:-6]), "**", "*.jsonl"), recursive=True)
                if not os.path.basename(p).startswith("__")]
        logs = [path, *subs]
        if not subs or max(map(os.path.getmtime, logs)) > time.time() - SETTLED_S or sum(map(os.path.getsize, logs)) > MAX_BYTES:
            continue
        nested = any(os.path.dirname(p) != path[:-6] for p in subs)
        with open(path, encoding="utf-8", errors="replace") as f:
            top = next((o.get("cwd") for o in map(parsed, f) if o.get("type") == "session"), None)
        found.append((not nested, path, top))
    return [{"address": f"ended:{path}", "session": path, "harness": "omp", "top": top, "kind": None}
            for _, path, top in sorted(found, key=lambda x: x[:2])[:AGENTS]]


def parsed(line: str) -> dict:
    try:
        o = json.loads(line)
    except ValueError:
        return {}
    return o if isinstance(o, dict) else {}


def sample(subs: list) -> list:
    """The first few by id, and a nested one (omp's Task/Task.Sub) when there is one."""
    subs = sorted(subs, key=lambda x: x["id"])
    return subs[:SUBS] + [x for x in subs[SUBS:] if "/" in x["id"]][:1]


def main(out: str, like: str | None = None) -> None:
    if like:
        with open(like) as f:
            req = json.load(f)["req"]
    else:
        req = ended_agents() + omp_sessions()
    home = tempfile.mkdtemp(prefix="golden-subagents-")
    env = {**os.environ, "HERDR_APP_HOME": home, "GIT_DIR": os.path.join(home, "no-git")}

    def ask(flag: str, payload) -> dict:
        r = subprocess.run([os.environ.get("PYTHON", "python3"), "-B", READER, flag, json.dumps(payload)],
                           capture_output=True, text=True, timeout=300, env=env)
        return json.loads(r.stdout)

    res = {"req": req, "scan": ask("--json", req), "detail": {}, "step": {}}
    for r in req:
        for s in sample(res["scan"].get("agents", {}).get(r["address"], {}).get("subagents") or []):
            d = {"session": r["session"], "harness": r["harness"], "top": r["top"], "id": s["id"]}
            key = f"{r['address']}#{s['id']}"
            got = res["detail"][key] = ask("--detail", d)
            for st in (got.get("detail") or {}).get("steps", [])[:STEPS]:
                res["step"][f"{key}#{st['call']}"] = ask("--step", {**d, "call": st["call"]})
    with open(out, "w") as f:
        json.dump(res, f, indent=1, sort_keys=True)
    by = {h: sum(x["harness"] == h for x in req) for h in sorted({x["harness"] for x in req})}
    nested = sum("/" in k.split("#")[-1] for k in res["detail"])
    print(f"agents {by}, {len(res['detail'])} details ({nested} nested), {len(res['step'])} steps")


def without(o, keys: set):
    if isinstance(o, dict):
        return {k: without(v, keys) for k, v in o.items() if k not in keys}
    if isinstance(o, list):
        return [without(v, keys) for v in o]
    return o


def first_difference(a, b, path: str = "") -> str | None:
    if type(a) is not type(b):
        return path or "/"
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                return f"{path}/{k}"
            d = first_difference(a[k], b[k], f"{path}/{k}")
            if d:
                return d
        return None
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{path} (length {len(a)} vs {len(b)})"
        return next((d for i, (x, y) in enumerate(zip(a, b)) if (d := first_difference(x, y, f"{path}/{i}"))), None)
    return None if a == b else path


def compare(recorded: str, now: str, ignore: str) -> int:
    keys = {k for k in ignore.split(",") if k}
    with open(recorded) as f, open(now) as g:
        d = first_difference(without(json.load(f), keys), without(json.load(g), keys))
    print(f"differs at {d}" if d else "same" + (f" (ignoring {', '.join(sorted(keys))})" if keys else ""))
    return 1 if d else 0


if __name__ == "__main__":
    if sys.argv[1] == "--compare":
        sys.exit(compare(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else ""))
    main(sys.argv[1], sys.argv[3] if sys.argv[2:3] == ["--like"] else None)
