"""What the context and model cards say about the focused agent, read from its own session log when a card opens.

`python3 cards.py --card context|model --json '{"harness", "pid", "cwd"}'` prints one line:
{harness, partial, context|model: {...}, ctx: context.py's answer} or {harness, error}. Claude Code, Codex, pi and omp.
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
    """(key, tokens in context after it, % of its prompt from the cache, its prompt's tokens) for a line that records one model request."""
    m, p = _d(o.get("message")), _d(o.get("payload"))
    if h == "claude":
        u = _d(m.get("usage"))
        if o.get("type") != "assistant" or o.get("isSidechain") or not u:
            return None
        prompt = sum(_n(u.get(k)) for k in context.CLAUDE_USAGE[:3])
        return (m.get("id"), prompt + _n(u.get("output_tokens")), round(100 * _n(u.get("cache_read_input_tokens")) / prompt), prompt) if prompt else None
    if h == "codex":
        u = _d(_d(p.get("info")).get("last_token_usage"))
        if p.get("type") != "token_count" or not _n(u.get("input_tokens")):
            return None
        return o.get("timestamp"), _n(u.get("total_tokens")), round(100 * _n(u.get("cached_input_tokens")) / u["input_tokens"]), u["input_tokens"]
    u = _d(m.get("usage"))
    prompt = sum(_n(u.get(k)) for k in ("input", "cacheRead", "cacheWrite"))
    if o.get("type") != "message" or m.get("role") != "assistant" or not prompt:
        return None
    return o.get("id"), _n(u.get("totalTokens")), round(100 * _n(u.get("cacheRead")) / prompt), prompt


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
        self.first = None  # the first request since the compaction: (its prompt's tokens, the log's characters in it)
        self.diffed = []  # (at, path): files a Claude shell command changed
        prev = None
        for o in records_:
            at = ms(o.get("timestamp"), prev or 0)
            if compaction(h, o):
                self.compacted_at, self.words, self.requests, self.first = at, [], {}, None
                for c in self.calls.values():
                    c["before"] = True
                continue
            if h == "codex":
                harness.parse(o, state, at)  # its state names the sub-agents
            self.allowed = allowed(h, o) or self.allowed
            r = request(h, o)
            if r:
                self.requests[r[0]] = r[1:]
                if not self.first and at >= (self.compacted_at or 0):  # not one kept from before the compaction
                    live = [c for c in self.calls.values() if not c["before"]]
                    self.first = r[3], sum(n for _, n in self.words) + sum(c["size"] + c["asked"] for c in live)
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


CD = r"""cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)|(?:export\s+)?\w+=(?:"[^"]*"|'[^']*'|[^\s;&|]*)|(?:source|set)\s+[^;&|\n]+"""


def named(command: str) -> str:
    """The command a person would know a shell line by: its first one that isn't a `cd` or a setting."""
    rest = re.sub(rf"^(?:\s*(?:{CD})\s*(?:&&|;|\n))+", "", command).strip() or command.strip()
    return re.split(r"\s*(?:;|&&|\|\|?|\n)", rest, maxsplit=1)[0]


def place(path: str, cwd) -> str:
    """A file by its path in the session's folder, or by its name and folder outside it."""
    inside = rel(path, cwd)
    return inside if inside != path or path.count("/") < 3 else "…/" + "/".join(path.split("/")[-2:])


def context_facts(log: Log, ctx: dict, cwd, partial: bool = False) -> dict:
    """What fills the context since the last compaction: what the first request held besides the log's own words is
    instructions and tools; the rest is split by text length and scaled to the real total. With it, the largest single things, and how many more turns (model replies) at the pace of the last few."""
    live = [c for c in log.calls.values() if not c["before"]]
    chars = {"output": 0, "files": 0, "other": 0, "subs": 0, "talk": 0}
    big = {}
    for c in live:
        part = {"run": "output", "read": "files", "agent": "subs"}.get(c["kind"], "other")
        chars[part] += c["size"]
        chars["talk"] += c["asked"]
        what = c["command"] if part == "output" else c["path"] if part == "files" else None
        if isinstance(what, str) and c["size"]:
            key = (part, short(named(what) if part == "output" else place(what, cwd)))
            n, size = big.get(key, (0, 0))
            big[key] = (n + 1, size + c["size"])
    for part, size in log.words:
        chars[part] += size
    fill = {k: v // CHARS_PER_TOKEN for k, v in chars.items()}
    used = ctx.get("used") if isinstance(ctx.get("used"), int) else None
    total = sum(fill.values())
    known = log.first and not partial and used
    rest = min(used, max(0, log.first[0] - log.first[1] // CHARS_PER_TOKEN)) if known else 0
    # Code and thinking take more tokens than their length says; past 3 times, the difference isn't what the log holds.
    scale = min(3.0 if known else 1.0, (used - rest) / total) if used and total else 1.0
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


# ---- the model card ----

# The test runners a command is recognised by, as the words that start it.
RUNNERS = tuple(r.split() for r in (
    "bun test", "bun run test", "npm test", "npm run test", "pnpm test", "pnpm run test", "yarn test", "yarn run test",
    "pytest", "python -m pytest", "python -m unittest", "python3 -m pytest", "python3 -m unittest", "cargo test",
    "cargo nextest", "go test", "make test", "make check", "vitest", "jest", "mocha", "rspec", "rails test", "deno test",
    "mix test", "gradle test", "gradlew test", "mvn test", "swift test", "xcodebuild test", "dotnet test", "phpunit",
    "tox", "nox", "ctest", "zig build test"))
WRAPPERS = (["npx"], ["bunx"], ["poetry", "run"], ["uv", "run"], ["env"], ["time"], ["nice"])


def test_run(command: str):
    """(the part of it that runs tests or False, its exit status is the shell's, not lost behind a pipe or a `;`)."""
    command = re.sub(r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n.*?\n\s*\2\b", "\n", command, flags=re.S)  # heredoc bodies
    lex = shlex.shlex(command, posix=True, punctuation_chars="();<>|&\n")
    lex.whitespace, lex.whitespace_split = " \t\r", True
    try:
        words = list(lex)
    except ValueError:
        return False, False
    parts, seps = [[]], []
    for w in words:
        if w and all(ch in ";|&\n()" for ch in w):
            seps.append(w)
            parts.append([])
        else:
            parts[-1].append(w)
    for i, part in enumerate(parts):
        while part:
            if re.match(r"^\w+=", part[0]):
                part = part[1:]
            elif part[0] == "timeout" and len(part) > 2:
                part = part[2:]
            elif w := next((w for w in WRAPPERS if part[: len(w)] == w), None):
                part = part[len(w):]
            else:
                break
        if part:
            head = [os.path.basename(part[0]), *part[1:]]
            if any(head[: len(r)] == r for r in RUNNERS):
                return shlex.join(part), all(x == "&&" or not x.strip("\n") for x in seps[i:] if x not in ("(", ")")) or not any(parts[i + 1:])
    return False, False


def counts(output: str) -> tuple:
    """(passed, failed) as the runner's own summary says, each None when it says neither."""
    lines = output.splitlines()
    summary = [x for x in lines if x.lstrip().startswith("Tests")] or lines  # jest and vitest count suites too
    found = [[int(n) for x in summary for n in re.findall(rf"(\d+) {word}(?:ed|ing)?\b", x)] for word in ("pass", "fail")]
    passed, failed = (sum(f) if f else None for f in found)
    return passed, failed


def test_facts(logs: list, cwd) -> tuple:
    """(the last test run across the session and its sub-agents, or None; the files edited, oldest first)."""
    edits, runs = [], []
    for log in logs:
        edits += [(at, p) for at, p in log.diffed]
        for c in log.calls.values():
            if c["ok"] is None:
                continue
            if c["kind"] == "edit" and c["ok"] and c["path"]:
                edits.append((c["done"], c["path"]))
            elif isinstance(c["command"], str):
                ran, own_status = test_run(c["command"])
                if ran:
                    runs.append((c["done"], c, own_status, ran))
    # Scratch files aren't the work (unless the session's folder is one); neither are a harness's internal addresses.
    temp = ("/tmp/", "/private/tmp/", "/private/var/folders/", "/var/folders/")
    scratch = () if cwd and (cwd.rstrip("/") + "/").startswith(temp) else temp
    edits = sorted(e for e in edits if "://" not in e[1] and not e[1].startswith(scratch))
    files = [short(rel(p, cwd)) for _, p in edits]
    if not runs:
        return None, list(dict.fromkeys(files))
    at, c, own_status, ran = max(runs, key=lambda r: r[0])
    passed, failed = counts(c["output"] or "")
    if c["background"]:
        verdict = passed = failed = None
    elif failed:
        verdict = "fail"
    elif passed is not None:
        verdict = "pass"
    else:
        verdict = ("pass" if c["ok"] else "fail") if own_status else None
    since = list(dict.fromkeys(short(rel(p, cwd)) for t, p in edits if t > at))
    return {"command": short(ran), "at": at, "verdict": verdict, "passed": passed,
            "failed": failed, "since": since}, list(dict.fromkeys(files))


def cost(h: str, rows: list, adapters):
    """The requests' cost at API prices, or None when the log has no price (Codex) or names a model without one."""
    seen, total, priced = set(), 0.0, False
    for o in rows:
        m = _d(o.get("message"))
        u = _d(m.get("usage"))
        if not u:
            continue
        if h == "claude":
            if o.get("type") != "assistant" or m.get("id") in seen:
                continue
            seen.add(m.get("id"))
            usd = adapters.claude.claude_cost(m.get("model"), u)
        else:
            usd = _d(u.get("cost")).get("total")
        if isinstance(usd, (int, float)):
            total, priced = total + usd, True
    return round(total, 2) if priced else None


def model_facts(h: str, path: str, state: dict, main: Log, rows: list, adapters, transcripts, env, budget: Budget, cwd) -> dict:
    found = sub_logs(h, path, state, adapters, env)
    subs, sub_rows = [], []
    for log, begins in sorted(found, key=lambda f: -os.path.getmtime(f[0])):
        if time.monotonic() > budget.until or budget.left <= 0:
            budget.partial = True
            break
        own = records(log, budget, begins)
        if begins and own:  # a forked run starts with a copy of its parent's records
            at = next((i for i, o in enumerate(own) if begins(o)), None)
            own = own[at + 1:] if at is not None else own
        subs.append(Log(h, adapters.HARNESSES[h], own, transcripts.ms, transcripts.blank()))
        sub_rows += own
    test, edited = test_facts([main, *subs], cwd)
    done = [c for c in main.calls.values() if c["ok"] is not None]
    last = list(main.requests.values())[-1:]
    usd = None if h == "codex" else cost(h, rows + sub_rows, adapters)
    return {"test": test, "edited": edited[-1:], "time": main.time, "calls": len(main.calls),
            "failed": sum(1 for c in done if not c["ok"]), "subs": len(found),
            "failedSteps": sum(1 for log in subs for c in log.calls.values() if c["ok"] is False),
            "cost": usd, "cache": last[0][1] if last else None, "allowed": main.allowed}


def card(kind: str, h: str, path: str, ctx: dict, cwd, env, budget: Budget | None = None) -> dict:
    adapters, transcripts = graph()
    harness, budget = adapters.HARNESSES[h], budget or Budget()
    state = transcripts.blank()
    held = 0.4 if kind == "model" else 0  # seconds kept back from the main log for its sub-agents'
    budget.until -= held
    rows = records(path, budget, (lambda o: compaction(h, o)) if kind == "context" else None)
    main = Log(h, harness, rows, transcripts.ms, state)
    budget.until += held
    if kind == "context":
        return {"harness": h, "partial": budget.partial, "context": context_facts(main, ctx, cwd, budget.partial)}
    facts = model_facts(h, path, state, main, rows, adapters, transcripts, env, budget, cwd)
    return {"harness": h, "partial": budget.partial, "model": facts}


def read(kind: str, req: dict, env) -> dict:
    h = req.get("harness")
    if h not in context.KEYS or kind not in ("context", "model"):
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
