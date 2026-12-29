#!/usr/bin/env python3
"""Scan local coding-agent session data (omp, Claude Code, Codex, OpenCode, pi)
and print one JSON document of per-session usage records to stdout.

Only counters, model ids, timestamps, repo paths and folder names leave this script: never
prompt text or titles. For `git commit` and `gh pr create` calls only, the command's
message and the call's output are read, and the commit's subject, SHA, branch, folder
and PR links are kept. Local `git log` runs in the folders agents committed in, to pin SHAs.
Parsed records are cached per source file so warm runs only re-read files that changed, and records whose
source file disappeared (Claude prunes history after ~30 days) stay cached.
"""
import argparse
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import datetime

from commits import Log, commit_calls, made
from pin import carry, pin_cache
import repos as repo_memory

CACHE_VERSION = 14  # 5: skills per session; 6: commits from the transcript; 7: not mentions of one; 8: commit logs;
# 9: Codex code mode's commands, failures and commits; 10: a fork's cost without its parent's, the advisor's tokens;
# 11: a Codex sub-agent's session; 12: pull requests opened, not mentions of `gh pr create`;
# 13: the failed commands of a Codex without code mode; 14: when tokens and cost were spent
EFFORTS = {"off", "minimal", "low", "medium", "high", "xhigh", "max"}
# Envelope timestamp. JSON escapes quotes inside strings, so this only matches structural keys.
TS = re.compile(rb'"timestamp":"(\d{4}-[^"]+)"')
# A session's commits are the `git commit` calls its agent ran (see commits.py): read from the transcript, so they
# survive a removed worktree and never include another session's work.
TOOL_CATS = {
    **dict.fromkeys(("edit", "write", "multiedit", "notebookedit", "apply_patch", "patch", "ast_edit",
                     "create_file"), "edit"),
    **dict.fromkeys(("read", "grep", "glob", "find", "ls", "list", "search", "lsp", "view"), "read"),
    **dict.fromkeys(("bash", "shell", "exec_command", "local_shell", "eval", "python", "run", "terminal",
                     "debug"), "bash"),
    **dict.fromkeys(("webfetch", "websearch", "web_search", "fetch", "browser"), "web"),
    **dict.fromkeys(("task", "agent", "subagent"), "agent"),
}
TOOL_PREFIXES = (("str_replace", "edit"), ("web_", "web"), ("spawn", "agent"), ("dispatch", "agent"))


def norm_effort(v):
    v = str(v or "").lower()
    v = {"none": "off", "x-high": "xhigh"}.get(v, v)
    return v if v in EFFORTS else None


def ms(s):
    """Epoch ms of an ISO timestamp, 0 when absent or unreadable."""
    try:
        return iso_ms(s)
    except (TypeError, ValueError, AttributeError):
        return 0


def iso_ms(s):
    if isinstance(s, bytes):
        s = s.decode()
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


def tool_cat(name):
    n = str(name or "").lower()
    return TOOL_CATS.get(n) or next((c for p, c in TOOL_PREFIXES if n.startswith(p)), "other")


# A skill is used when Claude calls its Skill tool, or another harness's agent reads the skill's SKILL.md. A skill
# named in a prompt's listing, searched for (glob) or written isn't a use. A plugin prefix is dropped.
SKILL_FILE = re.compile(r"/skills/([^/\s\"']+)/SKILL\.md$")
READ_TOOLS = {"read", "view", "read_file"}


def skill_name(name):
    n = str(name or "").split(":")[-1].strip()
    return n or None


def skill_read(tool, path):
    """The skill a read tool call opens (its SKILL.md), else None."""
    m = SKILL_FILE.search(str(path or "")) if str(tool or "").lower() in READ_TOOLS else None
    return m and skill_name(m.group(1))


def text_of(content):
    """The text of a tool result's content: a string, or a list of {"text"} blocks."""
    if isinstance(content, list):
        return "\n".join(str(c.get("text") or "") for c in content if isinstance(c, dict))
    return str(content or "")


def add_skill(r, name):
    if name:
        r["skills"][name] = r["skills"].get(name, 0) + 1


def git_commits(cmd):
    """How many `git commit`s a shell command runs (a Codex command comes as an argv list)."""
    return len(commit_calls(cmd, None))


def blank(h, sid, sub):
    return {"h": h, "id": sid, "start": None, "end": None, "cwd": None, "sub": sub,
            "models": {}, "effort": None, "tok": 0, "tin": 0, "tout": 0, "tcr": 0, "tcw": 0,
            "cost": 0.0, "req": 0, "tools": 0, "toolErr": 0,
            "tc": dict.fromkeys(("edit", "read", "bash", "web", "agent", "other"), 0),
            "aborts": 0, "apiErr": 0, "compactions": 0, "skills": {}, "commits": 0,
            "commitLog": [], "prs": [], "logComplete": True}


def add_tool(r, name):
    r["tools"] += 1
    r["tc"][tool_cat(name)] += 1


SPENT = ("tok", "tin", "tout", "tcr", "tcw", "cost")  # what a session's "all" holds too: its own plus its sub-agents'
SLOT = 30 * 60000  # when something was spent, to the half hour: fine enough for the hours of the week, in any time zone but a few


def spend(r, t, *amounts):
    """Note amounts (SPENT's, from the first) spent at t (ms), in its half hour."""
    row = r.setdefault("when", {}).setdefault((t or 0) // SLOT * SLOT, [0] * len(SPENT))
    for i, n in enumerate(amounts):
        row[i] += n


def add_usage(r, model, tin, tout, tcr, tcw, cost=0, t=0):
    tin, tout, tcr, tcw = tin or 0, tout or 0, tcr or 0, tcw or 0
    tok = tin + tout + tcr + tcw
    r["tin"] += tin
    r["tout"] += tout
    r["tcr"] += tcr
    r["tcw"] += tcw
    r["tok"] += tok
    r["cost"] += cost or 0
    spend(r, t, tok, tin, tout, tcr, tcw, cost or 0)
    if model and tok:
        r["models"][model] = r["models"].get(model, 0) + tok


def finish(r, efforts):
    r["effort"] = efforts.most_common(1)[0][0] if efforts else None
    r["cost"] = round(r["cost"], 6) or None  # 0 = nothing recorded (e.g. subscription auth)
    return r


def span(r, lo, hi):
    if lo:
        r["start"], r["end"] = iso_ms(lo), iso_ms(hi)


# ---------- omp / pi ----------

def parse_pi(path, h, sub):
    """omp and pi share the pi session format; pi just records fewer fields."""
    r = blank(h, os.path.basename(path)[:-6], sub)
    eff, level, lo, hi, log, forked = Counter(), None, None, None, Log(), None
    with open(path, "rb") as f:
        for line in f:
            m = TS.search(line, 0, 400)
            # a fork copies its parent's entries with their times: the parent's own file counts those (the thinking level
            # it goes on with still holds)
            copied = bool(forked and m and m.group(1) < forked)
            if copied and b'"type":"thinking_level_change"' not in line[:60]:
                continue
            if m and not copied:
                ts = m.group(1)
                lo = ts if lo is None or ts < lo else lo
                hi = ts if hi is None or ts > hi else hi
            head = line[:400]
            try:
                if line.startswith(b'{"type":"message"'):
                    if b'"role":"assistant"' in head:
                        o = json.loads(line)
                        msg = o.get("message") or {}
                        u = msg.get("usage") or {}
                        add_usage(r, msg.get("model"), u.get("input"), u.get("output"),
                                  u.get("cacheRead"), u.get("cacheWrite"), (u.get("cost") or {}).get("total"), ms(o.get("timestamp")))
                        r["req"] += 1
                        stop = msg.get("stopReason")
                        r["aborts"] += stop == "aborted"
                        r["apiErr"] += stop == "error"
                        e = norm_effort(((msg.get("requestControls") or {}).get("effort") or {}).get("topLevel")) or level
                        if e:
                            eff[e] += 1
                        for c in msg.get("content") or ():
                            if isinstance(c, dict) and c.get("type") == "toolCall":
                                add_tool(r, c.get("name"))
                                args = c.get("arguments") if isinstance(c.get("arguments"), dict) else {}
                                add_skill(r, skill_read(c.get("name"), args.get("path") or args.get("file_path")))
                                r["commits"] += git_commits(args.get("command"))
                                log.call(c.get("id"), args.get("command"), args.get("cwd") or r["cwd"], ms(o.get("timestamp")))
                    elif b'"role":"toolResult"' in head:
                        # isError sits after content/details, near the end of the line
                        r["toolErr"] += b'"isError":true' in line[-300:]
                        if log.waits(line):
                            msg = json.loads(line).get("message") or {}
                            log.result(msg.get("toolCallId"), text_of(msg.get("content")), msg.get("isError"))
                elif b'"type":"session"' in head[:40]:
                    o = json.loads(line)
                    r["id"] = o.get("id") or r["id"]
                    r["cwd"] = o.get("cwd")
                    forked = ts if m and o.get("parentSession") else None
                elif b'"type":"thinking_level_change"' in head[:60]:
                    level = norm_effort(json.loads(line).get("thinkingLevel"))
                elif b'"type":"compaction"' in head[:40]:
                    r["compactions"] += 1
                elif b'"type":"model_usage"' in head[:40]:  # side requests (titles, probes): spend, not turns
                    o = json.loads(line)
                    u = o.get("usage") or {}
                    add_usage(r, o.get("model"), u.get("input"), u.get("output"),
                              u.get("cacheRead"), u.get("cacheWrite"), (u.get("cost") or {}).get("total"), ms(o.get("timestamp")))
            except ValueError:
                continue
    log.into(r)
    span(r, lo, hi)
    return [finish(r, eff)]


# ---------- Claude Code ----------

CLAUDE_KEYS = (b'"type":"assistant"', b'"is_error":true', b'"interrupted":true',
               b'"text":"[Request interrupted by user', b'"subtype":"api_error"',
               b'"subtype":"compact_boundary"', b'"type":"cost-state"')
INTERRUPT = "[Request interrupted by user"  # fixed marker Claude writes on Esc; not user prose


def cost_state(line):
    """The running total of a cost-state record's line, None when it has none."""
    try:
        o = json.loads(line)
    except ValueError:
        return None
    usd = o.get("totalCostUSD") if o.get("type") == "cost-state" else None
    return usd if isinstance(usd, (int, float)) else None


def price_weight(u):
    """A reply's share of its session's cost, which Claude Code records only as a total: its tokens at the API's price
    ratios, the same for every Claude model (output 5 x fresh input, a cache write 1.25, a cache read 0.1)."""
    return ((u.get("input_tokens") or 0) + 5 * (u.get("output_tokens") or 0)
            + 1.25 * (u.get("cache_creation_input_tokens") or 0) + 0.1 * (u.get("cache_read_input_tokens") or 0))


def parse_claude(path, sub):
    sid = os.path.basename(path)[:-6]
    r = blank("claude", sid, sub)
    msgs, tools, skills, commits, costs, inherited, lo, hi, log = {}, {}, {}, {}, [], 0, None, None, Log()
    # resuming copies earlier records (keeping their old sessionId) into the new session file;
    # those belong to the original session, so a top-level file only counts its own records
    own = None if sub else f'"sessionId":"{sid}"'.encode()
    with open(path, "rb") as f:
        for line in f:
            if own and own not in line and b'"sessionId":"' in line:
                if b'"type":"cost-state"' in line:
                    inherited = cost_state(line) or inherited
                continue
            m = TS.search(line)
            if m:
                ts = m.group(1)
                lo = ts if lo is None or ts < lo else lo
                hi = ts if hi is None or ts > hi else hi
            if not any(k in line for k in CLAUDE_KEYS) and not (b'"tool_result"' in line and log.waits(line)):
                continue
            try:
                o = json.loads(line)
            except ValueError:
                continue
            t = o.get("type")
            if sub and o.get("sessionId"):  # the session that started it, in a fork's copy of this file too
                r["parent"] = o["sessionId"]
            if t == "assistant":
                r["cwd"] = r["cwd"] or o.get("cwd")
                msg = o.get("message") or {}
                # streamed responses repeat one message id across records; last usage wins
                msgs[msg.get("id") or o.get("uuid")] = (msg.get("model"), msg.get("usage") or {},
                                                        o.get("perTurnEffort") or o.get("effort"),
                                                        ms(o.get("timestamp")), len(costs))
                for c in msg.get("content") or ():
                    if isinstance(c, dict) and c.get("type") == "tool_use":
                        tools[c.get("id")] = c.get("name")
                        if c.get("name") == "Skill":  # keyed by call id: a streamed repeat counts once
                            skills[c.get("id")] = skill_name((c.get("input") or {}).get("skill"))
                        commits[c.get("id")] = git_commits((c.get("input") or {}).get("command"))
                        log.call(c.get("id"), (c.get("input") or {}).get("command"), o.get("cwd"), ms(o.get("timestamp")))
            elif t == "user":
                content = (o.get("message") or {}).get("content")
                content = content if isinstance(content, list) else ()
                r["toolErr"] += sum(1 for c in content if isinstance(c, dict)
                                    and c.get("type") == "tool_result" and c.get("is_error") is True)
                tur = o.get("toolUseResult")
                for c in content:
                    if isinstance(c, dict) and c.get("type") == "tool_result":
                        log.result(c.get("tool_use_id"), text_of(c.get("content")), c.get("is_error") is True,
                                   tur.get("gitOperation") if isinstance(tur, dict) else None)
                r["aborts"] += (isinstance(tur, dict) and tur.get("interrupted") is True) or any(
                    isinstance(c, dict) and c.get("type") == "text" and str(c.get("text")).startswith(INTERRUPT)
                    for c in content)
            elif t == "system":
                r["apiErr"] += o.get("subtype") == "api_error"
                r["compactions"] += o.get("subtype") == "compact_boundary"
            elif t == "cost-state":
                costs.append((o.get("totalCostUSD") or 0, hi))
    # a fork's total goes on from its parent's, which the parent's own file already counts; its first total says whether
    # it did, or started again from 0
    before = inherited if costs and costs[0][0] >= inherited else 0
    cost = costs[-1][0] - before if costs else 0
    for i, (total, at) in enumerate(costs):  # each total's new part, over the replies since the one before
        paid = [(t, price_weight(u)) for _, u, _, t, n in msgs.values() if n == i]
        whole = sum(w for _, w in paid)
        for t, w in paid if whole else [(ms(at), 1)]:
            spend(r, t, 0, 0, 0, 0, 0, (total - before) * w / (whole or 1))
        before = total
    eff = Counter()
    for model, u, e, t, _ in msgs.values():
        # the advisor's requests ride in the message's usage.iterations, each with its own model
        advisor = [(x.get("model"), x) for x in u.get("iterations") or ()
                   if isinstance(x, dict) and x.get("type") == "advisor_message"]
        for who, x in [(model, u), *advisor]:
            add_usage(r, who, x.get("input_tokens"), x.get("output_tokens"),
                      x.get("cache_read_input_tokens"), x.get("cache_creation_input_tokens"), t=t)
        e = norm_effort(e)
        if e:
            eff[e] += 1
    for name in tools.values():
        add_tool(r, name)
    for name in skills.values():
        add_skill(r, name)
    r["req"], r["cost"], r["commits"] = len(msgs), cost, sum(commits.values())
    log.into(r)
    span(r, lo, hi)
    return [finish(r, eff)]


# ---------- Codex ----------

CODEX_KEYS = (b'"type":"token_count"', b'"type":"function_call"', b'"type":"custom_tool_call"',
              b'"type":"local_shell_call"', b'"type":"web_search_call"', b'"type":"turn_aborted"',
              b'"type":"compacted"', b'"type":"item_completed"', b'"type":"function_call_output"')
CODEX_WRAPPER = "exec"  # Codex 0.172+ code mode: one call runs a script of tool calls; its item_completed records say what ran
CODEX_SHELL = {"shell", "exec_command", "local_shell", "apply_patch"}  # without code mode, these calls are the commands themselves
CODEX_RAN = CODEX_SHELL | {"write_stdin"}  # calls whose output says how a command ended (write_stdin's: one started earlier)
CODEX_EXIT = re.compile(r"(?:exit code:?|exited with code) (-?\d+)", re.I)
CODEX_TOOLS = ("function_call", "custom_tool_call", "local_shell_call", "web_search_call")


def rollout_lines(path):
    if path.endswith(".zst"):
        if not shutil.which("zstd"):
            return None
        p = subprocess.run(["zstd", "-dcq", path], capture_output=True)
        return p.stdout.splitlines() if p.returncode == 0 else None  # corrupt: fall back to the db row
    with open(path, "rb") as f:
        return f.read().splitlines()


def codex_output(out):
    """(text, failed) of a function_call_output: plain text, or JSON {"output", "metadata": {"exit_code"}}."""
    code = None
    if isinstance(out, str) and out.startswith("{"):
        try:
            o = json.loads(out)
            out, code = o.get("output"), (o.get("metadata") or {}).get("exit_code")
        except (ValueError, AttributeError):
            pass
    text = text_of(out)
    # the exit code, when given, beats the text; what the command printed, under "Output:", says nothing
    m = CODEX_EXIT.search(text.split("\nOutput:", 1)[0]) if code is None else None
    return text, bool(code) or (m is not None and m.group(1) != "0")


def codex_parent(source):
    """The thread that started a Codex sub-agent ({"subagent": {"thread_spawn": {"parent_thread_id"}}}), else None."""
    try:
        return json.loads(source)["subagent"]["thread_spawn"]["parent_thread_id"]
    except (ValueError, KeyError, TypeError):
        return None


def codex_tokens(u):
    """(all, fresh input, output, cache read, cache write) of a token_count's running total."""
    cached, cw = u.get("cached_input_tokens") or 0, u.get("cache_write_input_tokens") or 0
    tin, tout = max((u.get("input_tokens") or 0) - cached - cw, 0), u.get("output_tokens") or 0
    return tin + tout + cached + cw, tin, tout, cached, cw


def codex_record(row, path):
    tid, start, end, source, model, effort, tokens, cwd = row
    sub = "subagent" in (source or "")
    r = blank("codex", tid, sub)
    r.update(start=int(start), end=int(end), cwd=cwd, tok=tokens or 0, parent=codex_parent(source) if sub else None,
             tin=None, tout=None, tcr=None, tcw=None, cost=None, effort=norm_effort(effort), commits=None)
    if model and tokens:
        r["models"] = {model: tokens}
    lines = rollout_lines(path) if path and os.path.exists(path) else None
    if lines is None:
        r["logComplete"] = False  # no rollout, so no results to read
        return [r]
    usage, r["commits"], log, items, shell, ran, failed = None, 0, Log(), 0, [], set(), 0
    for line in lines:
        if not any(k in line for k in CODEX_KEYS) and not log.waits(line):
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        p = o.get("payload") if isinstance(o.get("payload"), dict) else {}
        pt = p.get("type") if o.get("type") in ("event_msg", "response_item") else o.get("type")
        if pt == "token_count" and p.get("info"):
            u = p["info"].get("total_token_usage")
            if u and u != usage:  # token_count repeats between requests; a change = one request
                r["req"] += 1
                now, was = codex_tokens(u), codex_tokens(usage or {})
                if now[0] < was[0]:  # the count began again, and the last one is the session's
                    r["when"], was = {}, codex_tokens({})
                spend(r, ms(o.get("timestamp")), *(a - b for a, b in zip(now, was)))
                usage = u
        elif pt == "item_completed" and isinstance(p.get("item"), dict):
            items += codex_item(r, None if shell else log, p["item"], cwd, ms(o.get("timestamp")))
        elif pt in CODEX_TOOLS:
            name = p.get("name") or pt[:-5]  # local_shell_call -> local_shell, web_search_call -> web_search
            if name == CODEX_WRAPPER and pt == "custom_tool_call":
                continue
            if name in CODEX_RAN and isinstance(p.get("call_id"), str):
                ran.add(p["call_id"])
            if name in CODEX_SHELL:
                shell.append(name)  # counted at the end, unless item records counted the commands already
            else:
                add_tool(r, name)
            try:
                args = json.loads(p.get("arguments") or "{}")
            except (TypeError, ValueError):
                args = {}
            args = args if isinstance(args, dict) else {}
            add_skill(r, skill_read(p.get("name"), args.get("path") or args.get("file_path")))
            cmd = args.get("command") or args.get("cmd") or (p.get("action") or {}).get("command")
            r["commits"] += git_commits(cmd)
            log.call(p.get("call_id"), cmd, args.get("workdir") or cwd, ms(o.get("timestamp")))
        elif pt == "function_call_output":
            text, bad = codex_output(p.get("output"))
            failed += bad and isinstance(p.get("call_id"), str) and p["call_id"] in ran
            log.result(p.get("call_id"), text, bad)
        elif pt == "turn_aborted":
            r["aborts"] += 1
        elif pt == "compacted":
            r["compactions"] += 1
    if not items:
        r["toolErr"] += failed
        for name in shell:
            add_tool(r, name)
    log.into(r)
    if usage:
        r.update(zip(SPENT, codex_tokens(usage)))
        if model:
            r["models"] = {model: r["tok"]}
    return [r]


def codex_item(r, log, it, cwd, t):
    """One item_completed record: a command (its exit code, and its commits), a file change, an MCP call or a web
    search counts as a tool call. 1 when it was a command or a file change (the work the calls' records then leave
    out), else 0. log None: the commands' own calls were read already (no code mode), so their commits were too."""
    ty, cid = it.get("type"), it.get("id") if isinstance(it.get("id"), str) else None
    if ty == "CommandExecution":
        add_tool(r, "exec_command")
        code = it.get("exit_code")
        r["toolErr"] += isinstance(code, int) and code != 0
        where = it.get("cwd") if isinstance(it.get("cwd"), str) else None
        where = where[len("file://"):] if where and where.startswith("file://") else where or cwd
        if log is not None:
            r["commits"] += git_commits(it.get("command"))
            log.call(cid, it.get("command"), where, t)
            log.result(cid, it.get("aggregated_output") if isinstance(it.get("aggregated_output"), str) else "",
                       isinstance(code, int) and code != 0)
        return 1
    if ty == "FileChange":
        add_tool(r, "apply_patch")
        r["toolErr"] += it.get("status") == "failed"
        return 1
    if ty in ("McpToolCall", "WebSearch"):
        add_tool(r, "web_search" if ty == "WebSearch" else str(it.get("tool") or "mcp"))
    return 0


def scan_codex(home, cache, seen):
    db = os.path.join(home, ".codex", "state_5.sqlite")
    if not os.path.exists(db):
        return
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        rows = con.execute("select id, rollout_path, created_at*1000, updated_at*1000, source, model,"
                           " reasoning_effort, tokens_used, cwd from threads").fetchall()
    finally:
        con.close()
    has_zstd = bool(shutil.which("zstd"))  # installing zstd later re-parses compressed rollouts
    for tid, path, *rest in rows:
        row = (tid, *rest)
        if path and not os.path.exists(path) and os.path.exists(path + ".zst"):
            path += ".zst"  # Codex compresses old rollouts in place without updating the row
        # keyed per thread, so compressing a rollout replaces its entry instead of duplicating it;
        # the row changes with the thread, so it is part of the freshness stamp
        cached(cache, seen, f"{db}#{tid}",
               lambda: [stamp(path) if path and os.path.exists(path) else None, rest[1], rest[5], has_zstd],
               lambda: codex_record(row, path))


# ---------- OpenCode ----------

def parse_opencode(db):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        sessions = con.execute("select id, parent_id, directory, time_created, time_updated from session").fetchall()
        msgs = con.execute(
            "select session_id, json_extract(data,'$.role'), json_extract(data,'$.modelID'),"
            " json_extract(data,'$.variant'), json_extract(data,'$.error.name'),"
            " json_extract(data,'$.tokens.input'), json_extract(data,'$.tokens.output'),"
            " json_extract(data,'$.tokens.reasoning'), json_extract(data,'$.tokens.cache.read'),"
            " json_extract(data,'$.tokens.cache.write'), json_extract(data,'$.cost'), json_extract(data,'$.time.created') from message").fetchall()
        parts = con.execute(
            "select session_id, t, tool, count(*), sum(s='error') from"
            " (select session_id, json_extract(data,'$.type') t, json_extract(data,'$.tool') tool,"
            " json_extract(data,'$.state.status') s from part) where t in ('tool','compaction')"
            " group by session_id, t, tool").fetchall()
        reads = con.execute(
            "select session_id, json_extract(data,'$.tool'), json_extract(data,'$.state.input.filePath') from part"
            " where json_extract(data,'$.type') = 'tool' and data like '%SKILL.md%'").fetchall()
        shells = con.execute(
            "select session_id, id, json_extract(data,'$.state.input.command'), json_extract(data,'$.state.output'),"
            " json_extract(data,'$.state.status') = 'error' or coalesce(json_extract(data,'$.state.metadata.exit'), 0) != 0,"
            " json_extract(data,'$.state.time.start') from part"
            " where json_extract(data,'$.type') = 'tool' and (data like '%commit%' or data like '%pr%create%')").fetchall()
    finally:
        con.close()
    recs, effs = {}, {}
    for sid, parent, cwd, t0, t1 in sessions:
        r = recs[sid] = blank("opencode", sid, parent is not None)
        r.update(start=t0, end=t1, cwd=cwd, parent=parent)
        effs[sid] = Counter()
    for sid, role, model, variant, err, tin, tout, reason, tcr, tcw, cost, t in msgs:
        r = recs.get(sid)
        if r is None:
            continue
        e = norm_effort(variant)
        if e:
            effs[sid][e] += 1
        if role == "assistant":
            r["req"] += 1
            r["aborts"] += err == "MessageAbortedError"
            r["apiErr"] += err == "APIError"
            add_usage(r, model, tin, (tout or 0) + (reason or 0), tcr, tcw, cost, t)
    for sid, t, tool, n, err in parts:
        r = recs.get(sid)
        if r is None:
            continue
        if t == "compaction":
            r["compactions"] += n
        else:
            r["tools"] += n
            r["tc"][tool_cat(tool)] += n
            r["toolErr"] += err or 0
    for sid, tool, path in reads:
        if sid in recs:
            add_skill(recs[sid], skill_read(tool, path))
    logs = {sid: Log() for sid in recs}
    for sid, pid, cmd, out, failed, t0 in shells:
        if sid in recs:
            recs[sid]["commits"] += git_commits(cmd)
            logs[sid].call(pid, cmd, recs[sid]["cwd"], t0 or 0)
            logs[sid].result(pid, out, failed)
    for sid, log in logs.items():
        log.into(recs[sid])
    return [finish(r, effs[sid]) for sid, r in recs.items()]


# ---------- cache + discovery ----------

def stamp(path):
    s = os.stat(path)
    return [s.st_mtime_ns, s.st_size]


def cached(cache, seen, key, st, parse):
    """st and parse are callables so a file vanishing mid-walk only skips that file."""
    seen.add(key)
    try:
        st = st()
        e = cache.get(key)
        if not e or e["st"] != st:
            cache[key] = {"st": st, "r": carry(e, parse())}
    except Exception as ex:  # one bad file must not drop the rest
        print(f"usage scan: {key}: {type(ex).__name__}: {ex}", file=sys.stderr)


# A first scan of a long history parses thousands of files: past this many new or changed ones, they're split across
# processes (parsing is pure Python, so threads wouldn't run it in parallel). A warm scan has few and stays in one.
PARALLEL_MIN = 32


def parse_file(job):
    """One session file of a tree harness ("claude", "omp" or "pi"): module-level so worker processes can run it."""
    h, path, sub = job
    return parse_claude(path, sub) if h == "claude" else parse_pi(path, h, sub)


def scan_tree(root, cache, seen, h):
    """Session files at <root>/<slug>/<file>.jsonl; anything nested deeper is a sub-agent. Unchanged files keep their
    cached records; new or changed ones are parsed, across processes when there are many."""
    stale = []
    for d, _, files in os.walk(root):
        sub = os.path.relpath(d, root).count(os.sep) > 0
        for name in files:
            if name.endswith(".jsonl"):
                p = os.path.join(d, name)
                seen.add(p)
                try:
                    st = stamp(p)
                except OSError:
                    continue  # vanished mid-walk
                if cache.get(p, {}).get("st") != st:
                    stale.append((p, st, sub))
    jobs = [(h, p, sub) for p, _, sub in stale]
    if len(jobs) >= PARALLEL_MIN:
        with ProcessPoolExecutor() as pool:
            results = list(pool.map(safe_parse, jobs, chunksize=8))
    else:
        results = [safe_parse(j) for j in jobs]
    for (p, st, _), r in zip(stale, results):
        if r is not None:  # one bad file must not drop the rest (safe_parse said why)
            cache[p] = {"st": st, "r": carry(cache.get(p), r)}


def safe_parse(job):
    try:
        return parse_file(job)
    except Exception as ex:
        print(f"usage scan: {job[1]}: {type(ex).__name__}: {ex}", file=sys.stderr)
        return None


def scan_opencode(home, cache, seen):
    db = os.path.join(home, ".local", "share", "opencode", "opencode.db")
    if os.path.exists(db):
        wal = db + "-wal"
        cached(cache, seen, db, lambda: [stamp(db), stamp(wal) if os.path.exists(wal) else None],
               lambda: parse_opencode(db))


HARNESSES = {
    "omp": lambda home, c, s: scan_tree(os.path.join(home, ".omp", "agent", "sessions"), c, s, "omp"),
    "claude": lambda home, c, s: scan_tree(os.path.join(home, ".claude", "projects"), c, s, "claude"),
    "codex": scan_codex,
    "opencode": scan_opencode,
    "pi": lambda home, c, s: scan_tree(os.path.join(home, ".pi", "agent", "sessions"), c, s, "pi"),
}


def load_cache(path):
    try:
        with open(path) as f:
            c = json.load(f)
        files = c["files"]
        if c.get("v") == CACHE_VERSION:
            return files
        v = c.get("v")
        if isinstance(v, int) and 7 <= v < CACHE_VERSION:  # no commit logs: no stamp makes each live source re-parse,
            return {k: {**e, "st": None} for k, e in files.items()}  # and a failed re-parse keeps the old record
        return {}
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        return {}


def save_cache(path, files):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        f.write(json.dumps({"v": CACHE_VERSION, "files": files}, separators=(",", ":")))
    os.replace(tmp, path)


# ---------- git ----------

def known_repos(cache, path, quick=False):
    """{folder: repo} for every folder a session ran or committed in (repos.py), the memory saved when git said more."""
    recs = [r for e in cache.values() for r in e["r"]]
    folders = {r.get("cwd") for r in recs} | {c.get("dir") for r in recs for c in r.get("commitLog") or ()
                                              if isinstance(c, dict)}
    folders = {f for f in folders if isinstance(f, str) and f}
    known = repo_memory.load(path)
    got, learned = repo_memory.resolve(folders, known, quick)
    if learned != known:
        try:
            repo_memory.save(path, learned)
        except Exception as ex:  # learned again next scan, while git can still say
            print(f"usage scan: repos: {type(ex).__name__}: {ex}", file=sys.stderr)
    return got


def place_of(repo, cwd):
    """A session's project, for display only: its repo's name, else the name of the folder it ran in, a removed
    worktree's repo (<repo>/.claude/worktrees/<name>) when that's where it was."""
    path = repo or (str(cwd).split("/.claude/worktrees/")[0] if cwd else None)
    if not path:
        return None
    if path.rstrip("/") == os.path.expanduser("~"):
        return "home folder"
    if re.match(r"^(/private)?(/tmp|/var/folders)(/|$)", path):
        return "temporary folder"  # scratch work, not a project
    return os.path.basename(path.rstrip("/")) or None


def parent_of(key, r, cache, known):
    """A sub-agent's session, as (harness, id): its log names it (Claude Code, OpenCode, Codex). Where it doesn't, or that
    session isn't `known`, a tree harness keeps a sub-agent's file in a folder named after the session's file
    (<slug>/<session>/subagents/<agent>.jsonl, <slug>/<session>/<agent>.jsonl)."""
    if r.get("parent") and (r["h"], r["parent"]) in known:
        return r["h"], r["parent"]
    d = os.path.dirname(key)
    for _ in range(2):
        e = cache.get(d + ".jsonl")
        if e and e["r"]:
            return e["r"][0]["h"], e["r"][0]["id"]
        d = os.path.dirname(d)
    return None


def session_of(k, parents):
    """The top-level session a sub-agent works for, as (harness, id); None when a link on the way is missing."""
    seen = set()
    while k in parents and k not in seen:
        seen.add(k)
        k = parents[k]
    return None if k in seen else k


def sessions(cache):
    """({(harness, id): record}, {a sub-agent's (harness, id): its session's, or None}), each session once: forks copy
    Claude sub-agent transcripts verbatim into the new session's folder, and the fullest copy is kept. Of two as full,
    the one read by this version: a moved project's old path keeps a record from before commit logs (load_cache's "st")."""
    best = {}
    for key, e in cache.items():
        for r in e["r"]:
            k, rank = (r["h"], r["id"]), (r["req"], e.get("st") is not None)
            if r["start"] is not None and (r["req"] or r["tok"]) and (k not in best or rank > best[k][2]):
                best[k] = (r, key, rank)
    parents = {k: parent_of(key, r, cache, best) for k, (r, key, _) in best.items() if r["sub"]}
    return {k: r for k, (r, _, _) in best.items()}, {k: session_of(k, parents) for k in parents}


def commits_made(recs):
    """When (ms) each commit was made by a session's `git commit` calls (recs: its record, then its sub-agents'): all of
    them, less those the logs show failed or only amended one (commits.py's made). A call that isn't in a log is put at
    the session's start. None when its own has no transcript to read."""
    if recs[0].get("commits") is None:
        return None
    start, log = recs[0]["start"], [c for r in recs for c in r.get("commitLog") or ()]
    return [c["t"] or start for c in made(log)] + [start] * (sum(r.get("commits") or 0 for r in recs) - len(log))


def when(r, commits):
    """[[half hour (ms), *SPENT, commits]] of a session that has more than one; None for one that hasn't, or whose log was
    gone before times were kept: all of it counts at its start."""
    if not r.get("when"):
        return None
    rows = {}
    for t, amounts in [*((int(t), spent) for t, spent in r["when"].items()), *((t, [0] * len(SPENT) + [1]) for t in commits or ())]:
        row = rows.setdefault((t or r["start"]) // SLOT * SLOT, [0] * (len(SPENT) + 1))
        for i, n in enumerate(amounts):
            row[i] += n
    return [[t, *row[:-2], round(row[-2], 6), row[-1]] for t, row in sorted(rows.items())] if len(rows) > 1 else None


def known_sum(values):
    """The sum of the known values, None when none is."""
    known = [v for v in values if v is not None]
    return sum(known) if known else None


# ---------- main ----------

def scan(home, quick=False):
    app = os.environ.get("HERDR_APP_HOME") or os.path.join(home, ".config", "herdr-app")
    cache_path = os.path.join(app, "data", "usage", "cache.json")
    cache, seen = load_cache(cache_path), set()
    for name, fn in HARNESSES.items():
        try:
            fn(home, cache, seen)
        except Exception as ex:
            print(f"usage scan: {name}: {type(ex).__name__}: {ex}", file=sys.stderr)
            seen.update(k for k, e in cache.items() if any(r["h"] == name for r in e["r"]))  # keep its sessions
    # keep vanished sources (pruned history); drop entries whose source still exists but was not seen
    cache = {k: v for k, v in cache.items() if k in seen or not os.path.exists(k.split("#")[0])}
    try:
        repos = known_repos(cache, os.path.join(app, "data", "usage", "repos.json"), quick)
    except Exception as ex:  # sessions show without repos this time
        print(f"usage scan: repos: {type(ex).__name__}: {ex}", file=sys.stderr)
        repos = {}
    try:
        cache = pin_cache(cache, repos)  # SHAs, while git still has them
    except Exception as ex:  # unpinned entries are tried again next scan
        print(f"usage scan: pin: {type(ex).__name__}: {ex}", file=sys.stderr)
    save_cache(cache_path, cache)

    recs, owners = sessions(cache)
    subs = {}  # a sub-agent's work is its session's work too, however deep
    for k, owner in owners.items():
        subs.setdefault(owner, []).append(recs[k])
    out = []
    for r in recs.values():
        repo = repos.get(r["cwd"])
        own = subs.get((r["h"], r["id"]), []) if not r["sub"] else []
        commits = commits_made([r, *own])
        spread = when(r, commits)
        out.append({"h": r["h"], "id": r["id"], "start": r["start"], "end": r["end"], "repo": repo,
                    "where": place_of(repo, r["cwd"]),
                    "sub": r["sub"], "models": r["models"], "effort": r["effort"], "tok": r["tok"],
                    "tin": r["tin"], "tout": r["tout"], "tcr": r["tcr"], "tcw": r["tcw"], "cost": r["cost"],
                    "req": r["req"], "tools": r["tools"], "toolErr": r["toolErr"], "tc": r["tc"], "aborts": r["aborts"],
                    "apiErr": r["apiErr"], "compactions": r["compactions"], "commits": None if commits is None else len(commits),
                    "skills": r.get("skills") or {}, **({"when": spread} if spread else {}),
                    **({"all": {k: known_sum(x[k] for x in (r, *own)) for k in SPENT}} if own else {})})
    return {"scanned_at": int(time.time() * 1000), "sessions": out}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--home", default=os.path.expanduser("~"), help="replaces ~ for all sources (tests)")
    ap.add_argument("--quick", action="store_true", help="ask git only about folders it hasn't named before")
    args = ap.parse_args()
    sys.stdout.write(json.dumps(scan(args.home, args.quick), separators=(",", ":")))


if __name__ == "__main__":
    main()
