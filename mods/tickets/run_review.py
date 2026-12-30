"""Has an agent read a change, and leaves what it found for Emergence (worker.js) to take.

run_review.py <data folder> <name> <{"ticket", "n", "on", "as", "repo", "ranges", "ask", "argv", "limit"}>

The agent starts in a new folder with review.md (what to do), change.diff (what changed, of each [from, to] in ranges) and
code/, the repository's files at that commit. It's a copy, so nothing it does reaches the work, and nothing of the
repository's own (settings, hooks) is where an agent looks for them. It ends with one JSON object: as "read", with the
"problems" it found; as "doubt", with "answers" about what another agent found. change.diff ends with a code it has to give back: without
that, "nothing to fix" could mean it never read it."""
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile

import job

CODEX_OFF = ("plugins", "apps", "browser_use", "computer_use")
KEEP = 60_000  # characters of what it printed: the end, with its answer
EMPTY = "--attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904"  # Git's empty tree: .gitattributes in the change can't call a file binary to hide it
WORDS = 300  # characters of an agent's words when it gave no answer
KEY = {"read": "problems", "doubt": "answers"}
TAGS = ("Major", "Minor", "Nit")


def answer(printed, key):
    """The last JSON object in there with a list called that, or None."""
    read, at = json.JSONDecoder(), len(printed)
    while (at := printed.rfind("{", 0, at)) >= 0:
        try:
            found = read.raw_decode(printed, at)[0]
        except ValueError:
            continue
        if isinstance(found.get(key), list):
            return found
    return None


def words(x):
    return job.HIDDEN.sub("", x).strip() or None if isinstance(x, str) else None


def told(xs, key):
    return [x for x in xs if isinstance(x, dict) and words(x.get(key))] if isinstance(xs, list) else []


def judged(found):
    return [{"n": a["n"], "agree": a["agree"], "why": words(a.get("why"))} for a in found["answers"] if isinstance(a, dict) and isinstance(a.get("agree"), bool) and type(a.get("n")) is int]


def tidy(found):
    """Only what the ticket keeps of an answer, in its shape: an agent wrote it."""
    problems = [{"what": words(p["what"]), "at": words(p.get("at")), **({"tag": p["tag"]} if p.get("tag") in TAGS else {})} for p in told(found["problems"], "what")]
    says = [{"what": words(s["what"]), "ok": s.get("ok") if isinstance(s.get("ok"), bool) else None, "how": words(s.get("how"))} for s in told(found.get("says"), "what")]
    notes = [words(n if isinstance(n, str) else n.get("what") if isinstance(n, dict) else None) for n in found.get("notes") or []] if isinstance(found.get("notes"), list) else []
    return {"problems": problems, "notes": [n for n in notes if n], "read": words(found.get("read")), **({"about": words(found["about"])} if words(found.get("about")) else {}), **({"says": says} if says else {})}


def diff(repo, env, start, stop, out):
    words, at = ("diff", "--no-ext-diff", "--no-textconv", start, stop), out.tell()
    try:
        job.git(repo, env, EMPTY, *words, out=out)
    except subprocess.CalledProcessError:  # a Git older than 2.41
        out.truncate(at)
        job.git(repo, env, *words, out=out)
    out.seek(0, os.SEEK_END)


def alone(argv, env, desk):
    """Its command with none of the person's connected tools, which could send what it reads elsewhere. The others have a flag
    for that (programs.js); Codex has to be told each one's name, and none of its settings may change what it runs on."""
    if argv[0] != "codex":
        return argv
    off = [x for feature in CODEX_OFF for x in ("--disable", feature)]
    listed = subprocess.run(["codex", *off, "mcp", "list", "--json"], cwd=desk, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
    names = [server["name"] for server in json.loads(listed.stdout)]
    if not all(re.fullmatch(r"[\w-]+", name) for name in names):
        raise ValueError("a name that can't be written there")
    return [*argv[:2], *off, "-c", 'web_search="disabled"', *(x for name in names for x in ("-c", f"mcp_servers.{name}.enabled=false")), *argv[2:]]


def unread(why):
    return {"why": why}


def run(review, ticket, note):
    env, seen = job.clean_env(), secrets.token_hex(4)
    with tempfile.TemporaryDirectory(prefix="review-") as desk:
        code, index = os.path.join(desk, "code"), {**env, "GIT_INDEX_FILE": os.path.join(desk, "index")}
        os.mkdir(code)
        try:
            job.git(review["repo"], index, "read-tree", review["on"])
            # A link in it could lead out of the copy: it's left as the text it is.
            job.git(review["repo"], index, "-c", "core.symlinks=false", "checkout-index", "--all", f"--prefix={code}/", limit=600)
            os.remove(index["GIT_INDEX_FILE"])
            with open(os.path.join(desk, "change.diff"), "w") as out:
                for start, stop in review["ranges"]:
                    diff(review["repo"], env, start, stop, out)
                out.write(f"\nThis is the end of change.diff. Its code is {seen}.\n")
        except (OSError, subprocess.SubprocessError):
            return unread("Git couldn't give it a copy of the commit.")
        with open(os.path.join(desk, "review.md"), "w") as file:
            file.write(f'{review["ask"]}\n\nRead change.diff to its very end: its last line has a code. Put that in your JSON as "seen", or your answer isn\'t used.\n')
        try:
            argv = alone(review["argv"], env, desk)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError):
            return unread("Codex's connected tools couldn't be turned off, so it wasn't asked.")
        exit_code, (printed, aside) = job.run(argv, desk, env, review["limit"], ticket, note, KEEP, apart=True)
    # Only what it answered, and only when it finished: on the way it prints what it reads, and that could look like an answer.
    found = answer(printed, KEY[review["as"]]) if exit_code == 0 else None
    if found and found.get("seen") != seen:
        return unread("It answered without reading the change to its end.")
    if found:
        return tidy(found) if review["as"] == "read" else {"answers": judged(found)}
    last = ((aside if exit_code != 0 and aside else printed).strip().splitlines() or ["It said nothing."])[-1][:WORDS]
    return unread(f"It ended with no answer: {last}" if exit_code == 0 else f"It couldn't finish: {last}")


if __name__ == "__main__":
    folder, name, review = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    ticket = os.path.join(folder, f"{review['ticket']}.json")
    sys.exit(job.once(folder, name, {k: review[k] for k in ("n", "on", "as")}, lambda note: run(review, ticket, note), unread))
