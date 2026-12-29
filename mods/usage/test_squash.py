"""Work that reached main as a squash merge (squash.py), judged by outcomes.py on real throwaway repos."""
from __future__ import annotations

import unittest

from test_outcomes import CODE, Work, text  # its Git settings and time zone too
import mainline  # noqa: E402
import squash  # noqa: E402
from unittest import mock

A, B, C = CODE[:4], CODE[4:7], CODE[7:]


class Squashed(Work):
    def branch(self, name, *steps, at="main"):
        """A branch of commits (files, day[, subject]); back on main after. -> their shas"""
        self.git("checkout", "-q", "-b", name, at)
        shas = [self.commit(*step) for step in steps]
        self.git("checkout", "-q", "main")
        return shas

    def squash(self, name, day, subject="The feature (#7)", files=None):
        self.git("merge", "--squash", name)
        return self.commit(files or {}, day, subject)

    def feature(self):  # three commits on one file, a few hours apart
        return self.branch("feat", ({"mine.py": text(*A)}, 0), ({"mine.py": text(*A, *B)}, 0.1), ({"mine.py": text(*A, *B, *C)}, 0.2))

    def calls(self, shas, *days): return [self.call(s, d) for s, d in zip(shas, days or (0, 0.1, 0.2))]

    def test_three_commits_squashed_into_one_are_tested(self):
        shas = self.feature()
        self.squash("feat", 1); self.others(range(2, 9))
        p = self.one(*self.calls(shas))
        self.assertEqual((p["group"], p["lines"], p["kept"], p["n"]), ("alone", 10, 10, 3))

    def test_main_moving_on_meanwhile_or_merged_into_the_branch_changes_nothing(self):
        shas = self.feature()
        self.commit({"elsewhere.py": text("before = the + squash")}, 0.5, "other work")
        self.git("checkout", "-q", "feat"); self.git("merge", "-q", "--no-edit", "main", at=self.at(0.6))
        last = self.commit({"mine.py": text(*CODE, "last = one + more")}, 0.7)
        self.git("checkout", "-q", "main"); self.commit({"elsewhere.py": text("again = before + it")}, 0.8, "more")
        self.squash("feat", 1); self.others(range(2, 9))
        p = self.one(*self.calls([*shas, last], 0, 0.1, 0.2, 0.7))
        self.assertEqual((p["group"], p["lines"], p["n"]), ("alone", 11, 4))

    @staticmethod
    def at(day): return int(1_790_000_000 // 86400 * 86400 + 9 * 3600 + day * 86400)

    def test_the_clock_starts_when_the_squash_lands(self):
        shas = self.feature()
        self.others(range(1, 9)); self.squash("feat", 9); self.others([10, 11])
        p = self.one(*self.calls(shas))
        self.assertEqual((p["group"], p["days"]), ("waiting", 2))

    def test_several_branches_in_one_session_are_matched_one_by_one(self):
        one = self.branch("one", ({"one.py": text(*A)}, 0))
        two = self.branch("two", ({"two.py": text(*B)}, 0.1))
        last = self.branch("three", ({"three.py": text(*C)}, 0.2))  # not merged
        self.squash("one", 1, "One (#1)"); self.squash("two", 1.1, "Two (#2)"); self.others(range(2, 9))
        p = self.one(*self.calls(one + two + last))
        self.assertEqual((p["group"], p["lines"]), ("alone", len(A) + len(B)))

    def test_one_landed_branch_does_not_speak_for_the_rest(self):
        one = self.branch("one", ({"one.py": text(*A)}, 0))
        two, last = self.branch("two", ({"two.py": text(*B)}, 0.1)), self.branch("three", ({"three.py": text(*C)}, 0.2))
        self.squash("three", 1); self.others(range(2, 9))
        self.assertEqual(self.one(*self.calls(one + two + last))["group"], "not_on_main")

    def test_work_that_went_on_after_the_squash_still_finds_it(self):
        shas = self.feature()
        self.squash("feat", 1)
        self.git("checkout", "-q", "feat"); extra = self.commit({"more.py": text("not = merged + yet")}, 0.3); self.git("checkout", "-q", "main")
        self.others(range(2, 9))
        p = self.one(*self.calls([*shas, extra], 0, 0.1, 0.2, 0.3))
        self.assertEqual((p["group"], p["lines"]), ("alone", 10))

    def test_pieces_days_apart_in_one_squash_are_one_piece(self):
        shas = self.branch("feat", ({"mine.py": text(*A)}, 0), ({"mine.py": text(*CODE)}, 5))
        self.squash("feat", 6); self.others(range(7, 14))
        p = self.one(*self.calls(shas, 0, 5))
        self.assertEqual((p["group"], p["lines"], p["n"], p["t"]), ("alone", 10, 2, self.at(5) * 1000))

    def test_a_session_that_squashes_its_own_branch_days_later_counts_once(self):
        shas = self.feature()
        landed = self.squash("feat", 3); self.others(range(4, 11))
        p = self.one(*self.calls(shas), self.call(landed, 3, s="The feature (#7)"))
        self.assertEqual((p["group"], p["lines"], p["n"]), ("alone", 10, 4))

    def test_a_commit_rebased_on_the_branch_is_still_its_own(self):
        first = self.branch("feat", ({"mine.py": text(*A)}, 0))
        self.commit({"elsewhere.py": text("main = moved + on")}, 0.05, "other work")
        self.git("checkout", "-q", "feat"); self.git("rebase", "-q", "main", at=self.at(0.08))
        last = self.commit({"mine.py": text(*CODE)}, 0.1); self.git("checkout", "-q", "main")
        self.squash("feat", 1); self.others(range(2, 9))
        p = self.one(*self.calls([*first, last]))
        self.assertEqual((p["group"], p["lines"], p["n"]), ("alone", 10, 2))

    # ---------- what must not match ----------

    def left_out(self, *sessions):
        self.assertEqual([p["group"] for p in self.judge(*sessions)], ["not_on_main"] * len(sessions))

    def test_a_branch_with_someone_elses_commit_is_left_out(self):
        shas = self.branch("feat", ({"mine.py": text(*A)}, 0), ({"theirs.py": text(*B)}, 0.1, "their fix"), ({"mine.py": text(*CODE)}, 0.2))
        self.squash("feat", 1); self.others(range(2, 9))
        self.left_out(self.session(self.call(shas[0], 0), self.call(shas[2], 0.2)))

    def test_a_commit_someone_else_amended_is_not_its_own(self):
        first = self.branch("feat", ({"mine.py": text(*A)}, 0))
        self.git("checkout", "-q", "feat")
        self.commit({"theirs.py": text(*B)}, 0.05, "work", "--amend")
        last = self.commit({"mine.py": text(*CODE)}, 0.1); self.git("checkout", "-q", "main")
        self.squash("feat", 1); self.others(range(2, 9))
        self.left_out(self.session(*self.calls([*first, last])))

    def test_two_sessions_on_one_branch_are_both_left_out(self):
        shas = self.branch("feat", ({"mine.py": text(*A)}, 0), ({"mine.py": text(*CODE)}, 0.1))
        self.squash("feat", 1); self.others(range(2, 9))
        self.left_out(self.session(self.call(shas[0], 0)), self.session(self.call(shas[1], 0.1), id="b"))

    def test_a_squash_with_anything_more_in_it_is_left_out(self):
        shas = self.feature()
        self.squash("feat", 1, files={"theirs.py": text("added = by + reviewer")}); self.others(range(2, 9))
        self.left_out(self.session(*self.calls(shas)))

    def test_the_same_change_twice_on_main_is_left_out(self):
        shas = self.feature()
        self.squash("feat", 1); self.git("revert", "--no-edit", "HEAD", at=self.at(1.5))
        self.commit({"mine.py": text(*CODE)}, 2, "Again (#9)"); self.others(range(3, 10))
        self.left_out(self.session(*self.calls(shas)))

    def test_a_commit_on_main_that_another_session_made_is_its_own(self):
        shas = self.feature()
        landed = self.squash("feat", 1, "work"); self.others(range(2, 9))
        pieces = self.judge(self.session(*self.calls(shas)), self.session(self.call(landed, 1), id="b"))
        self.assertEqual([p["group"] for p in pieces], ["not_on_main", "alone"])

    def test_two_sessions_with_the_same_change_never_both_have_the_squash(self):
        mine = self.branch("feat", ({"mine.py": text(*CODE)}, 0))
        again = self.branch("again", ({"mine.py": text(*CODE)}, 0.3, "a second try"))
        self.squash("feat", 1); self.others(range(2, 9))
        pieces = self.judge(self.session(self.call(mine[0], 0)), self.session(self.call(again[0], 0.3, s="a second try"), id="b"))
        self.assertEqual([p["group"] for p in pieces], ["alone", "not_on_main"])

    def test_many_commits_off_main_cost_no_more_git_calls(self):
        def calls(n, name):
            shas = self.branch(name, *(({f"{name}.py": text(*CODE[:i + 1])}, i / 100) for i in range(n)))
            real, made = mainline.git, []
            def counted(repo, *args, **kw): made.append(args[0]); return real(repo, *args, **kw)
            with mock.patch.object(mainline, "git", counted):
                self.left_out(self.session(*self.calls(shas, *(i / 100 for i in range(n)))))
            return len(made)
        self.others(range(1, 9))
        self.assertEqual(calls(2, "few"), calls(9, "many"))

    def test_a_branch_with_someone_elses_commit_is_not_looked_at_further(self):
        shas = self.branch("feat", ({"theirs.py": text(*B)}, 0, "their fix"), ({"mine.py": text(*A)}, 0.1), ({"mine.py": text(*CODE)}, 0.3))
        self.others([0.2]); self.git("checkout", "-q", "feat"); self.git("merge", "-q", "--no-edit", "main", at=self.at(0.4))
        tip = self.commit({"mine.py": text(*CODE[:5])}, 0.5); self.git("checkout", "-q", "main"); self.others(range(2, 9))
        with mock.patch.object(mainline, "git", wraps=mainline.git) as git:
            self.left_out(self.session(*(self.call(s, d) for s, d in ((shas[1], 0.1), (shas[2], 0.3), (tip, 0.5)))))
        self.assertNotIn("merge-base", [c.args[1] for c in git.call_args_list])

    def test_the_same_change_made_on_main_before_the_branch_is_not_its_squash(self):
        self.commit({"mine.py": text(*CODE)}, -0.5, "first time"); self.commit({"mine.py": None}, -0.4, "taken out")
        shas = self.feature(); self.others(range(1, 9))
        self.left_out(self.session(*self.calls(shas)))

    def test_a_branch_that_changes_nothing_matches_nothing(self):
        shas = self.branch("feat", ({"mine.py": text(*A)}, 0), ({"mine.py": None}, 0.1))
        self.commit({}, 1, "an empty commit"); self.others(range(2, 9))
        self.left_out(self.session(*self.calls(shas)))

    def test_history_with_no_common_start_is_no_match_and_not_a_failure(self):
        self.git("checkout", "-q", "--orphan", "apart"); sha = self.commit({"mine.py": text(*CODE)}, 0); self.git("checkout", "-q", "main")
        self.others(range(1, 9))
        self.left_out(self.session(self.call(sha, 0)))

    def test_a_commit_already_in_mains_history_is_no_branch(self):
        old = self.commit({"mine.py": text(*CODE)}, 0); self.others([1, 2])
        self.assertEqual(squash.branches(mainline.Main(self.repo, self.at(0.5)), [old], set()), {})

    def test_one_odd_repo_does_not_stop_the_others(self):
        shas = self.feature(); landed = self.commit({"b.py": text(*CODE)}, 1)
        with mock.patch.object(squash, "branches", side_effect=KeyError("odd")):
            pieces = self.judge(self.session(*self.calls(shas)), self.session(self.call(landed, 1), id="b"))
        self.assertEqual([p["group"] for p in pieces], ["pending", "waiting"])

    def test_a_git_that_fails_while_matching_is_never_an_answer(self):
        shas = self.feature(); self.squash("feat", 1); self.others(range(2, 9))
        real = mainline.git
        def broken(repo, *args, **kw):
            if "--boundary" in args: raise mainline.GitFailed("log: timed out")
            return real(repo, *args, **kw)
        with mock.patch.object(mainline, "git", broken):
            self.assertEqual(self.one(*self.calls(shas))["group"], "pending")
        self.assertEqual(self.one(*self.calls(shas))["group"], "alone")


if __name__ == "__main__":
    unittest.main(argv=["test_squash.py", "Squashed", *__import__("sys").argv[1:]])
