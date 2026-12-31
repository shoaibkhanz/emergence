"""What the agents' in-process sub-agents are doing: Claude Code's Task/Agent sub-agents, omp's task ones, pi's
pi-subagents runs and Codex's spawn_agent ones, which Herdr knows nothing about (it sees only terminals). OpenCode:
not read yet.

`python3 subagents.py --json '[{address, pid, harness, top}]'` (the live local agent terminals: foreground pid, "claude"
or "omp", the git top of their folder; an agent that has ended comes as {address, session, harness, top, kind}, its
session as remembered from a live answer's `session`) prints {"v": 1, "agents": {address: {session, edited, subagents,
shells, startedAt, active, ...metrics}}}, or
{"v": 1, "error": {code, message}}; it always exits 0. edited: [{path, rel, at, dirty}], newest first (rel:
worktree-relative, dirty: still uncommitted). A sub-agent: {id, title, running, action, edited, worktree, updatedAt,
startedAt, finishedAt, failed, ...metrics}: every one the session ran (failed: how many of its steps did). active: the
stretches the agent's own log was written in, [[from, to]], the last 12 hours'. A shell (Claude only, a live agent's): {id, label, by, startedAt,
outputAt, overran, byDone}: a background Bash call still open (its task id, its description, the sub-agent that started
it, when it started and last wrote, whether it ran past its time limit, whether that sub-agent finished). Metrics, the agent's own and each sub-agent's: {tools, tokens,
cost, costKind}: tool calls, tokens (input, output, cache reads and writes), USD; costKind "recorded" (omp's own
figure), "api" (Claude billed to an API key), "estimate" (Claude on a subscription, or paid in a way
it can't see, as Bedrock or a token: tokens at API prices), null with
no price. Only file paths, short labels (a Bash call's description, omp's intent) and numbers come out, never commands,
prompts, output or keys. Logs are read from a byte offset kept per file in <app>/data/agent-graph/subagents-5.json.
"""
from __future__ import annotations  # stock macOS python3 is 3.9: `str | None` must not evaluate at import

import json
import os
import re
import subprocess
import sys
import time
from collections import Counter

from adapters import HARNESSES
from sessions import procs_from
from transcripts import (
    DIFF_LINES, RUN_LABEL, STALE, V, blank, Cache, Dirty, edited, Env, error, first_line, Harness, load, metrics, ms,
    lstart_ms, mtime_ms, shell_candidates, shells_from, bash_target,
)

CACHE = "subagents-5.json"  # -5: entries carry failures, starts and stretches; -4: 2026-12-20's prices (entries hold dollars: change a price, change this); -3: entries carry background task ids (shells); -2: metrics; the first version's had none
TEXT_MAX = 20_000  # a task or result longer than this is cut (…): the dialog shows the start; the transcript has it all
SUB_ID = re.compile(r"^[A-Za-z0-9_.-]{1,64}(/[A-Za-z0-9_.-]{1,64}){0,3}$")  # claude: agent-<id>; omp: Task[/Task.Sub]
STEP_LINES, STEP_CHARS = 40, 4000  # an opened step's output: its start
STEPS_MAX = 20  # steps one read may open: the failed ones show opened
NUMBERED = re.compile(r"^\s*(\d+)(?:→|\t|\||:)(.*)$")  # a file as its reader shows it: "  12\ttext", "12→text", "12|text"
SHELL_LINES = 60  # an opened shell's output: its end


def _cut(t):
    return t if not isinstance(t, str) or len(t) <= TEXT_MAX else t[:TEXT_MAX] + "…"


def _result_text(content) -> str | None:
    if isinstance(content, str):
        return content
    parts = [p.get("text") if p.get("type") == "text" else "[image]" if p.get("type") == "image" else None
             for p in (content if isinstance(content, list) else []) if isinstance(p, dict)]
    return "\n".join(x for x in parts if isinstance(x, str)) or None


def _rel(path, top) -> str | None:
    if not isinstance(path, str) or not path:
        return None
    if top and (path == top or path.startswith(top.rstrip("/") + "/")):
        return os.path.relpath(path, top)
    home = os.path.expanduser("~")
    return "~" + path[len(home):] if path.startswith(home + "/") else path


def called_path(inp: dict, path):
    """The file a read or edit call names: the one its event gives, else its input's."""
    return path or inp.get("file_path") or inp.get("notebook_path") or inp.get("path")


def step_target(kind: str, inp: dict, top, path=None) -> str | None:
    """What a step acts on, short: a file (worktree-relative), a search pattern, a URL or query, a sub-agent's task,
    a command's program. Never a command's arguments."""
    if kind in ("read", "edit"):
        return _rel(called_path(inp, path), top)
    if kind == "search":
        return first_line(inp.get("pattern"))
    if kind == "web":
        return first_line(inp.get("url") or inp.get("query"), 120)
    if kind == "agent":
        return first_line(inp.get("description"))
    if kind == "run":
        return bash_target(inp.get("command"))
    return None


def harness_of(req: dict) -> Harness | None:
    name = req.get("harness")
    return HARNESSES.get(name) if isinstance(name, str) else None


def _sub_log(req, env: Env) -> dict:
    """{log, harness, kind, meta}: one sub-agent's transcript and the Harness that reads it, else an error."""
    sid = str(req.get("id") or "") if isinstance(req, dict) else ""
    if not SUB_ID.match(sid) or ".." in sid.split("/"):
        return error("bad-request", "expected {pid, harness, top, id}")
    h = harness_of(req)
    if not h:
        return error("unsupported", "Details for this harness's sub-agents aren't read yet.")
    found = h.locate(req, sid, env)
    if "error" in found:
        return found
    return {**found, "harness": h} if found["log"] else error("gone", h.gone)


def _lines(path: str):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                o = json.loads(line)
            except ValueError:
                continue
            if isinstance(o, dict):
                yield o


def step_input(kind: str, inp: dict, path) -> str | None:
    text = inp.get("command") if kind == "run" else called_path(inp, path) if kind in ("read", "edit") else json.dumps(inp, ensure_ascii=False)
    return _cut(text) if isinstance(text, str) else None


def step_output(content) -> str:
    lines = (_result_text(content) or "")[:STEP_CHARS].split("\n")
    return "\n".join(lines[:STEP_LINES] + (["…"] if len(lines) > STEP_LINES else []))


def step_code(output: str, inp: dict) -> dict | None:
    """What a read returned, as the file's own lines: {from: the first one's number, text}, its reader's numbers taken
    off. None when they don't follow on (parts left out), or it isn't a file's text."""
    rows = [NUMBERED.match(line) for line in output.split("\n")]
    found = [m for m in rows if m]
    if not found:  # pi's reader shows the lines alone, from the call's offset
        start = inp.get("offset") if isinstance(inp.get("offset"), int) else 1
        return {"from": start, "text": output} if output and not output.startswith("[") else None
    at = int(found[0].group(1))
    whole = len(found) * 2 > len(rows) and [int(m.group(1)) for m in found] == list(range(at, at + len(found)))
    return {"from": at, "text": "\n".join(m.group(2) for m in found)} if whole else None


def step(req, env: Env) -> dict:
    """Steps opened in the dialog: {step} for the call asked for, or {steps: {call: …}} for a list of them (`calls`: the
    failed ones, in one read). A step: {call, tool, input, output, ok, code, diff}. input: the command, file, or the
    call's JSON (cut); output: the first STEP_LINES lines (None while it runs); code: a read's lines (step_code); diff:
    the lines an edit changed, [[sign, number, text]]. Read on demand, printed, never cached."""
    found = _sub_log(req, env)
    if "error" in found:
        return found
    many = req.get("calls")
    want = many[:STEPS_MAX] if isinstance(many, list) else [req.get("call")]
    if not want or not all(isinstance(c, str) and 0 < len(c) <= 256 for c in want):  # only compared, never a path (omp's: call_…|fc_…)
        return error("bad-request", "expected a call id")
    out, inputs, h = {}, {}, found["harness"]
    for o in _lines(found["log"]):
        for e in h.events(o):
            if e[0] not in ("call", "result") or e[1] not in want:
                continue
            call = e[1]
            if e[0] == "call" and call not in out:  # Claude repeats a message far down the log
                inputs[call] = e[3]
                out[call] = {"call": call, "tool": e[2], "input": step_input(h.kind(e[2]), e[3], e[5]), "output": None, "ok": None, "code": None, "diff": None}
            elif e[0] == "result" and call in out:
                text, kind = step_output(e[3]), h.kind(out[call]["tool"])
                out[call].update(ok=e[2], output=text, code=step_code(text, inputs[call]) if kind == "read" and e[2] else None,
                                 diff=h.diff(o, call)[:DIFF_LINES] or None if kind == "edit" and e[2] else None)
    if isinstance(many, list):
        return {"v": V, "steps": out}
    return {"v": V, "step": out[want[0]]} if out else error("gone", "That step isn't in its transcript.")


def shell(req, env: Env) -> dict:
    """One open background shell, for its window: {shell: {id, command, by, startedAt, outputAt, output, more, bytes}}: its command and the end of its output (SHELL_LINES). Claude Code's, omp's and Codex's. Read on demand, printed, never cached."""
    if not isinstance(req, dict):
        return error("bad-request", "expected {pid, harness, top, task}")
    h = harness_of(req)
    if not h or not h.shell:
        return error("unsupported", "Its agent has no background shells Emergence reads.")
    out = h.shell(req, env, SHELL_LINES)
    return out if "error" in out else {"v": V, "shell": {**out, "command": _cut(out["command"])} if "command" in out else out}


def detail(req, env: Env) -> dict:
    """One sub-agent's details, for its dialog: {title, type, model, running, startedAt, endedAt, task, result, steps,
    read: [{path, rel}], edited, ...metrics}. task: the first message it was given; result: its handback (a background Claude
    sub-agent's report), else the last thing it said with nothing after it. steps: [{call, at, tool, kind, label, target,
    ok, ms, bare}], no inputs or outputs (step() reads them); said: {text, at}, the last thing it said, whatever followed; kind: what it did, whichever harness's tool (read,
    edit, run, search, web, agent, other); bare: a command with no words of its own (its program says it). Read whole, printed, never cached."""
    found = _sub_log(req, env)
    if "error" in found:
        return found
    log, top, meta, h = found["log"], req.get("top"), found["meta"], found["harness"]
    mt, st = mtime_ms(log), blank()
    task = result = handback = model = first = last = said = None
    steps, calls, reads = [], {}, {}
    begins, own = meta.get("begins"), "begins" not in meta  # a log that opens with a copy of its parent's history
    for o in _lines(log):
        if not own:
            own = begins(o)
            if not own:  # the copy: only its model counts
                model = next((e[1] for e in h.events(o) if e[0] == "model" and e[1]), model)
                continue
        at = ms(o.get("timestamp"), mt)
        h.parse(o, st, at)
        evs = h.events(o)
        if evs:
            first, last = first or at, at
        for e in evs:
            if e[0] == "task" and task is None:
                task = e[1]
            elif e[0] == "model" and e[1]:
                model = e[1]
            elif e[0] == "say":
                result, said = e[1], {"text": _cut(e[1]), "at": at} if e[1] else said
            elif e[0] == "handback":
                handback = e[1] or handback
            elif e[0] == "result":
                x = calls.get(e[1])
                if x is not None and x["ok"] is None:
                    x.update(ok=e[2], ms=e[4] if len(e) > 4 and isinstance(e[4], int) else max(0, at - x["at"]))
            elif e[0] == "call" and e[1] not in calls:  # Claude repeats a message per content block
                result = None  # its words count as the result only if no more work follows them
                kind = h.kind(e[2])
                x = {"call": e[1], "at": at, "tool": e[2], "kind": kind, "label": e[4], "bare": e[4] == RUN_LABEL,
                     "target": step_target(kind, e[3], top, e[5]), "ok": None, "ms": None}
                calls[e[1]] = x
                steps.append(x)
                if kind == "read" and x["target"]:  # path -> shown (as edits: {path, rel}); ~ and top-relative made whole
                    reads[os.path.join(top or "", os.path.expanduser(called_path(e[3], e[5]) or ""))] = x["target"]
    wt = meta.get("worktreePath") if isinstance(meta.get("worktreePath"), str) else None
    running = not (meta.get("finished") or st.get("done")) and env.now - mt < STALE
    return {"v": V, "detail": {
        "id": req["id"], "title": first_line(meta.get("description")) or first_line(meta.get("agentType")) or "Sub-agent",
        "type": meta.get("agentType") if isinstance(meta.get("agentType"), str) else None, "model": model,
        "running": running, "startedAt": first, "endedAt": last,
        "task": _cut(task), "result": _cut(handback or result), "said": said, "worktree": wt, "steps": steps, "read": [{"path": p, "rel": rel} for p, rel in reads.items()],
        "edited": edited(st, wt or top, Dirty(env)), **metrics(st, found["kind"])}}


def cache_path(env: Env) -> str:
    return os.path.join(env.app, "data", "agent-graph", CACHE)


def scan(req, env: Env) -> dict:
    if not isinstance(req, list):
        return error("bad-request", "expected a list of agents")
    cache_f = cache_path(env)
    try:
        old = load(cache_f)
        old = old if isinstance(old, dict) else {}
    except (OSError, ValueError):
        old = {}
    cache, dirty, agents = Cache(old), Dirty(env), {}
    folders = Counter((a.get("harness"), a.get("cwd")) for a in req if isinstance(a, dict) and a.get("pid"))
    for a in req:
        if isinstance(a, dict) and a.get("pid") and folders[(a.get("harness"), a.get("cwd"))] > 1:
            a = {**a, "shared": True}  # another of its harness in its folder: a session found by folder could be either's
        h = harness_of(a) if isinstance(a, dict) else None
        if not h or not a.get("address"):
            continue
        try:
            agents[a["address"]] = h.scan(a, env, cache, dirty)
        except Exception as ex:  # one agent's bad file is that agent's error, never the panel's
            agents[a["address"]] = {"error": f"{type(ex).__name__}: {ex}"}
    kept = {k: v for k, v in cache.items() if k in cache.visited}  # logs this run visited; the rest are gone
    try:
        os.makedirs(os.path.dirname(cache_f), exist_ok=True)
        tmp = f"{cache_f}.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(kept, f)
        os.replace(tmp, cache_f)  # two copies (panel, popup) may run at once
    except OSError as ex:
        print(f"subagents: cache: {ex}", file=sys.stderr)
    return {"v": V, "agents": agents}


def run(argv: list) -> tuple:
    try:
        r = subprocess.run(argv, capture_output=True, text=True, timeout=10)
        return r.returncode, r.stdout
    except (OSError, subprocess.TimeoutExpired):
        return 127, ""


def real_env() -> Env:
    home = os.path.expanduser("~")
    now = int(time.time() * 1000)
    ps = []  # one ps per run, only once an agent asks

    def procs(pid: int) -> list:
        if not ps:
            ps.append(run(["ps", "-axo", "pid=,ppid=,tty="])[1])
        return procs_from(ps[0], pid)

    def git_status(top: str):
        if not os.path.isdir(top):  # an isolated sub-agent's worktree, long removed
            return None
        # no index.lock: the agents in that worktree may be committing right now. safe.bareRepository: stops Git using a
        # folder that a repo's ordinary files also make a Git folder, with its author's config (filters, fsmonitor,
        # download programs). Git older than 2.38 isn't protected.
        code, out = run(["git", "--no-optional-locks", "-c", "safe.bareRepository=explicit", "-C", top,
                         "status", "--porcelain", "-z", "--untracked-files=all"])
        return out if code == 0 else None

    def penv(pid: int) -> str:
        return run(["ps", "eww", "-o", "command=", "-p", str(pid)])[1]

    long_ps = []  # one more ps per run, only once a session's shells are asked for

    def shells(pid: int) -> list:
        if not long_ps:
            long_ps.append(run(["env", "LC_ALL=C", "ps", "-axo", "pid=,ppid=,lstart=,command="])[1])
        kids = shell_candidates(long_ps[0], pid)  # its Bash calls only: no lsof for a session with none open
        out = run(["lsof", "-a", "-d", "1", "-Fpn", "-p", ",".join(map(str, kids))])[1] if kids else ""
        return shells_from(long_ps[0], out, pid)

    def started(pid: int):
        return lstart_ms(run(["env", "LC_ALL=C", "ps", "-o", "lstart=", "-p", str(pid)])[1])

    def files(pid: int) -> list:
        """Files open in pid and its descendants. lsof lists the rest when one of them has just exited."""
        pids = ",".join(str(p.pid) for p in procs(pid)) or str(pid)
        return [line[1:] for line in run(["lsof", "-nP", "-Fn", "-p", pids])[1].splitlines() if line.startswith("n/")]

    return Env(home=home, app=os.environ.get("HERDR_APP_HOME") or os.path.join(home, ".config", "herdr-app"),
               now=now, procs=procs, git_status=git_status, penv=penv, shells=shells, started=started, files=files)


def main(argv: list) -> None:
    for flag, fn in (("--detail", detail), ("--step", step), ("--shell", shell)):
        if flag not in argv:
            continue
        try:
            req = json.loads(argv[argv.index(flag) + 1])
            print(json.dumps(fn(req, real_env())))
        except (ValueError, IndexError) as e:
            print(json.dumps(error("bad-request", str(e))))
        except Exception as e:  # always one JSON answer
            print(json.dumps(error("internal", f"{type(e).__name__}: {e}")))
        return
    try:
        req = json.loads(argv[argv.index("--json") + 1]) if "--json" in argv else []
    except (ValueError, IndexError) as e:
        print(json.dumps(error("bad-request", str(e))))
        return
    try:
        print(json.dumps(scan(req, real_env())))
    except Exception as e:  # always one JSON answer
        print(json.dumps(error("internal", f"{type(e).__name__}: {e}")))


if __name__ == "__main__":
    main(sys.argv)
