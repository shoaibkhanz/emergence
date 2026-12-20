"""Whether an agent's work lasted (outcomes.py), on real throwaway repos: fixed dates, one time zone, no Git settings of
this computer's."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

for k in [k for k in os.environ if k.startswith("GIT_")]: del os.environ[k]
os.environ.update(GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1", TZ="UTC")
time.tzset()
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "..", "shared")]
import mainline  # noqa: E402
import outcomes  # noqa: E402
from hostile_repo import ABSENT, programs_run  # noqa: E402

DAY = 86400
T0 = 1_790_000_000 // DAY * DAY + 9 * 3600  # 09:00 on day 0
CODE = [f"value_{i} = compute({i})" for i in range(10)]


def text(*lines): return "\n".join(lines) + "\n"


class Work(unittest.TestCase):
    def setUp(self):
        self.repo = os.path.realpath(tempfile.mkdtemp())
        self.git("init", "-q", "-b", "main")
        self.commit({"old.py": text("first = 1 + 1")}, -1, "start")

    def git(self, *args, at=T0):
        env = {**os.environ, "GIT_AUTHOR_NAME": "a", "GIT_AUTHOR_EMAIL": "a@x", "GIT_COMMITTER_NAME": "a",
               "GIT_COMMITTER_EMAIL": "a@x", "GIT_AUTHOR_DATE": f"{at} +0000", "GIT_COMMITTER_DATE": f"{at} +0000"}
        return subprocess.run(["git", "-C", self.repo, *args], check=True, capture_output=True, text=True, env=env).stdout.strip()

    def commit(self, files, day, subject="work", *flags):
        for path, body in files.items():
            full = os.path.join(self.repo, path)
            if body is None: os.remove(full); continue
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "w") as f: f.write(body)
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", subject, *flags, at=int(T0 + day * DAY))
        return self.git("rev-parse", "HEAD")

    def call(self, sha, day, **more):  # one `git commit` as the scan records it
        return {"sha": sha, "s": "work", "t": int(T0 + day * DAY) * 1000, "dir": self.repo, "ok": True, "amend": False, **more}

    def session(self, *calls, id="a", **more):
        return {"h": "claude", "id": id, "start": int(T0 * 1000), "req": 5, "tok": 10, "sub": False, "cwd": self.repo,
                "commitLog": list(calls), **more}

    def others(self, days, files=None):  # the project goes on: a commit a day
        for d in days: self.commit(files(d) if files else {"elsewhere.py": text(f"day_{d} = {d} + {d}")}, d, f"day {d}")

    def judge(self, *sessions, known=None, day=200, repos=None, deadline=float("inf")):
        cache = {f"/logs/{i}.jsonl": {"r": [s]} for i, s in enumerate(sessions)}
        pieces, self.known = outcomes.judge(cache, {self.repo: self.repo} if repos is None else repos, known or {},
                                            now=T0 + day * DAY, deadline=deadline)
        return pieces

    def one(self, *calls, **kw):
        pieces = self.judge(self.session(*calls), **kw)
        self.assertEqual(len(pieces), 1, pieces)
        return pieces[0]


class TheClock(Work):
    def setUp(self):
        super().setUp()
        self.sha = self.commit({"mine.py": text(*CODE)}, 0)

    def test_an_idle_project_proves_nothing_however_long(self):
        p = self.one(self.call(self.sha, 0), day=400)
        self.assertEqual((p["group"], p["days"]), ("waiting", 0))

    def test_it_waits_for_seven_days_on_which_the_project_changed(self):
        self.others([1, 2, 30, 31, 32, 90])
        self.assertEqual([self.one(self.call(self.sha, 0))[k] for k in ("group", "days")], ["waiting", 6])
        self.others([91])
        self.assertEqual([self.one(self.call(self.sha, 0))[k] for k in ("group", "lines", "kept")], ["alone", 10, 10])

    def test_many_commits_in_one_day_are_one_day(self):
        self.others([1 + i / 100 for i in range(9)])
        self.assertEqual(self.one(self.call(self.sha, 0))["days"], 1)

    def test_the_day_it_landed_does_not_count(self):
        self.others([0.2, 1])
        self.assertEqual(self.one(self.call(self.sha, 0))["days"], 1)

    def test_a_day_with_only_data_or_images_changed_does_not_count(self):
        self.others([1, 2], lambda d: {"data.json": f"[{d}]\n", "logo.png": f"{d}\n"})
        self.assertEqual(self.one(self.call(self.sha, 0))["days"], 0)

    def test_what_happens_after_the_seventh_day_changes_nothing(self):
        self.others(range(1, 8)); self.commit({"mine.py": None}, 8)
        self.assertEqual(self.one(self.call(self.sha, 0))["group"], "alone")


class WhatBecameOfIt(Work):
    def setUp(self):
        super().setUp()
        self.sha = self.commit({"mine.py": text(*CODE)}, 0)

    def test_its_files_changed_and_it_stayed(self):
        self.others(range(1, 8), lambda d: {"mine.py": text(*CODE, *(f"added_{i} = {i} * 2" for i in range(d)))})
        p = self.one(self.call(self.sha, 0))
        self.assertEqual((p["group"], p["lines"], p["kept"], p["again"]), ("stayed", 10, 10, [10, 10]))

    def test_mostly_replaced(self):
        self.commit({"mine.py": text(*CODE[:4], *(f"other_{i} = rewritten({i})" for i in range(6)))}, 1)
        self.others(range(2, 8))
        p = self.one(self.call(self.sha, 0))
        self.assertEqual((p["group"], p["lines"], p["kept"]), ("replaced", 10, 4))

    def test_half_of_its_lines_is_enough_and_indenting_them_changes_nothing(self):
        self.commit({"mine.py": text("if ready(now):", *(f"    {c}" for c in CODE[:5]))}, 1); self.others(range(2, 8))
        p = self.one(self.call(self.sha, 0))
        self.assertEqual((p["group"], p["lines"], p["kept"]), ("stayed", 10, 5))

    def test_a_deleted_file_is_replaced_and_a_renamed_one_is_not(self):
        self.commit({"mine.py": None, "moved.py": text(*CODE)}, 1); self.others(range(2, 8))
        self.assertEqual(self.one(self.call(self.sha, 0))["group"], "stayed")
        self.commit({"moved.py": text(*CODE)}, 20); gone = self.commit({"b.py": text(*CODE[::-1])}, 21)
        self.commit({"b.py": None}, 23); self.others(range(24, 30))
        self.assertEqual(self.one(self.call(gone, 21))["group"], "replaced")

    def test_one_line_in_a_busy_file_is_not_its_files_changed(self):
        self.commit({"routes.py": text("one = 1 + 1")}, 10)
        sha = self.commit({"big.py": text(*CODE[::-1]), "routes.py": text("one = 1 + 1", "mine = route(big)")}, 11)
        self.others(range(13, 20), lambda d: {"routes.py": text("one = 1 + 1", "mine = route(big)", f"day = {d} + 1")})
        p = self.one(self.call(sha, 11))
        self.assertEqual((p["group"], p["lines"], p["again"]), ("alone", 11, [1, 1]))

    def test_the_older_lines_of_the_same_file_are_compared(self):
        old = [f"before_{i} = older({i})" for i in range(10)]
        self.commit({"both.py": text(*old)}, 10)
        sha = self.commit({"both.py": text(*old, *CODE)}, 12)
        self.others(range(14, 21), lambda d: {"both.py": text(*old[:5], *CODE[:8], f"day = {d} + 1")})
        self.assertEqual(self.one(self.call(sha, 12))["near"], [0.8, 0.5])

    def test_blank_lines_brackets_and_comments_are_not_lines(self):
        sha = self.commit({"x.js": text("", "}", "// a note about it", "  * more of it", "call(one, two);", "#include <a.h>")}, 2)
        self.others(range(3, 10))
        self.assertEqual(self.one(self.call(sha, 2))["lines"], 2)

    def test_only_data_or_comments_is_no_lines_to_count(self):
        sha = self.commit({"a.json": "[1, 2, 3]\n", "b.py": text("# just a note")}, 2)
        self.assertEqual(self.one(self.call(sha, 2))["group"], "no_lines")

    def test_a_reformat_the_repo_ignores_neither_counts_nor_replaces(self):
        fmt = self.commit({"mine.py": text(*(f"{c}  # noqa" for c in CODE))}, 1)
        self.commit({".git-blame-ignore-revs": text("# formatter", fmt, "f" * 40)}, 2)
        self.others(range(3, 8))
        self.assertEqual(self.one(self.call(self.sha, 0))["days"], 6)
        self.others([8])
        p = self.one(self.call(self.sha, 0))
        self.assertEqual((p["group"], p["kept"], p["again"]), ("alone", 10, [0, 0]))

    def test_lines_the_ignored_reformat_rewrote_are_still_its_own(self):
        lines = [f"{c}  # noqa" for c in CODE]
        fmt = self.commit({"mine.py": text(*lines)}, 1)
        self.commit({".git-blame-ignore-revs": text(fmt)}, 2)
        self.others(range(3, 10), lambda d: {"mine.py": text(*lines, f"day = {d} + 1")})
        p = self.one(self.call(self.sha, 0))
        self.assertEqual((p["group"], p["kept"], p["again"]), ("stayed", 10, [10, 10]))


class ItsCommits(Work):
    def test_a_follow_up_the_same_day_is_the_same_piece_and_one_days_later_is_another(self):
        a = self.commit({"m.py": text(*CODE)}, 0)
        b = self.commit({"m.py": text(*CODE[:2], "redone = better(1)")}, .5)
        c = self.commit({"m.py": text("all = thrown(away)")}, 3)
        self.others(range(4, 12))
        got = self.judge(self.session(self.call(a, 0), self.call(b, .5), self.call(c, 3)))
        self.assertEqual([(p["n"], p["lines"], p["kept"], p["group"]) for p in got], [(2, 3, 0, "replaced"), (1, 1, 1, "alone")])

    def test_a_branch_lands_when_it_is_merged(self):
        self.git("checkout", "-qb", "topic"); sha = self.commit({"m.py": text(*CODE)}, 0); self.git("checkout", "-q", "main")
        self.others(range(1, 9))
        self.assertEqual(self.one(self.call(sha, 0), day=10)["group"], "recent")
        self.assertEqual(self.one(self.call(sha, 0), day=15)["group"], "not_on_main")
        self.git("merge", "-q", "--no-ff", "-m", "merge", "topic", at=T0 + 9 * DAY)
        self.others([10])
        self.assertEqual([self.one(self.call(sha, 0))[k] for k in ("group", "days")], ["waiting", 1])

    def test_a_file_renamed_on_the_branch_before_it_landed_keeps_its_lines(self):
        self.git("checkout", "-qb", "topic"); sha = self.commit({"src/m.py": text(*CODE)}, 0)
        self.commit({"src/m.py": None, "lib/n.py": text(*CODE)}, 2, "move"); self.git("checkout", "-q", "main")
        self.others([1]); self.git("merge", "-q", "--no-ff", "-m", "merge", "topic", at=T0 + 3 * DAY)
        self.assertEqual([self.one(self.call(sha, 0))[k] for k in ("group", "lines")], ["waiting", 10])
        self.commit({"lib/n.py": None}, 4); self.others(range(5, 11))
        self.assertEqual(self.one(self.call(sha, 0))["group"], "replaced")

    def test_a_shallow_clones_oldest_commit_cannot_be_told(self):
        sha = self.commit({"m.py": text(*CODE)}, 0)
        far, self.repo = self.repo, os.path.realpath(tempfile.mkdtemp())
        subprocess.run(["git", "clone", "-q", "--depth", "1", f"file://{far}", self.repo], check=True, capture_output=True)
        self.assertEqual(self.one(self.call(sha, 0))["group"], "unknown")

    def test_a_rebased_copy_counts_only_with_the_same_change(self):
        self.git("checkout", "-qb", "topic"); sha = self.commit({"m.py": text(*CODE)}, 0); self.git("checkout", "-q", "main")
        self.others([1]); self.git("cherry-pick", sha, at=T0 + 2 * DAY)
        self.assertEqual(self.one(self.call(sha, 0))["group"], "waiting")
        self.git("checkout", "-q", "topic"); other = self.commit({"n.py": text(*CODE)}, 3, "more"); self.git("checkout", "-q", "main")
        self.commit({"n.py": text("not = the(same)")}, 3, "more")
        self.assertEqual(self.one(self.call(other, 3, s="more"))["group"], "not_on_main")

    def test_without_a_sha_only_one_commit_with_the_subject_and_time_will_do(self):
        self.commit({"m.py": text(*CODE)}, 0)
        self.assertEqual(self.one(self.call(None, 0))["group"], "waiting")
        self.assertEqual(self.one(self.call(None, 0, s="something else"))["group"], "unknown")
        self.assertEqual(self.one(self.call(None, 1))["group"], "unknown")
        self.commit({"n.py": text(*CODE)}, 0.001)
        self.assertEqual(self.one(self.call(None, 0))["group"], "unknown")

    def test_a_repo_that_is_gone_is_unknown(self):
        self.assertEqual(self.one(self.call(None, 0), repos={})["group"], "unknown")
        self.assertEqual(self.one(self.call(ABSENT, 0), repos={self.repo: "/gone/repo"})["group"], "unknown")

    def test_a_removed_folder_is_placed_by_a_commit_whose_short_sha_subject_and_time_all_agree(self):
        a = self.commit({"m.py": text(*CODE)}, 0, "first"); self.commit({"n.py": text(*CODE)}, .1, "second")
        repos = {"/gone/tree": None, self.repo: self.repo}
        calls = [self.call(a[:7], 0, s="first", dir="/gone/tree"), self.call(None, .1, s="second", dir="/gone/tree")]
        p = self.one(*calls, repos=repos)  # the second is found by subject and time, now its repo is known
        self.assertEqual((p["group"], p["repo"], p["n"], p["lines"]), ("waiting", self.repo, 2, 20))
        for wrong in ({"sha": "abcdef0"}, {"s": "other"}, {"t": int(T0 + DAY) * 1000}, {"sha": None}, {"sha": a[:4]}):
            with self.subTest(wrong): self.assertEqual(self.one({**calls[0], **wrong}, repos=repos)["group"], "unknown")

    def test_a_removed_folder_that_fits_two_repos_is_not_placed(self):
        a = self.commit({"m.py": text(*CODE)}, 0)
        copy = os.path.realpath(tempfile.mkdtemp()); subprocess.run(["git", "clone", "-q", self.repo, copy], check=True, capture_output=True)
        p = self.one(self.call(a[:7], 0, dir="/gone/tree"), repos={"/gone/tree": None, self.repo: self.repo, copy: copy})
        self.assertEqual(p["group"], "unknown")

    def test_commits_with_no_folder_are_not_taken_for_one_folders(self):
        a = self.commit({"m.py": text(*CODE)}, 0, "first")
        calls = [self.call(a[:7], 0, s="first", dir=None), self.call("abcdef0", .1, s="elsewhere", dir=None)]
        self.assertEqual([(p["group"], p["repo"]) for p in self.judge(self.session(*calls))], [("unknown", None)])

    def test_half_of_the_recorded_commits_must_be_found(self):
        sha = self.commit({"m.py": text(*CODE)}, 0)
        lost = [self.call(None, 0.1, s=f"lost {i}") for i in range(2)]
        self.assertEqual(self.one(self.call(sha, 0), lost[0])["group"], "waiting")
        self.assertEqual(self.one(self.call(sha, 0), *lost)["group"], "unknown")

    def test_an_amend_replaces_its_own_commit_and_someone_elses_is_left_out(self):
        first = self.commit({"m.py": text(*CODE)}, 0)
        last = self.commit({"m.py": text(*CODE[:5])}, 0.01, "work", "--amend")
        p = self.one(self.call(first, 0), self.call(last, 0.01, amend=True))
        self.assertEqual((p["n"], p["group"]), (1, "waiting"))
        self.assertEqual(self.judge(self.session(self.call(last, 0.01, amend=True))), [])
        self.assertEqual(self.judge(self.session(self.call(first, 0, ok=False))), [])

    def test_a_sub_agents_commit_is_its_sessions_and_a_copied_session_counts_once(self):
        a, b = self.commit({"m.py": text(*CODE)}, 0), self.commit({"n.py": text(*CODE)}, 0.1)
        own = self.session(self.call(a, 0)); sub = self.session(self.call(b, .1), id="s", sub=True, parent="a")
        copy = self.session(self.call(a, 0), id="copy", start=int(T0 * 1000) + 1)
        self.assertEqual([(p["h"], p["id"], p["n"]) for p in self.judge(own, sub, copy)], [("claude", "a", 2)])


class WhichMain(Work):
    def test_the_local_branch_or_the_remotes_whichever_is_ahead(self):
        far = os.path.realpath(tempfile.mkdtemp()); self.git("init", "-q", "--bare", "-b", "main", far)
        self.git("remote", "add", "origin", far); self.git("push", "-q", "origin", "main"); self.git("remote", "set-head", "origin", "main")
        sha = self.commit({"m.py": text(*CODE)}, 0)
        self.assertEqual(self.one(self.call(sha, 0))["group"], "waiting")  # only on the local one
        self.git("push", "-q", "origin", "main"); self.git("checkout", "-qb", "x"); self.git("branch", "-f", "main", "HEAD~1")
        self.assertEqual(self.one(self.call(sha, 0))["group"], "waiting")  # only on the remote's


    def test_without_a_main_branch_it_cannot_be_told(self):
        sha = self.commit({"m.py": text(*CODE)}, 0); self.git("branch", "-m", "main", "trunk")
        self.assertEqual(self.one(self.call(sha, 0))["group"], "unknown")

    def test_threads_reading_one_repos_changes_never_lose_any(self):
        for d in range(9): self.commit({f"f{d}.py": text(f"v = {d} + {d}")}, d)
        main, real, started, go = mainline.Main(self.repo, T0 - 9 * DAY), mainline.git, threading.Event(), threading.Event()

        def git(repo, *args, **kw):  # the narrow read is slow: the wide one comes while it runs
            out = real(repo, *args, **kw)
            if threading.current_thread().name == "narrow": started.set(); go.wait(1)
            return out
        with mock.patch.object(mainline, "git", git):
            narrow = threading.Thread(target=main.read_changes, args=(6,), name="narrow"); narrow.start(); started.wait()
            wide = threading.Thread(target=main.read_changes, args=(0,)); wide.start(); wide.join(.5); go.set(); narrow.join(); wide.join()
        self.assertEqual([main.changes(i) for i in range(1, 10)], [{f"f{d}.py"} for d in range(9)])


class Keeping(Work):
    def setUp(self):
        super().setUp()
        self.sha = self.commit({"mine.py": text(*CODE)}, 0)
        self.others(range(1, 8), lambda d: {"mine.py": text(*CODE, f"day = {d} + 1")})

    def failing(self, word, real=mainline.git):
        def git(repo, *args, **kw):
            if word in args: raise mainline.GitFailed(word)
            return real(repo, *args, **kw)
        return mock.patch.object(mainline, "git", git)

    def test_a_git_that_fails_is_never_an_answer(self):
        for word in ("blame", "ls-tree", "log", "diff-tree", "cat-file"):
            with self.subTest(word), self.failing(word):
                self.assertEqual(self.one(self.call(self.sha, 0))["group"], "pending")
                self.assertEqual(self.known, {})
        self.assertEqual(self.one(self.call(self.sha, 0))["group"], "stayed")

    def test_a_file_git_has_lost_is_not_a_replaced_one(self):
        for rev in ("HEAD~3", "HEAD"):  # on the way there (only blame needs it), then at the end
            blob = self.git("rev-parse", f"{rev}:mine.py"); os.remove(os.path.join(self.repo, ".git", "objects", blob[:2], blob[2:]))
            with self.subTest(rev): self.assertEqual((self.one(self.call(self.sha, 0))["group"], self.known), ("pending", {}))

    def test_one_odd_piece_does_not_stop_the_others(self):
        other = self.commit({"n.py": text(*CODE)}, 20, "more"); real = outcomes.measure
        with mock.patch.object(outcomes, "measure", lambda m, mine, old: 1 / 0 if other in mine else real(m, mine, old)):
            got = self.judge(self.session(self.call(self.sha, 0), self.call(other, 20, s="more")))
        self.assertEqual([p["group"] for p in got], ["stayed", "pending"])

    def test_an_answer_is_worked_out_once(self):
        first = self.one(self.call(self.sha, 0))
        with self.failing("blame"):
            self.assertEqual(self.one(self.call(self.sha, 0), known=self.known), first)

    def test_an_answer_goes_when_main_no_longer_holds_its_checkpoint(self):
        self.one(self.call(self.sha, 0)); known = self.known
        self.git("reset", "-q", "--hard", "HEAD~1")
        self.assertEqual(self.one(self.call(self.sha, 0), known=known)["group"], "waiting")

    def test_out_of_time_is_not_an_answer_and_kept_ones_still_show(self):
        self.assertEqual(self.one(self.call(self.sha, 0), deadline=0)["group"], "pending")
        self.one(self.call(self.sha, 0))
        self.assertEqual(self.one(self.call(self.sha, 0), known=self.known, deadline=0)["group"], "stayed")

    def test_no_program_of_a_repos_author_runs(self):
        self.commit({".gitattributes": "*.py diff=x\n"}, 8)  # first: committing runs fsmonitor itself
        for name, value in (("diff.external", "touch ran; true"), ("diff.x.textconv", "touch ran; cat"), ("core.fsmonitor", "touch ran; false"),
                            ("gpg.program", "touch ran; false"), ("log.showSignature", "true")):
            self.git("config", name, value.replace("ran", os.path.join(self.repo, "ran")))
        self.assertEqual(self.one(self.call(self.sha, 0))["group"], "stayed")
        self.assertFalse(os.path.exists(os.path.join(self.repo, "ran")))

        def read(kit):
            call = {**self.call(ABSENT, 0), "dir": kit}
            outcomes.judge({"/l": {"r": [self.session(call)]}}, {kit: kit}, {}, now=T0 + DAY, deadline=float("inf"))
        self.assertEqual(programs_run(read)["ran"], [])


if __name__ == "__main__":
    unittest.main()
