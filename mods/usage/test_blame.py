"""Which session made a commit (blame.py), on real throwaway repos: fixed dates, no Git settings of this computer's."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest

for k in [k for k in os.environ if k.startswith("GIT_")]: del os.environ[k]
os.environ.update(GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import blame  # noqa: E402
import scan  # noqa: E402

T0 = 1_790_000_000
START = (T0 - 600) * 1000


class Blame(unittest.TestCase):
    def setUp(self):
        self.app = tempfile.mkdtemp()
        self.repo = self.new_repo()

    def new_repo(self):
        d = os.path.realpath(tempfile.mkdtemp())
        self.git("init", "-q", "-b", "main", repo=d)
        return d

    def git(self, *args, at=T0, repo=None):
        env = {**os.environ, "GIT_AUTHOR_NAME": "a", "GIT_AUTHOR_EMAIL": "a@x", "GIT_COMMITTER_NAME": "a",
               "GIT_COMMITTER_EMAIL": "a@x", "GIT_AUTHOR_DATE": f"{at} +0000", "GIT_COMMITTER_DATE": f"{at} +0000"}
        return subprocess.run(["git", "-C", repo or self.repo, *args], check=True, capture_output=True, text=True, env=env).stdout.strip()

    def commit(self, subject="work", at=T0, repo=None):
        self.git("commit", "-q", "--allow-empty", "-m", subject, at=at, repo=repo)
        return self.git("rev-parse", "HEAD", repo=repo)

    def call(self, sha=None, at=T0, **more):  # one `git commit` as the scan records it
        return {"sha": sha, "s": "work", "t": at * 1000, "dir": self.repo, "ok": True, "amend": False, **more}

    def session(self, *calls, h="claude", id="a", **more):
        return {"h": h, "id": id, "start": START, "req": 5, "tok": 10, "sub": False, "cwd": self.repo, "commitLog": list(calls), **more}

    def ask(self, oid, *sessions, read=T0 + 9999, repo=None, code=0):
        """blame.py's own answer, as the Git panel gets it, from a cache last written at `read`."""
        path = os.path.join(self.app, "data", "usage", "cache.json")
        scan.save_cache(path, {f"/logs/{i}.jsonl": {"st": [1, 1], "r": [s]} for i, s in enumerate(sessions)})
        os.utime(path, (read, read))
        p = subprocess.run([sys.executable, os.path.join(HERE, "blame.py"), "--json", json.dumps({"repo": repo or self.repo, "oid": oid})],
                           capture_output=True, text=True, env={**os.environ, "HERDR_APP_HOME": self.app})
        self.assertEqual(p.returncode, code, p.stderr)
        return None if code else json.loads(p.stdout)

    def test_every_harness_by_the_commit_s_id_whole_or_short(self):
        for h in ("claude", "codex", "pi", "omp", "opencode"):
            for size in (40, 7):
                sha = self.commit("by id")
                self.assertEqual(self.ask(sha, self.session(self.call(sha[:size], s=None), h=h)), {"h": h, "id": "a", "start": START}, (h, size))

    def test_a_rebased_commit_by_its_subject_and_author_time(self):
        old = self.commit()
        self.git("commit", "-q", "--amend", "--allow-empty", "--no-edit", "--date", f"{T0} +0000", at=T0 + 5000)  # a new id, the same author time
        new = self.git("rev-parse", "HEAD")
        self.assertNotEqual(old, new)
        self.assertEqual(self.ask(new, self.session(self.call(old)))["id"], "a")

    def test_a_removed_worktree_counts_and_another_repo_does_not(self):
        sha, other = self.commit(), self.new_repo()
        self.assertEqual(self.ask(sha, self.session(self.call(dir="/gone/worktree")))["id"], "a")
        self.assertEqual(self.ask(sha, self.session(self.call(dir=other))), {})

    def test_a_sub_agent_s_commit_is_its_session_s(self):
        sha = self.commit()
        sub = self.session(self.call(sha), id="a/sub", sub=True, parent="a")
        self.assertEqual(self.ask(sha, self.session(), sub)["id"], "a")

    def test_unknown_is_nobody_s(self):
        sha = self.commit()
        self.assertEqual(self.ask(sha), {})  # a person's
        self.assertEqual(self.ask(sha, self.session(self.call()), self.session(self.call(), id="b")), {})  # either's
        self.assertEqual(self.ask(sha, self.session(self.call(ok=False))), {})
        self.assertEqual(self.ask(sha, self.session(self.call(at=T0 - 5000))), {})

    def test_a_subject_used_again_is_not_the_first_commit_s_session(self):
        first, again = self.commit(), self.commit(at=T0 + 300)
        self.assertEqual(self.ask(again, self.session(self.call(first))), {})  # the session's own is still there, made at another time

    def test_who_amended_a_commit_has_it_by_its_new_id(self):
        first = self.commit()
        self.git("commit", "-q", "--amend", "--allow-empty", "--no-edit", at=T0 + 500)
        new = self.git("rev-parse", "HEAD")
        amend = self.session(self.call(new, at=T0 + 500, s=None, amend=True), id="b", start=START + 1000)
        self.assertEqual(self.ask(new, amend)["id"], "b")  # a person's commit, amended
        self.assertEqual(self.ask(new, self.session(self.call(first)), amend)["id"], "b")  # another session's

    def test_a_malformed_id_hides_no_other_session(self):
        sha = self.commit()
        self.assertEqual(self.ask(sha, self.session(self.call(123, s="x"), id="z"), self.session(self.call(sha)))["id"], "a")

    def test_a_copied_session_s_commit_is_the_first_session_s(self):
        sha = self.commit()
        copy = self.session(self.call(sha), id="b", start=START + 1000)
        self.assertEqual(self.ask(sha, copy, self.session(self.call(sha)))["id"], "a")

    def test_a_commit_newer_than_the_last_read_may_be_a_session_s_yet(self):
        sha = self.commit()
        self.assertEqual(self.ask(sha, self.session(), read=T0 + 30), {"unread": True})  # a scan takes a while: it may have passed that log
        self.assertEqual(self.ask(sha, self.session(self.call(sha)), read=T0 - 60)["id"], "a")

    def test_no_cache_no_repo_or_no_commit_is_no_answer(self):
        sha = self.commit()
        with tempfile.TemporaryDirectory() as empty:
            self.assertEqual(blame.answer({"repo": self.repo, "oid": sha}, empty), {})
        self.ask("f" * 40, self.session(), code=1)  # Git failed: no answer, so it's asked again
        self.ask(sha, self.session(), repo="/gone", code=1)
        self.assertEqual(self.ask("--output=x", self.session()), {})


if __name__ == "__main__":
    unittest.main()
