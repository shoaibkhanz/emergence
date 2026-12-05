"""Commit entries from one tool call: the `git commit`s a shell command runs, and what its result says became of each.

Pure functions over a command and its result; the harness parsers in scan.py feed them."""
from __future__ import annotations

import posixpath
import re

HEREDOC_OP = re.compile(r"<<-?\s*(['\"]?)(\w+)\1")
SUBST_HEREDOC = re.compile(r"\$\(\s*cat\s*<<-?\s*(['\"]?)(\w+)\1[^\n]*\n(.*?)\n\s*\2\b", re.S)
SHORT_FLAGS = re.compile(r"-[A-Za-z]+$")
GIT_ARG_OPTS = {"--git-dir", "--work-tree", "--namespace", "--exec-path"}
BRACKET = re.compile(r"^\[(.+?)(?: \(root-commit\))? ([0-9a-f]{7,40})\]", re.M)
ONELINE = re.compile(r"^([0-9a-f]{7,40}) (?:\([^)]*\) )?(.*?)\s*$", re.M)
CHANGED = re.compile(r"\b\d+ files? changed")
NOTHING = re.compile(r"nothing (?:added )?to commit|no changes added to commit")
PR_URL = re.compile(r"^\s*(https://github\.com/[^/\s]+/[^/\s]+/pull/(\d+))\s*$", re.M)


def _segments(text):
    """The shell text as [(words, heredoc bodies)], one per simple command. Splits on `&& ; || | ( )` and newlines
    outside quotes; a heredoc body belongs to the command that opened it and is never parsed as commands."""
    segs, words, bodies, pending = [], [], [], []
    cur = None
    i, n = 0, len(text)

    def word():
        nonlocal cur
        if cur is not None:
            words.append(cur)
            cur = None

    def seg():
        nonlocal words, bodies
        word()
        if words or bodies:
            segs.append((words, bodies))
        words, bodies = [], []

    while i < n:
        c = text[i]
        if c == "'":
            j = text.find("'", i + 1)
            j = n if j < 0 else j
            cur = (cur or "") + text[i + 1:j]
            i = j + 1
        elif c == '"':
            buf, i = "", i + 1
            while i < n and text[i] != '"':
                if text[i] == "\\" and i + 1 < n and text[i + 1] in '"\\$`':
                    i += 1
                buf += text[i]
                i += 1
            cur = (cur or "") + buf
            i += 1
        elif c == "\\":
            cur = (cur or "") + ("" if text[i + 1:i + 2] == "\n" else text[i + 1:i + 2])
            i += 2
        elif c == "<" and text.startswith("<<", i) and not text.startswith("<<<", i) and HEREDOC_OP.match(text, i):
            m = HEREDOC_OP.match(text, i)
            word()
            pending.append(m.group(2))
            i = m.end()
        elif c == "\n":
            i += 1
            for delim in pending:
                lines = []
                while i < n:
                    j = text.find("\n", i)
                    line = text[i:n if j < 0 else j]
                    i = n if j < 0 else j + 1
                    if line.strip() == delim:
                        break
                    lines.append(line)
                bodies.append("\n".join(lines))
            pending.clear()
            seg()
        elif c in ";&|()":
            seg()
            i += 1
        elif c.isspace():
            word()
            i += 1
        elif c == "#" and cur is None:
            j = text.find("\n", i)
            i = n if j < 0 else j
        else:
            cur = (cur or "") + c
            i += 1
    seg()
    return segs


def _cd(base, to):
    """The folder after `cd to` from base; None when it can't be known (no base, `~`, `$X`, `-`)."""
    if not to or to[0] in "~$-":
        return None
    if to.startswith("/"):
        return posixpath.normpath(to)
    return posixpath.normpath(posixpath.join(base, to)) if base else None


def _first_line(value):
    m = SUBST_HEREDOC.match(value.strip())
    line = (m.group(3) if m else value).strip().split("\n")[0].strip()
    return line or None


def _subject(args, bodies):
    """The first -m (or `-F -` from the heredoc) message's first line; None when it comes from anywhere else."""
    i = 0
    while i < len(args):
        a, nxt = args[i], args[i + 1] if i + 1 < len(args) else ""
        if a in ("-F", "--file"):
            return _first_line(bodies[0]) if nxt == "-" and bodies else None
        if a == "--message":
            return _first_line(nxt)
        if a.startswith("--message="):
            return _first_line(a[10:])
        if SHORT_FLAGS.match(a) and "m" in a:
            rest = a[a.index("m") + 1:]
            return _first_line(rest or nxt)
        i += 1
    return None


def commit_calls(cmd, cwd):
    """The `git commit`s a shell command runs, in order: {"s": subject or None, "amend", "dir"}. A Codex command comes
    as an argv list. Quoted text and heredoc bodies never count: a script or message that mentions one doesn't run it."""
    text = " ".join(map(str, cmd)) if isinstance(cmd, list) else str(cmd or "")
    if "commit" not in text:  # a `git commit` always spells it out; skip tokenising the rest
        return []
    calls, cur = [], cwd
    for words, bodies in _segments(text):
        if words[:1] == ["cd"]:
            cur = _cd(cur, words[1] if len(words) > 1 else None)
        if "git" not in words:
            continue
        k, d = words.index("git") + 1, cur
        while k < len(words) and words[k].startswith("-"):
            opt = words[k]
            if opt in ("-C", "-c") or opt in GIT_ARG_OPTS:
                if opt == "-C" and k + 1 < len(words):
                    d = _cd(d, words[k + 1])
                k += 1
            k += 1
        if words[k:k + 1] == ["commit"]:
            args = words[k + 1:]
            calls.append({"s": _subject(args, bodies), "amend": "--amend" in args, "dir": d})
    return calls


def read_result(calls, output, err, git_op):
    """Each call with what its result shows: sha, branch, ok (True landed, False didn't, None unknown), err.
    Evidence wins over the error flag. Sources, best first: Claude's gitOperation.commit, git's own `[branch sha]`
    lines (one per call, in order), a `<sha> <subject>` line (git log --oneline) matching the call's subject."""
    text = str(output or "")
    op = git_op if isinstance(git_op, dict) else None
    brackets = BRACKET.findall(text)
    oneline = ONELINE.findall(text)
    changed = bool(CHANGED.search(text))
    out = []
    for i, call in enumerate(calls):
        branch = sha = None
        if op and op.get("sha") and i == len(calls) - 1:
            sha, branch = op["sha"], op.get("branch")
        elif i < len(brackets):
            branch, sha = brackets[i]
            branch = None if branch == "detached HEAD" else branch
        elif call.get("s"):
            sha = next((s for s, subj in reversed(oneline) if subj == call["s"]), None)
        if sha:
            ok = True
        elif NOTHING.search(text):
            ok = False
        elif changed and len(calls) == 1:
            ok = True
        elif err:
            ok = False
        else:
            ok = None
        out.append({**call, "sha": sha, "branch": branch, "ok": ok, "err": err})
    return out


def pr_links(output, git_op):
    """[{"n", "url"}] the call opened: Claude's gitOperation.pr, else a github pull URL on a line of its own."""
    pr = git_op.get("pr") if isinstance(git_op, dict) and "pr" in git_op else git_op
    if isinstance(pr, dict) and pr.get("number") and pr.get("url"):
        return [{"n": int(pr["number"]), "url": pr["url"]}]
    seen = {}
    for url, n in PR_URL.findall(str(output or "")):
        seen.setdefault(url, {"n": int(n), "url": url})
    return list(seen.values())


RESULT_ID = re.compile(rb'"(?:tool_use_id|call_id|toolCallId)"\s*:\s*"([^"\\]+)"')  # Claude, Codex, omp
PR_CREATE = re.compile(r"\bgh\s+pr\s+create\b")


class Log:
    """One session file's commit and PR calls, by call id, with their results. A repeat of a call (streamed records)
    changes nothing; a call whose result never came stays in with ok None."""

    def __init__(self):
        self.calls, self.results, self.waiting = {}, {}, set()

    def call(self, cid, cmd, cwd, t):
        """Note a tool call's command; only a `git commit` or `gh pr create` is kept."""
        if not isinstance(cid, str) or not cid:  # a malformed line must not crash or merge calls
            return
        calls = commit_calls(cmd, cwd)
        text = " ".join(map(str, cmd)) if isinstance(cmd, list) else str(cmd or "")
        pr = "pr" in text and bool(PR_CREATE.search(text))
        if (calls or pr) and cid not in self.calls:
            for c in calls:
                c["dir"] = c["dir"] or cwd  # the commit ran there when the command doesn't say otherwise
            self.calls[cid] = {"calls": calls, "pr": pr, "t": t}
            self.waiting.add(cid)

    def waits(self, line):
        """True when a raw (bytes) line names the id of a call noted so far that has no result yet."""
        return bool(self.waiting) and any(m.decode("utf-8", "replace") in self.waiting for m in RESULT_ID.findall(line))

    def result(self, cid, output, err, git_op=None):
        """The result of call cid; git_op is Claude's toolUseResult.gitOperation."""
        if isinstance(cid, str) and cid in self.calls:
            self.waiting.discard(cid)
            self.results[cid] = (output, bool(err), git_op if isinstance(git_op, dict) else {})

    def into(self, r):
        """Set r's commitLog (ordered by time) and prs."""
        log, prs = [], {}
        for cid, c in self.calls.items():
            output, err, op = self.results.get(cid, ("", False, {}))
            log += [{**e, "t": c["t"]} for e in read_result(c["calls"], output, err, op.get("commit"))]
            if c["pr"] and cid in self.results:
                for p in pr_links(output, op):
                    prs.setdefault(p["url"], p)
        r["commitLog"] = sorted(log, key=lambda e: e["t"])
        r["prs"] = list(prs.values())
