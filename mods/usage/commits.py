"""Commit entries from one tool call: the `git commit`s a shell command runs, and what its result says became of each.

Pure functions over a command and its result; the harness parsers in scan.py feed them."""
from __future__ import annotations

import posixpath
import re

HEREDOC_OP = re.compile(r"<<-?\s*(['\"]?)(\w+)\1")
SUBST_HEREDOC = re.compile(r"\$\(\s*cat\s*<<-?\s*(['\"]?)(\w+)\1[^\n]*\n(.*?)\n\s*\2\b", re.S)
# `-m "$(cat <<'EOF' ... EOF\n)"` (Claude Code's form): a `"` in the body would end the quoted string early.
QUOTED_HEREDOC = re.compile(r"\"\$\(\s*cat\s*<<(-?)\s*(['\"]?)(\w+)\2[^\n]*\n(.*?)\n[\t ]*\3[\t ]*\n\s*\)\"", re.S)
SHORT_FLAGS = re.compile(r"-[A-Za-z]+$")
GIT_ARG_OPTS = {"--git-dir", "--work-tree", "--namespace", "--exec-path"}
BRACKET = re.compile(r"^\[(.+?)(?: \(root-commit\))? ([0-9a-f]{7,40})\] ?(.*?)\s*$", re.M)
ONELINE = re.compile(r"^([0-9a-f]{7,40}) (?:\([^)]*\) )?(.*?)\s*$", re.M)
CHANGED = re.compile(r"\b\d+ files? changed")
NOTHING = re.compile(r"nothing (?:added )?to commit|no changes added to commit")
NO_BRANCH = ("HEAD", "detached HEAD")
PR_URL = re.compile(r"^\s*(https://github\.com/[^/\s]+/[^/\s]+/pull/(\d+))\s*$", re.M)


SUBST = re.compile(r"\$\(|`")


def _segments(text, mark=False):
    """The shell text as [(words, heredoc bodies)], one per simple command. Splits on `&& ; || | ( )` and newlines
    outside quotes; a heredoc body belongs to the command that opened it and is never parsed as commands. `mark` puts
    a NUL before each `$(` and backtick the shell takes as plain text (in single quotes, or escaped)."""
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
            cur = (cur or "") + (SUBST.sub("\0\\g<0>", text[i + 1:j]) if mark else text[i + 1:j])
            i = j + 1
        elif c == '"':
            buf, i = "", i + 1
            while i < n and text[i] != '"':
                if text[i] == "\\" and i + 1 < n and text[i + 1] in '"\\$`':
                    i += 1
                    buf += "\0" if mark and text[i] in "$`" else ""
                buf += text[i]
                i += 1
            cur = (cur or "") + buf
            i += 1
        elif c == "\\":
            if text[i + 1:i + 2] != "\n":  # a continued line is one line: no word starts there
                cur = (cur or "") + text[i + 1:i + 2]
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
        elif c in ";&|()" or (mark and c == "`"):  # what an unquoted backtick runs is a command of its own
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
    return posixpath.normpath(posixpath.join(base, to)) if isinstance(base, str) and base else None


def _paragraph(text):
    """A message's subject as git gives it (`%s`, and its `[branch sha] subject` line): the first paragraph's lines,
    trailing space dropped, joined by spaces."""
    out = []
    for line in text.split("\n"):
        line = line.rstrip()
        if line:
            out.append(line)
        elif out:
            break
    return " ".join(out) or None


def _first_line(value):
    m = SUBST_HEREDOC.match(value.strip())
    return _paragraph(m.group(3) if m else value)


def _quoted(m):
    """A quoted heredoc message as one single-quoted word: its subject."""
    body = m.group(4)
    if m.group(1):  # <<- drops the body's leading tabs
        body = "\n".join(line.lstrip("\t") for line in body.split("\n"))
    return "'" + (_paragraph(body) or "").replace("'", "'\\''") + "'"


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
    if '"$(cat' in text:
        text = QUOTED_HEREDOC.sub(_quoted, text)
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


def _brackets(calls, brackets, skip, op_sha):
    """The `[branch sha] subject` line each call made, by index, or None. Calls with a subject pair, in order, with the
    unused lines of that subject, only when there are as many of each (cherry-pick, revert and an amend print one too);
    a call without one (`-F file`, `--no-edit`) goes by order, only when there is one line per call. skip: the call
    Claude's gitOperation already answers (op_sha: its line is taken)."""
    op = (op_sha or "").lower()
    used = {j for j, b in enumerate(brackets) if op and (op.startswith(b[1]) or b[1].startswith(op))}
    picks = [None] * len(calls)
    by_subject = {}
    for i, call in enumerate(calls):
        if call.get("s") and i != skip:
            by_subject.setdefault(call["s"], []).append(i)
    for subject, idx in by_subject.items():
        lines = [j for j, b in enumerate(brackets) if j not in used and b[2] == subject]
        if len(lines) == len(idx):
            for i, j in zip(idx, lines):
                picks[i] = j
                used.add(j)
    if len(brackets) == len(calls):
        for i, call in enumerate(calls):
            if not call.get("s") and i != skip and i not in used:
                picks[i] = i
                used.add(i)
    return picks


def read_result(calls, output, err, git_op):
    """Each call with what its result shows: sha, branch, ok (True landed, False didn't, None unknown), err.
    Evidence wins over the error flag. Sources, best first: Claude's gitOperation.commit (the last call's), git's own
    `[branch sha] subject` lines (see _brackets), the one `<sha> <subject>` line (git log --oneline) with the call's
    subject; never after git said there was nothing to commit."""
    text = str(output or "")
    op = git_op if isinstance(git_op, dict) else {}
    op_sha = op.get("sha") if isinstance(op.get("sha"), str) and op.get("sha") else None
    skip = len(calls) - 1 if op_sha else -1
    brackets = BRACKET.findall(text)
    picks = _brackets(calls, brackets, skip, op_sha)
    nothing = bool(NOTHING.search(text))
    oneline = [] if nothing else ONELINE.findall(text)
    changed = bool(CHANGED.search(text))
    out = []
    for i, call in enumerate(calls):
        branch = sha = None
        if i == skip:
            sha, branch = op_sha, op.get("branch")
        elif picks[i] is not None:
            branch, sha, _ = brackets[picks[i]]
        elif call.get("s"):
            hits = {s for s, subj in oneline if subj == call["s"]}  # one commit, however often it's listed
            sha = hits.pop() if len(hits) == 1 else None
        branch = branch if isinstance(branch, str) and branch not in NO_BRANCH else None
        if sha:
            ok = True
        elif nothing:
            ok = False
        elif changed and len(calls) == 1:
            ok = True
        elif err:
            ok = False
        else:
            ok = None
        out.append({**call, "sha": sha, "branch": branch, "ok": ok, "err": err})
    return out


def made(calls):
    """What the session's `git commit` calls left, oldest first: without the failed, the ones its next --amend replaced,
    and --amends of commits that aren't its own."""
    out, last = [], {}
    for c in sorted(calls, key=lambda c: c["t"]):
        if c.get("ok") is False:
            continue
        if c.get("amend"):
            i = last.get(c.get("dir"))
            if i is None:
                continue
            c = {**c, "s": c.get("s") or out[i].get("s"), "t": out[i]["t"]}  # an amend keeps the author time
            out[i] = None
        last[c.get("dir")] = len(out)
        out.append(c)
    return [c for c in out if c]


# What can come before a command: a keyword, `time`, `timeout 120`, `VAR=x`.
LEAD = re.compile(r"(?:if|then|else|elif|while|until|do|!|\{|time|timeout|env|command|exec|\d+[smhd]?|[A-Za-z_]\w*=.*)\Z", re.S)
SHELLS = {"bash", "sh", "zsh"}


def opens_pr(cmd):
    """Whether a shell command runs `gh pr create`: itself, in a `$(…)`, through `bash -c`, or in a script it writes (so
    a line that starts with it in a file written with `cat` counts too). A search or a message that mentions it doesn't."""
    if isinstance(cmd, list):  # Codex's argv: no shell reads its words, but for a script given to one
        return _runs_pr([SUBST.sub("\0\\g<0>", str(w)) for w in cmd], [])
    text = str(cmd or "")
    if not PR_CREATE.search(text.replace("\\\n", " ")):  # skip reading the rest
        return False
    # A quoted heredoc is a message: dropped, since a quote mark in it would end the quoted string early.
    return any(_runs_pr(words, bodies) for words, bodies in _segments(QUOTED_HEREDOC.sub("''", text), mark=True))


def _runs_pr(words, bodies):
    run = words
    while run and LEAD.match(run[0]):
        run = run[1:]
    name = posixpath.basename(run[0]) if run else ""
    if name == "gh" and run[1:3] == ["pr", "create"]:
        return True
    if name in SHELLS and any(SHORT_FLAGS.match(w) and w.endswith("c") and opens_pr(script.replace("\0", "")) for w, script in zip(run[1:], run[2:])):
        return True
    if name in SHELLS | {"cat", "tee"} and any(map(opens_pr, bodies)):  # a script, written or fed to a shell
        return True
    return any(opens_pr(part) for w in words for part in re.split(r"(?<!\0)(?:\$\(|`)", w)[1:])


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
        cwd = cwd if isinstance(cwd, str) else None  # a malformed cwd or workdir is no folder
        calls = commit_calls(cmd, cwd)
        pr = opens_pr(cmd)
        if (calls or pr) and cid not in self.calls:
            calls = [{**c, "dir": c["dir"] or cwd} for c in calls]  # it ran there when the command doesn't say otherwise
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
