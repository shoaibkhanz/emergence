"""The sub-agent reader's answers on real sessions, for refactors that must not change them.

    python3 scripts/golden-subagents.py <out.json>
    python3 scripts/golden-subagents.py --compare <recorded.json> <now.json> [key,key…]

Runs mods/agent-graph/subagents.py --json, then --detail and --step for up to three sub-agents of each, over the
Agents graph's remembered ended agents (shared "agent-graph.ended": their transcripts no longer change), with a
throwaway cache so the panel's own is untouched, and writes every answer to one JSON file. Two runs on the same code
are byte-identical; scripts/verify.sh compares a run against the one recorded with --record-golden. --compare
ignores the keys named (a change meant to add or alter them: GOLDEN_IGNORE=bare scripts/verify.sh), so a pass
proves nothing else moved, and prints the first path that differs. Writes {} when there are no ended agents yet.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
READER = os.path.join(ROOT, "mods", "agent-graph", "subagents.py")
SHARED = os.path.expanduser("~/.config/herdr-app/shared.json")
AGENTS, SUBS, STEPS = 8, 3, 3


def ended_agents() -> list:
    try:
        with open(SHARED) as f:
            ended = json.load(f).get("agent-graph.ended", {})
    except (OSError, ValueError):
        return []
    return [{"address": f"ended:{e['session']}", "session": e["session"], "harness": e["harness"], "top": e.get("top"),
             "kind": e.get("kind")} for e in ended.values() if e.get("endedAt") is not None][:AGENTS]


def main(out: str) -> None:
    home = tempfile.mkdtemp(prefix="golden-subagents-")

    def ask(flag: str, payload) -> dict:
        r = subprocess.run(["python3", "-B", READER, flag, json.dumps(payload)], capture_output=True, text=True,
                           timeout=120, env={**os.environ, "HERDR_APP_HOME": home})
        return json.loads(r.stdout)

    req = ended_agents()
    res = {"scan": ask("--json", req), "detail": {}, "step": {}} if req else {}
    for r in req:
        for s in (res["scan"].get("agents", {}).get(r["address"], {}).get("subagents") or [])[:SUBS]:
            d = {"session": r["session"], "harness": r["harness"], "top": r["top"], "id": s["id"]}
            got = res["detail"][f"{r['address']}#{s['id']}"] = ask("--detail", d)
            for st in (got.get("detail") or {}).get("steps", [])[:STEPS]:
                res["step"][f"{s['id']}#{st['call']}"] = ask("--step", {**d, "call": st["call"]})
    with open(out, "w") as f:
        json.dump(res, f, indent=1, sort_keys=True)
    if req:
        print(f"{len(req)} agents, {len(res['detail'])} details, {len(res['step'])} steps")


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
    main(sys.argv[1])
