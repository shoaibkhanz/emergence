"""Has an agent read a change, and leaves what it found for Emergence (worker.js) to take.

run_review.py <data folder> <name> <{"ticket", "n", "on", "repo", "ranges", "ask", "argv", "limit"}>

The agent starts in a new folder with review.md (what to do), change.diff (what changed, of each [from, to] in ranges) and
code/, the repository's files at that commit. It's a copy, so nothing it does reaches the work, and nothing of the
repository's own (settings, hooks) is where an agent looks for them. It ends with one JSON object with "problems"."""
import json
import os
import subprocess
import sys
import tempfile

import job

KEEP = 60_000  # characters of what it printed: the end, with its answer
EMPTY = "--attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904"  # Git's empty tree: .gitattributes in the change can't call a file binary to hide it
WORDS = 300  # characters of an agent's words when it gave no answer


def answer(printed):
    """The last JSON object in there with a list of problems, or None."""
    read, at = json.JSONDecoder(), len(printed)
    while (at := printed.rfind("{", 0, at)) >= 0:
        try:
            found = read.raw_decode(printed, at)[0]
        except ValueError:
            continue
        if isinstance(found.get("problems"), list):
            return found
    return None


def words(x):
    return x.strip() if isinstance(x, str) and x.strip() else None


def tidy(found):
    """Only what the ticket keeps of an answer, in its shape: an agent wrote it."""
    problems = [{"what": words(p.get("what")), "at": words(p.get("at"))} for p in found["problems"] if isinstance(p, dict) and words(p.get("what"))]
    notes = [words(n if isinstance(n, str) else n.get("what") if isinstance(n, dict) else None) for n in found.get("notes") or []] if isinstance(found.get("notes"), list) else []
    return {"problems": problems, "notes": [n for n in notes if n], "read": words(found.get("read"))}


def diff(repo, env, start, stop, out):
    words, at = ("diff", "--no-ext-diff", "--no-textconv", start, stop), out.tell()
    try:
        job.git(repo, env, EMPTY, *words, out=out)
    except subprocess.CalledProcessError:  # a Git older than 2.41
        out.truncate(at)
        job.git(repo, env, *words, out=out)
    out.seek(0, os.SEEK_END)


def unread(why):
    return {"why": why}


def run(review, ticket, note):
    env = job.clean_env()
    with tempfile.TemporaryDirectory(prefix="review-") as desk:
        code, index = os.path.join(desk, "code"), {**env, "GIT_INDEX_FILE": os.path.join(desk, "index")}
        os.mkdir(code)
        try:
            job.git(review["repo"], index, "read-tree", review["on"])
            job.git(review["repo"], index, "checkout-index", "--all", f"--prefix={code}/", limit=600)
            os.remove(index["GIT_INDEX_FILE"])
            with open(os.path.join(desk, "change.diff"), "w") as out:
                for start, stop in review["ranges"]:
                    diff(review["repo"], env, start, stop, out)
        except (OSError, subprocess.SubprocessError):
            return unread("Git couldn't give it a copy of the commit.")
        with open(os.path.join(desk, "review.md"), "w") as file:
            file.write(review["ask"])
        exit_code, printed = job.run(review["argv"], desk, env, review["limit"], ticket, note, KEEP)
    found = answer(printed)
    if found:
        return tidy(found)
    last = (printed.strip().splitlines() or ["It said nothing."])[-1][:WORDS]
    return unread(f"It ended with no answer: {last}" if exit_code == 0 else f"It couldn't finish: {last}")


if __name__ == "__main__":
    folder, name, review = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    ticket = os.path.join(folder, f"{review['ticket']}.json")
    sys.exit(job.once(folder, name, {k: review[k] for k in ("n", "on")}, lambda note: run(review, ticket, note), unread))
