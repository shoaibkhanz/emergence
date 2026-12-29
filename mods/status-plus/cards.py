"""What the context card says about the focused agent, read from its own session log when the card opens.

`python3 cards.py --card context --json '{"harness", "pid", "cwd"}'` prints one line:
{harness, partial, context: {...}, ctx: context.py's answer} or {harness, error}. Claude Code, Codex, pi and omp.
The session is found as the bar's is (context.py). Each harness's lines are read by agent-graph's adapters (one event
shape for all four); here only what they leave out. At most BYTES of logs, newest first, within SECONDS; `partial` says
when that wasn't the whole of them. A fact a harness doesn't log is null, and its card says nothing about it.
A card shows: numbers, file paths, the commands behind the largest items and the last test, the model's name. Never
prompts, replies or output.
"""
from __future__ import annotations  # stock macOS python3 is 3.9

import glob
import json
import os
import re
import shlex
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import context  # noqa: E402 (it puts mods/side on the path)

GRAPH = os.path.join(HERE, "..", "agent-graph")
BYTES = 96 << 20
SECONDS = 1.4  # for the logs; finding the session and starting Python take the rest of the 2
CHARS_PER_TOKEN = 4
_GRAPH = None
IMAGE_CHARS = 1500 * CHARS_PER_TOKEN  # an image counts about this much, whatever its bytes
# Records that are most of a Claude log's bytes and say nothing a card shows.
SKIP = (b'{"type":"api-request', b'{"type":"ai-title"', b'{"type":"agent-name"', b'{"type":"file-history')
ASKS_YOU = ("AskUserQuestion", "ExitPlanMode", "ask", "question", "request_user_input")


def graph():
    """agent-graph's adapters, by harness. Its `adapters` package has the name of side's, so side's is put aside while
    they're imported, then back."""
    global _GRAPH
    if _GRAPH:
        return _GRAPH
    ours = lambda: [n for n in sys.modules if n == "adapters" or n.startswith("adapters.")]
    side_, path = {n: sys.modules.pop(n) for n in ours()}, list(sys.path)
    try:
        sys.path.insert(0, GRAPH)
        import adapters
        import transcripts

        _GRAPH = adapters, transcripts
    finally:
        sys.path[:] = path
        for n in ours():
            del sys.modules[n]
        sys.modules.update(side_)
    return _GRAPH


def _d(v) -> dict:
    return v if isinstance(v, dict) else {}


def _n(v) -> int:
    return v if isinstance(v, int) else 0


def text_of(content) -> str:
    """A message's or result's text: a string, or its text parts."""
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    return "\n".join(p["text"] for p in content if isinstance(p, dict) and isinstance(p.get("text"), str))


def images(content) -> int:
    return sum(1 for p in content if isinstance(p, dict) and p.get("type") == "image") if isinstance(content, list) else 0


# ---- reading ----

class Budget:
    def __init__(self, seconds: float = SECONDS, size: int = BYTES):
        self.until, self.left, self.partial = time.monotonic() + seconds, size, False


def records(path: str, budget: Budget, boundary=None) -> list:
    """The log's records, oldest first, read from its end while the budget lasts. With `boundary(o)` (the context
    card), the reading ends at the last compaction, plus the older messages it kept in context, which are given back
    after the compaction's record."""
    out, kept, seen, keeping = [], [], 0, None
    size = os.path.getsize(path)
    limit = max(0, budget.left)
    for i, line in enumerate(context.backwards(path, limit=limit)):
        seen += len(line) + 1
        if i % 64 == 0 and time.monotonic() > budget.until:
            budget.partial = True
            break
        if not line or line.startswith(SKIP):
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if not isinstance(o, dict):
            continue
        if keeping is None:
            out.append(o)
            if boundary and boundary(o):
                keeping = preserved(o)
                if not keeping:
                    break
        elif isinstance(keeping, str):  # omp and pi: every message from the first one kept
            if o.get("type") == "message":
                kept.append(o)
            if o.get("id") == keeping:
                break
        elif o.get("uuid") in keeping:  # Claude Code: the messages it names
            kept.append(o)
            keeping.discard(o.get("uuid"))
            if not keeping:
                break
    else:
        if size > limit:
            budget.partial = True
    budget.left -= seen
    if keeping is None:
        return out[::-1]
    return [out[-1], *kept[::-1], *out[-2::-1]]


def preserved(o: dict):
    """The older messages a compaction record says stayed in context: Claude Code's uuids, omp's and pi's first id."""
    first = o.get("firstKeptEntryId")
    if isinstance(first, str):
        return first
    uuids = _d(_d(o.get("compactMetadata")).get("preservedMessages")).get("allUuids")
    return {u for u in uuids if isinstance(u, str)} if isinstance(uuids, list) else set()


def compaction(h: str, o: dict) -> bool:
    if h == "claude":
        return o.get("type") == "system" and o.get("subtype") == "compact_boundary"
    return o.get("type") == ("compacted" if h == "codex" else "compaction")


# ---- one log's facts ----

def person(h: str, o: dict, text: str) -> str:
    """Who a "task" event's words came from: "you", "subs" (a sub-agent or another agent reporting) or "" (the harness)."""
    m = _d(o.get("message"))
    if h == "claude":
        kind = _d(o.get("origin")).get("kind")
        if kind in ("task-notification", "peer") or text.startswith("<task-notification"):
            return "subs"
        return "" if o.get("isCompactSummary") or text.startswith(("<command-", "<local-command-")) else "you"
    return "" if m.get("synthetic") else "you"


def request(h: str, o: dict):
    """(key, tokens in context after it, % of its prompt from the cache) for a line that records one model request."""
    m, p = _d(o.get("message")), _d(o.get("payload"))
    if h == "claude":
        u = _d(m.get("usage"))
        if o.get("type") != "assistant" or o.get("isSidechain") or not u:
            return None
        prompt = sum(_n(u.get(k)) for k in context.CLAUDE_USAGE[:3])
        return (m.get("id"), prompt + _n(u.get("output_tokens")), round(100 * _n(u.get("cache_read_input_tokens")) / prompt)) if prompt else None
    if h == "codex":
        u = _d(_d(p.get("info")).get("last_token_usage"))
        if p.get("type") != "token_count" or not _n(u.get("input_tokens")):
            return None
        return o.get("timestamp"), _n(u.get("total_tokens")), round(100 * _n(u.get("cached_input_tokens")) / u["input_tokens"])
    u = _d(m.get("usage"))
    prompt = sum(_n(u.get(k)) for k in ("input", "cacheRead", "cacheWrite"))
    if o.get("type") != "message" or m.get("role") != "assistant" or not prompt:
        return None
    return o.get("id"), _n(u.get("totalTokens")), round(100 * _n(u.get("cacheRead")) / prompt)


def allowed(h: str, o: dict):
    """What this line says the agent may do without asking, in words, or None."""
    if h == "claude":
        mode = o.get("permissionMode")
        return {"default": "Read files. It asks before edits and commands.", "acceptEdits": "Edit files. It asks before other commands.",
                "plan": "Read only (plan mode).", "auto": "Run on its own (auto mode): a check stops what looks unsafe.",
                "dontAsk": "Only what you've allowed. The rest is refused.", "bypassPermissions": "Anything, without asking."}.get(mode)
    if h == "codex" and o.get("type") == "turn_context":
        p = _d(o.get("payload"))
        sandbox = {"read-only": "Read only", "workspace-write": "Edit files and run commands in its folder",
                   "danger-full-access": "Anything on this Mac"}.get(_d(p.get("sandbox_policy")).get("type"))
        asks = {"never": ", without asking.", "on-request": ". It asks to do more.", "on-failure": ". It asks when a command is blocked.",
                "untrusted": ". It asks before commands it doesn't trust."}.get(p.get("approval_policy") if isinstance(p.get("approval_policy"), str) else None)
        return sandbox + (asks or ".") if sandbox else None
    return None  # omp's and pi's logs don't say


def extra_events(h: str, o: dict) -> list:
    """What the adapters' events leave out: a sub-agent's report that isn't a tool result, and Codex's waits for one."""
    p = _d(o.get("payload"))
    if h == "claude" and o.get("type") == "attachment":
        a = _d(o.get("attachment"))
        if a.get("type") == "file":
            return [("attached", len(text_of(_d(_d(a.get("content")).get("file")).get("content"))))]
        prompt = a.get("prompt")
        return [("report", prompt)] if isinstance(prompt, str) and prompt.startswith("<task-notification") else []
    if h in ("omp", "pi") and o.get("type") == "custom_message" and o.get("customType") == "async-result":
        return [("report", text_of(o.get("content")))]
    if h == "codex" and o.get("type") == "response_item":
        cid = p.get("call_id")
        if p.get("type") == "function_call" and p.get("name") == "wait_agent":
            return [("call", cid, "spawn_agent", {}, "", None)]
        if p.get("type") == "function_call_output":
            return [("waited", cid, True, p.get("output"))]
    return []


class Log:
    """One log's records, walked oldest first: its calls with their results, words, requests and time."""

    def __init__(self, h: str, harness, records_: list, ms, state: dict):
        self.h, self.calls, self.words, self.requests = h, {}, [], {}
        self.time = {"subs": 0, "model": 0, "tools": 0, "you": 0}
        self.allowed = self.compacted_at = self.effort = None
        self.diffed = []  # (at, path): files a Claude shell command changed
        prev = None
        for o in records_:
            at = ms(o.get("timestamp"), prev or 0)
            if compaction(h, o):
                self.compacted_at, self.words, self.requests = at, [], {}
                for c in self.calls.values():
                    c["before"] = True
                continue
            if h == "codex":
                harness.parse(o, state, at)  # its state names the sub-agents
            self.allowed = allowed(h, o) or self.allowed
            r = request(h, o)
            if r:
                self.requests[r[0]] = r[1:]
            diff = _d(_d(o.get("toolUseResult")).get("bashEditDiff"))
            self.diffed += [(at, f) for f in [_d(x).get("filePath") for x in diff.get("files") or []] + list(diff.get("changedFiles") or []) if isinstance(f, str)]
            spent = None  # which part of the time the gap before this record was
            took = None
            for e in harness.events(o) + extra_events(h, o):
                if e[0] == "call" and e[1] not in self.calls:
                    kind = harness.kind(e[2])
                    inp = _d(e[3])
                    path = e[5] or inp.get("file_path") or inp.get("notebook_path") or inp.get("path")
                    self.calls[e[1]] = {"at": at, "kind": kind, "tool": e[2], "ok": None, "size": 0, "before": False,
                                        "command": inp.get("command") if kind == "run" else None,
                                        "path": path if isinstance(path, str) else None, "asked": len(json.dumps(inp)) if inp else 0}
                    spent = spent or "model"
                elif e[0] in ("result", "waited"):
                    c = self.calls.get(e[1])
                    if not c or c["ok"] is not None:
                        continue
                    out = text_of(e[3])
                    code = _d(_d(o.get("message")).get("details")).get("exitCode")
                    c.update(ok=bool(e[2]) and code in (None, 0), size=len(out) + images(e[3]) * IMAGE_CHARS, done=at,
                             output=out[-4000:] if c["command"] else None,
                             background=bool(_d(o.get("toolUseResult")).get("backgroundTaskId")))
                    spent = "you" if c["tool"] in ASKS_YOU else "subs" if c["kind"] == "agent" else "tools"
                    took = e[4] if len(e) > 4 and isinstance(e[4], int) else None
                elif e[0] == "task" and isinstance(e[1], str):
                    who = person(h, o, e[1])
                    self.words.append(("subs" if who == "subs" else "talk", len(e[1])))
                    spent = who or spent
                elif e[0] == "report":
                    self.words.append(("subs", len(e[1])))
                    spent = "subs"
                elif e[0] == "attached":
                    self.words.append(("files", e[1]))
                elif e[0] == "say":
                    self.words.append(("talk", len(e[1])))
                    spent = spent or "model"
            if spent:
                gap = max(0, at - prev) if prev else 0
                if took is not None and spent != "you":
                    self.time["model"] += max(0, gap - took)
                    gap = min(gap, took)
                self.time[spent] += gap
                prev = at
            prev = prev or at  # the first record starts the clock


# ---- the context card ----

def short(s: str, n: int = 60) -> str:
    s = re.sub(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+", " ", s).strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def rel(path: str, cwd) -> str:
    return path[len(cwd) + 1:] if cwd and path.startswith(cwd.rstrip("/") + "/") else path


def context_facts(log: Log, ctx: dict, cwd) -> dict:
    """What fills the context since the last compaction, estimated from text length and scaled to the real total, the
    largest single things, and how many more turns (model replies) at the pace of the last few."""
    live = [c for c in log.calls.values() if not c["before"]]
    chars = {"output": 0, "files": 0, "other": 0, "subs": 0, "talk": 0}
    big = {}
    for c in live:
        part = {"run": "output", "read": "files", "agent": "subs"}.get(c["kind"], "other")
        chars[part] += c["size"]
        chars["talk"] += c["asked"]
        what = c["command"] if part == "output" else c["path"] if part == "files" else None
        if isinstance(what, str) and c["size"]:
            key = (part, short(rel(what.split("\n")[0], cwd)))
            n, size = big.get(key, (0, 0))
            big[key] = (n + 1, size + c["size"])
    for part, size in log.words:
        chars[part] += size
    fill = {k: v // CHARS_PER_TOKEN for k, v in chars.items()}
    used = ctx.get("used") if isinstance(ctx.get("used"), int) else None
    total = sum(fill.values())
    scale = min(1.0, used / total) if used and total else 1.0
    fill = {k: int(v * scale) for k, v in fill.items()}
    if used:
        fill = {k: v for k, v in fill.items() if v >= 500}  # too small to show: counted with the rest
        fill["rest"] = max(0, used - sum(fill.values()))  # instructions, tools and whatever else the log doesn't hold
    sizes = [r[0] for r in log.requests.values()][-6:]
    pace = (sizes[-1] - sizes[0]) / (len(sizes) - 1) if len(sizes) >= 3 else 0
    point = ctx.get("point")
    turns = int(max(0, point - used) / pace) if pace > 0 and point and used else None
    top = sorted(big.items(), key=lambda kv: -kv[1][1])[:3]
    return {"fill": sorted([[k, v] for k, v in fill.items() if v >= 500], key=lambda x: -x[1]),
            "big": [{"what": what, "how": "run" if part == "output" else "read", "n": n, "tokens": int(size // CHARS_PER_TOKEN * scale)}
                    for (part, what), (n, size) in top if size // CHARS_PER_TOKEN >= 500],
            "turns": turns, "compactedAt": log.compacted_at}


# ---- finding and reading ----

def sub_logs(h: str, path: str, state: dict, adapters, env) -> list:
    """[(log, first-own-record test or None)] of the session's sub-agents, nested ones too."""
    if h == "claude":
        sid = os.path.basename(path)[:-6]
        return [(f, None) for f in glob.glob(os.path.join(glob.escape(os.path.dirname(path)), sid, "subagents", "agent-*.jsonl"))]
    if h == "omp":
        found = [os.path.join(d, f) for d, _, files in os.walk(path[:-6]) for f in files if f.endswith(".jsonl") and not f.startswith("__")]
        return [(f, None) for f in found if not adapters.omp.journal(f)]
    if h == "pi":
        return [(log, adapters.pi.begins if forked else None) for _, _, _, log, forked in adapters.pi._runs(path)]
    return [(log, None) for tid in (state.get("subs") or {}) if (log := adapters.codex.thread_log(tid, env))]


def card(kind: str, h: str, path: str, ctx: dict, cwd, env, budget: Budget | None = None) -> dict:
    adapters, transcripts = graph()
    harness, budget = adapters.HARNESSES[h], budget or Budget()
    state = transcripts.blank()
    rows = records(path, budget, (lambda o: compaction(h, o)) if kind == "context" else None)
    main = Log(h, harness, rows, transcripts.ms, state)
    return {"harness": h, "partial": budget.partial, "context": context_facts(main, ctx, cwd)}


def read(kind: str, req: dict, env) -> dict:
    h = req.get("harness")
    if h not in context.KEYS or kind != "context":
        return {"harness": h, "error": "not read for this agent"}
    try:
        path, owner, err = context.session_file(h, req, env)
        if err or not path:
            return {"harness": h, "error": err or "couldn't read its session"}
        ctx = context.numbers(req, path, env, context.agent_environ(owner, env))
        cwd = req.get("cwd") if isinstance(req.get("cwd"), str) else None
        graph_env = GraphEnv(env.home)
        return {**card(kind, h, path, ctx, cwd, graph_env), "ctx": ctx}
    except Exception as e:  # noqa: BLE001 (a bad log is one line on the card, never a traceback)
        return {"harness": h, "error": f"couldn't read its session ({type(e).__name__})"}


class GraphEnv:
    """The one thing agent-graph's readers ask of the machine here: where home is."""

    def __init__(self, home: str):
        self.home = home


if __name__ == "__main__":
    args = sys.argv
    print(json.dumps(read(args[args.index("--card") + 1], json.loads(args[args.index("--json") + 1]), context.side.real_env())))
