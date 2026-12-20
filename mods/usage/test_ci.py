#!/usr/bin/env python3
"""ci.py: did the pull requests agents opened pass their checks the first time CI answered? GitHub's answers are made up
here; the rules are what's tested."""
from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import ci  # noqa: E402

DAY = 86400
T0 = 1_780_000_000  # the session's start (seconds)


def iso(sec):
    return ci.time.strftime("%Y-%m-%dT%H:%M:%SZ", ci.time.gmtime(sec))


def run(name, conclusion, at, event="pull_request", required=False, status="COMPLETED", took=60, workflow="CI"):
    return {"__typename": "CheckRun", "name": name, "conclusion": conclusion, "status": status, "startedAt": iso(at),
            "completedAt": iso(at + took) if status == "COMPLETED" else None, "isRequired": required,
            "checkSuite": {"app": {"slug": "github-actions"}, "workflowRun": {"event": event, "workflow": {"name": workflow}}}}


def status(context, state, at, required=False):
    return {"__typename": "StatusContext", "context": context, "state": state, "createdAt": iso(at), "isRequired": required}


def commit(oid, *checks):
    return {"oid": oid, "statusCheckRollup": {"contexts": {"totalCount": len(checks), "pageInfo": {"hasNextPage": False},
                                                           "nodes": list(checks)}} if checks else None}


def pull(heads, replaced=(), created=T0 + 60, state="OPEN", closed=None):
    return {"createdAt": iso(created), "state": state, "closedAt": closed and iso(closed),
            "timelineItems": {"filteredCount": len(replaced), "pageInfo": {"hasNextPage": False},
                              "nodes": [{"beforeCommit": c} for c in replaced]},
            "commits": {"totalCount": len(heads), "pageInfo": {"hasNextPage": False}, "nodes": [{"commit": c} for c in heads]}}


def answer(pr, since=T0):
    return ci.verdict(pr, since)["ci"]


class Verdict(unittest.TestCase):
    def test_the_first_commit_ci_answered_decides(self):
        pr = pull([commit("a", run("test", "FAILURE", T0 + 100)), commit("b", run("test", "SUCCESS", T0 + 900))])
        self.assertEqual(ci.verdict(pr, T0), {"ci": "failed", "failed": ["test"], "end": T0 + 160})
        self.assertEqual(answer(pull([commit("a", run("test", "SUCCESS", T0 + 100)), commit("b", run("test", "FAILURE", T0 + 900))])), "passed")

    def test_a_check_that_passed_in_another_run_of_its_workflow_passed(self):  # run again on the same commit
        pr = pull([commit("a", run("check", "FAILURE", T0 + 100), run("check", "SUCCESS", T0 + 400))])
        self.assertEqual(answer(pr), "passed")
        pr = pull([commit("a", run("check", "FAILURE", T0 + 100, workflow="lint"), run("check", "SUCCESS", T0 + 100, workflow="test"))])
        self.assertEqual(answer(pr), "failed")  # two workflows' jobs that share a name are two checks

    def test_heads_force_pushed_away_count(self):  # a failure fixed by --amend and a forced push doesn't vanish
        pr = pull([commit("b", run("test", "SUCCESS", T0 + 900))], replaced=[commit("a", run("test", "FAILURE", T0 + 100)), None])
        self.assertEqual(answer(pr), "failed")

    def test_order_is_by_when_checks_started_not_by_list_order(self):
        pr = pull([commit("late", run("test", "SUCCESS", T0 + 900)), commit("early", run("test", "FAILURE", T0 + 100))])
        self.assertEqual(answer(pr), "failed")

    def test_a_commit_with_no_checks_is_passed_over(self):
        pr = pull([commit("a"), commit("b", run("test", "SUCCESS", T0 + 900))])
        self.assertEqual(answer(pr), "passed")

    def test_failure_wins_over_cancelled_legs(self):  # a fail-fast matrix cancels the rest
        pr = pull([commit("a", run("test (3.11)", "FAILURE", T0 + 100), run("test (3.12)", "CANCELLED", T0 + 100)),
                   commit("b", run("test (3.11)", "SUCCESS", T0 + 900), run("test (3.12)", "SUCCESS", T0 + 900))])
        self.assertEqual(answer(pr), "failed")

    def test_cancelled_by_the_next_push_is_no_answer(self):  # its result is unknown, so the next commit decides
        pr = pull([commit("a", run("lint", "SUCCESS", T0 + 100), run("test", "CANCELLED", T0 + 100)),
                   commit("b", run("lint", "SUCCESS", T0 + 900), run("test", "FAILURE", T0 + 900))])
        self.assertEqual(answer(pr), "failed")

    def test_a_check_cancelled_on_every_commit_is_left_out(self):  # a debounce job
        pr = pull([commit("a", run("test", "SUCCESS", T0 + 100), run("wake", "CANCELLED", T0 + 100)),
                   commit("b", run("test", "SUCCESS", T0 + 900), run("wake", "CANCELLED", T0 + 900))])
        self.assertEqual(answer(pr), "passed")

    def test_triage_review_and_scheduled_runs_dont_count(self):
        for event in ("pull_request_target", "pull_request_review", "schedule", "dynamic", "workflow_dispatch"):
            pr = pull([commit("a", run("label", "FAILURE", T0 + 100, event=event), run("test", "SUCCESS", T0 + 100))])
            self.assertEqual(answer(pr), "passed", event)
            self.assertEqual(answer(pull([commit("a", run("label", "SUCCESS", T0 + 100, event=event))])), "none", event)

    def test_push_merge_queue_other_apps_and_statuses_count(self):
        for check in (run("t", "FAILURE", T0 + 100, event="push"), run("t", "FAILURE", T0 + 100, event="merge_group"),
                      {**run("t", "FAILURE", T0 + 100), "checkSuite": {"app": {"slug": "circleci"}, "workflowRun": None}},
                      status("ci/jenkins", "FAILURE", T0 + 100), status("ci/jenkins", "ERROR", T0 + 100)):
            self.assertEqual(answer(pull([commit("a", check)])), "failed", check)

    def test_only_required_checks_when_the_repo_names_some(self):
        pr = pull([commit("a", run("coverage", "FAILURE", T0 + 100), run("tests", "SUCCESS", T0 + 100, required=True))])
        self.assertEqual(answer(pr), "passed")
        pr = pull([commit("a", run("coverage", "FAILURE", T0 + 100), run("tests", "SUCCESS", T0 + 100))])
        self.assertEqual(answer(pr), "failed")

    def test_a_required_summary_doesn_t_hide_jobs_the_next_push_cancelled(self):  # an "all jobs passed" job runs anyway
        pr = pull([commit("a", run("all passed", "SUCCESS", T0 + 200, required=True), run("lint", "CANCELLED", T0 + 100)),
                   commit("b", run("all passed", "FAILURE", T0 + 900, required=True), run("lint", "FAILURE", T0 + 900))])
        self.assertEqual(answer(pr), "failed")

    def test_a_summary_that_failed_because_the_next_push_cancelled_its_jobs_is_no_answer(self):
        cancelled_then = lambda name, at: {**run(name, "CANCELLED", at, took=300)}
        summary = {**run("all passed", "FAILURE", T0 + 100, required=True, took=320)}  # ends after the cancelling
        pr = pull([commit("a", cancelled_then("lint", T0 + 100), summary),
                   commit("b", run("lint", "SUCCESS", T0 + 500), run("all passed", "SUCCESS", T0 + 500, required=True))])
        self.assertEqual(answer(pr), "passed")
        # a fail-fast matrix: the failing leg ended first, and cancelled the others
        pr = pull([commit("a", run("test (3.11)", "FAILURE", T0 + 100, took=60), cancelled_then("test (3.12)", T0 + 100)),
                   commit("b", run("test (3.11)", "SUCCESS", T0 + 900), run("test (3.12)", "SUCCESS", T0 + 900))])
        self.assertEqual(answer(pr), "failed")

    def test_skipped_neutral_and_awaiting_approval_alone_are_no_answer(self):
        for c in ("SKIPPED", "NEUTRAL", "ACTION_REQUIRED"):
            self.assertEqual(answer(pull([commit("a", run("t", c, T0 + 100))])), "none", c)
            self.assertEqual(answer(pull([commit("a", run("t", c, T0 + 100), run("u", "SUCCESS", T0 + 100))])), "passed", c)

    def test_other_failure_kinds(self):
        for c in ("TIMED_OUT", "STARTUP_FAILURE"):
            self.assertEqual(answer(pull([commit("a", run("t", c, T0 + 100))])), "failed", c)

    def test_still_running_is_waiting(self):
        self.assertEqual(answer(pull([commit("a", run("t", None, T0 + 100, status="IN_PROGRESS"), run("u", "SUCCESS", T0 + 100))])), "waiting")
        self.assertEqual(answer(pull([commit("a", status("ci", "PENDING", T0 + 100))])), "waiting")
        # a failure already in decides, whatever is still going
        self.assertEqual(answer(pull([commit("a", run("t", None, T0 + 100, status="QUEUED"), run("u", "FAILURE", T0 + 100))])), "failed")

    def test_checks_from_before_the_session_dont_count(self):  # a branch that failed last week, fixed by this agent
        pr = pull([commit("old", run("test", "FAILURE", T0 - DAY)), commit("fix", run("test", "SUCCESS", T0 + 900))])
        self.assertEqual(answer(pr), "passed")

    def test_no_checks_at_all_is_none(self):
        self.assertEqual(ci.verdict(pull([commit("a")]), T0), {"ci": "none", "failed": [], "end": None})

    def test_a_check_merged_while_failing_is_advice(self):  # a benchmark report the team merges past
        merged = pull([commit("a", run("bench", "FAILURE", T0 + 100), run("test", "SUCCESS", T0 + 100))], state="MERGED", closed=T0 + 900)
        self.assertEqual(answer(merged), "passed")
        fixed = pull([commit("a", run("test", "FAILURE", T0 + 100)), commit("b", run("test", "SUCCESS", T0 + 900))], state="MERGED", closed=T0 + 999)
        self.assertEqual(answer(fixed), "failed")  # it passed later: a real failure, fixed
        still_open = pull([commit("a", run("bench", "FAILURE", T0 + 100), run("test", "SUCCESS", T0 + 100))])
        self.assertEqual(answer(still_open), "failed")  # can't tell yet
        closed = pull([commit("a", run("test", "FAILURE", T0 + 100))], state="CLOSED", closed=T0 + 900)
        self.assertEqual(answer(closed), "failed")  # given up on, not merged past

    def test_advice_is_only_a_check_that_isn_t_required_and_was_still_failing_when_merged(self):
        removed = pull([commit("a", run("test", "FAILURE", T0 + 100)), commit("b", run("lint", "SUCCESS", T0 + 900))], state="MERGED", closed=T0 + 999)
        self.assertEqual(answer(removed), "failed")  # the failing job stopped running: not merged past
        overridden = pull([commit("a", run("test", "FAILURE", T0 + 100, required=True))], state="MERGED", closed=T0 + 999)
        self.assertEqual(answer(overridden), "failed")  # an admin merged past a required check: an override

    def test_a_workflow_s_push_run_and_pull_request_run_are_two_checks(self):  # the merge with main can fail alone
        pr = pull([commit("a", run("test", "SUCCESS", T0 + 100, event="push"), run("test", "FAILURE", T0 + 100))])
        self.assertEqual(answer(pr), "failed")

    def test_a_second_run_s_answer_decides_on_its_commit(self):  # a label re-ran the workflow and cancelled the first run
        pr = pull([commit("a", run("test", "CANCELLED", T0 + 100), run("test", "FAILURE", T0 + 200)),
                   commit("b", run("test", "SUCCESS", T0 + 900))])
        self.assertEqual(answer(pr), "failed")
        pr = pull([commit("a", run("test", "CANCELLED", T0 + 100), run("test", "SUCCESS", T0 + 200)),
                   commit("b", run("test", "FAILURE", T0 + 900))])
        self.assertEqual(answer(pr), "passed")

    def test_a_failure_after_the_cancelling_in_another_workflow_is_real(self):
        pr = pull([commit("a", run("test", "CANCELLED", T0 + 100, took=300), run("e2e", "FAILURE", T0 + 100, took=900, workflow="e2e")),
                   commit("b", run("test", "SUCCESS", T0 + 500), run("e2e", "SUCCESS", T0 + 500, workflow="e2e"))])
        self.assertEqual(answer(pr), "failed")

    def test_something_left_running_on_an_old_head_doesn_t_hold_the_pull_request(self):
        pr = pull([commit("a", status("deploy", "PENDING", T0 + 100)), commit("b", run("test", "FAILURE", T0 + 900))])
        self.assertEqual(answer(pr), "failed")
        self.assertEqual(answer(pull([commit("a", status("deploy", "PENDING", T0 + 100))])), "waiting")  # the head itself

    def test_failed_names_are_unique_and_sorted(self):
        pr = pull([commit("a", run("b", "FAILURE", T0 + 100), run("a", "FAILURE", T0 + 100), status("b", "FAILURE", T0 + 100))])
        self.assertEqual(ci.verdict(pr, T0)["failed"], ["a", "b"])


class Settled(unittest.TestCase):
    def test_an_answer_is_final_two_days_after_its_checks_ended(self):
        v = {"ci": "passed", "failed": [], "end": T0 + 160}
        self.assertFalse(ci.settled(v, pull([]), T0 + 160 + DAY))
        self.assertTrue(ci.settled(v, pull([]), T0 + 160 + 2 * DAY + 1))

    def test_a_failure_is_final_only_once_the_pull_request_is_closed(self):  # merging past it would make it advice
        v = {"ci": "failed", "failed": ["t"], "end": T0 + 160}
        self.assertFalse(ci.settled(v, pull([]), T0 + 10 * DAY))
        self.assertFalse(ci.settled(v, pull([], state="MERGED", closed=T0 + 9 * DAY), T0 + 10 * DAY))
        self.assertTrue(ci.settled(v, pull([], state="MERGED", closed=T0 + 7 * DAY), T0 + 10 * DAY))

    def test_a_failure_on_a_pull_request_left_open_is_final_after_two_weeks(self):
        v = {"ci": "failed", "failed": ["t"], "end": T0 + 160}
        self.assertTrue(ci.settled(v, pull([]), T0 + 160 + 14 * DAY + 1))

    def test_waiting_is_never_final(self):
        self.assertFalse(ci.settled({"ci": "waiting", "failed": [], "end": None}, pull([]), T0 + 100 * DAY))

    def test_no_answer_is_final_once_closed_two_days_or_two_weeks_old(self):
        none = {"ci": "none", "failed": [], "end": None}
        self.assertFalse(ci.settled(none, pull([]), T0 + DAY))
        self.assertFalse(ci.settled(none, pull([], state="MERGED", closed=T0 + DAY), T0 + 2 * DAY))
        self.assertTrue(ci.settled(none, pull([], state="MERGED", closed=T0 + DAY), T0 + 3 * DAY + 61))
        self.assertTrue(ci.settled(none, pull([]), T0 + 15 * DAY))


class Pulls(unittest.TestCase):
    def cache(self, *recs):
        return {"f": {"r": list(recs)}}

    def rec(self, id, start, urls, h="claude", sub=False):
        return {"h": h, "id": id, "start": start * 1000, "req": 3, "tok": 10, "sub": sub, "parent": None,
                "prs": [{"n": int(u.rsplit("/", 1)[1]), "url": u} for u in urls]}

    def test_each_pull_request_once_the_older_session_s(self):
        u = "https://github.com/o/r/pull/7"
        got = ci.pulls(self.cache(self.rec("new", T0 + 100, [u]), self.rec("old", T0, [u, "https://github.com/o/r/pull/8"])))
        self.assertEqual([(p["id"], p["owner"], p["name"], p["n"], p["since"]) for p in got],
                         [("old", "o", "r", 7, T0), ("old", "o", "r", 8, T0)])

    def test_a_sub_agent_s_pull_request_is_its_session_s(self):
        cache = self.cache(self.rec("main", T0, []), {**self.rec("sub", T0 + 50, ["https://github.com/o/r/pull/9"], sub=True), "parent": "main"})
        got = ci.pulls(cache)
        self.assertEqual([(p["h"], p["id"], p["since"]) for p in got], [("claude", "main", T0)])

    def test_odd_urls_are_skipped(self):
        got = ci.pulls(self.cache(self.rec("s", T0, []) | {"prs": [{"n": 1, "url": "https://gitlab.com/o/r/pull/1"}, {"n": "x", "url": None}]}))
        self.assertEqual(got, [])


def asker(answers, calls=None):
    def ask(owner, name, n):
        if calls is not None:
            calls.append(n)
        got = answers[n]
        if isinstance(got, Exception):
            raise got
        return got, 1
    return ask


def wanted(n, since=T0, h="claude", id="s"):
    return {"h": h, "id": id, "url": f"https://github.com/o/r/pull/{n}", "owner": "o", "name": "r", "n": n, "since": since}


class Run(unittest.TestCase):
    def test_answers_are_kept_and_final_ones_never_asked_again(self):
        done = pull([commit("a", run("t", "SUCCESS", T0 + 100))])
        calls = []
        rows, known, err = ci.check([wanted(1)], {}, asker({1: done}, calls), T0 + 3 * DAY)
        self.assertEqual((rows[0]["ci"], rows[0]["id"], err), ("passed", "s", None))
        rows, known, _ = ci.check([wanted(1)], known, asker({}, calls), T0 + 4 * DAY)
        self.assertEqual((rows[0]["ci"], calls), ("passed", [1]))

    def test_an_unsettled_answer_is_asked_again(self):
        early = pull([commit("a", run("t", None, T0 + 100, status="IN_PROGRESS"))])
        late = pull([commit("a", run("t", "FAILURE", T0 + 100))])
        rows, known, _ = ci.check([wanted(1)], {}, asker({1: early}), T0 + 200)
        self.assertEqual(rows[0]["ci"], "waiting")
        rows, known, _ = ci.check([wanted(1)], known, asker({1: late}), T0 + 300)
        self.assertEqual(rows[0]["ci"], "failed")

    def test_a_pull_request_from_before_the_session_isn_t_its_own(self):  # gh's "already exists" prints the old URL
        rows, _, _ = ci.check([wanted(1)], {}, asker({1: pull([commit("a", run("t", "FAILURE", T0 + 100))], created=T0 - DAY)}), T0 + DAY)
        self.assertEqual(rows, [])

    def test_too_old_isn_t_asked(self):
        calls = []
        rows, _, _ = ci.check([wanted(1, since=T0 - 300 * DAY)], {}, asker({}, calls), T0)
        self.assertEqual((rows[0]["ci"], calls), ("old", []))

    def test_waiting_over_two_weeks_is_no_ci(self):
        stuck = pull([commit("a", status("ci", "PENDING", T0 + 100))])
        rows, _, _ = ci.check([wanted(1)], {}, asker({1: stuck}), T0 + 15 * DAY)
        self.assertEqual(rows[0]["ci"], "none")

    def test_a_failed_ask_is_never_stored_and_stops_the_run(self):
        calls = []
        rows, known, err = ci.check([wanted(1), wanted(2)], {}, asker({2: ci.Unreachable("GitHub didn't answer")}, calls), T0 + DAY)
        self.assertEqual((known, err, calls), ({wanted(2)["url"]: {"fails": 1}}, "GitHub didn't answer", [2]))  # newest first; no answer kept
        self.assertEqual(sorted(r["ci"] for r in rows), ["unasked", "unasked"])

    def test_one_refused_pull_request_waits_a_day_the_others_go_on(self):
        ok = pull([commit("a", run("t", "SUCCESS", T0 + 100))])
        calls = []
        rows, known, err = ci.check([wanted(1), wanted(2)], {}, asker({1: ok, 2: ci.Refused("not found")}, calls), T0 + 3 * DAY)
        self.assertEqual((sorted(r["ci"] for r in rows), err), (["passed", "unasked"], None))
        ci.check([wanted(1), wanted(2)], known, asker({}, calls), T0 + 3 * DAY + 3600)
        self.assertEqual(calls, [2, 1])  # neither asked again within the day

    def test_the_budget_leaves_the_rest_for_next_time(self):
        ok = pull([commit("a", run("t", "SUCCESS", T0 + 100))])
        calls = []
        rows, known, _ = ci.check([wanted(n) for n in range(1, 6)], {}, asker(dict.fromkeys(range(1, 6), ok), calls), T0 + 3 * DAY, calls=2)
        self.assertEqual((calls, sorted(r["ci"] for r in rows)), ([5, 4], ["passed", "passed", "queued", "queued", "queued"]))

    def test_one_github_keeps_failing_on_waits_a_day_so_older_ones_get_their_turn(self):
        ok = pull([commit("a", run("t", "SUCCESS", T0 + 100))])
        calls, known = [], {}
        for minute in range(2):
            _, known, err = ci.check([wanted(1), wanted(2)], known, asker({1: ok, 2: ci.Unreachable("GitHub didn't answer")}, calls), T0 + 3 * DAY + minute * 900)
            self.assertEqual(err, "GitHub didn't answer")
        rows, known, err = ci.check([wanted(1), wanted(2)], known, asker({1: ok}, calls), T0 + 3 * DAY + 1800)
        self.assertEqual((calls, sorted(r["ci"] for r in rows), err), ([2, 2, 1], ["passed", "unasked"], None))

    def test_a_check_pending_for_good_on_the_head_says_nothing_once_the_pull_request_is_done(self):
        deploy = status("preview", "PENDING", T0 + 100)
        clean = pull([commit("a", run("test", "SUCCESS", T0 + 100), deploy)], state="MERGED", closed=T0 + DAY)
        fixed = pull([commit("a", run("test", "FAILURE", T0 + 100)), commit("b", run("test", "SUCCESS", T0 + 900), deploy)],
                     state="MERGED", closed=T0 + DAY)
        rows, known, _ = ci.check([wanted(1), wanted(2)], {}, asker({1: clean, 2: fixed}), T0 + 4 * DAY)
        self.assertEqual({r["url"][-1]: r["ci"] for r in rows}, {"1": "passed", "2": "failed"})
        self.assertTrue(all(k["final"] for k in known.values()))
        rows, _, _ = ci.check([wanted(1)], {}, asker({1: pull([commit("a", run("test", "SUCCESS", T0 + 100), deploy)])}), T0 + DAY)
        self.assertEqual(rows[0]["ci"], "waiting")  # open and young: it may still answer

    def test_an_answer_of_an_odd_shape_is_one_pull_request_s_trouble(self):
        ok = pull([commit("a", run("t", "SUCCESS", T0 + 100))])
        odd = pull([]) | {"commits": None}
        rows, known, err = ci.check([wanted(1), wanted(2)], {}, asker({1: ok, 2: odd}), T0 + 3 * DAY)
        self.assertEqual((sorted(r["ci"] for r in rows), err, "retry" in known[wanted(2)["url"]]), (["passed", "unasked"], None, True))

    def test_checks_from_before_the_pull_request_was_opened_dont_count(self):  # a commit it shares with an earlier one
        shared = pull([commit("a", run("check", "FAILURE", T0 + 100)), commit("b", run("check", "SUCCESS", T0 + 9 * 3600))], created=T0 + 8 * 3600)
        rows, _, _ = ci.check([wanted(1)], {}, asker({1: shared}), T0 + DAY)
        self.assertEqual(rows[0]["ci"], "passed")
        pushed_first = pull([commit("a", run("check", "FAILURE", T0 + 7 * 3600 + 1900, event="push"))], created=T0 + 8 * 3600)
        rows, _, _ = ci.check([wanted(1)], {}, asker({1: pushed_first}), T0 + DAY)
        self.assertEqual(rows[0]["ci"], "failed")  # the branch's own push, minutes before it was opened

    def test_one_waiting_to_be_asked_again_still_counts(self):
        rows, known, _ = ci.check([wanted(1)], {}, asker({1: ci.Refused("not found")}), T0 + DAY)
        rows, _, _ = ci.check([wanted(1)], known, asker({}), T0 + DAY + 60)
        self.assertEqual(rows[0]["ci"], "unasked")

    def test_rows_carry_the_session_and_what_failed(self):
        bad = pull([commit("a", run("lint", "FAILURE", T0 + 100))])
        rows, _, _ = ci.check([wanted(3, h="codex", id="x")], {}, asker({3: bad}), T0 + DAY)
        self.assertEqual(rows, [{"h": "codex", "id": "x", "url": "https://github.com/o/r/pull/3", "ci": "failed", "failed": ["lint"]}])


class Pages(unittest.TestCase):
    """A pull request's commits, force pushes and a commit's checks come 100 at a time: every page is read."""

    def test_every_page_is_read(self):
        many = [commit(f"c{i}", run("t", "SUCCESS", T0 + 100 + i)) for i in range(150)]
        bad = commit("x", *[run(f"t{i}", "SUCCESS", T0 + 50) for i in range(100)])
        first = pull([bad] + many[:99])
        first["commits"]["pageInfo"] = {"hasNextPage": True, "endCursor": "p2"}
        bad["statusCheckRollup"]["contexts"]["pageInfo"] = {"hasNextPage": True, "endCursor": "k2"}
        calls = []

        def gh(query, **v):
            calls.append(v.get("after"))
            if "pullRequest(number:$p){createdAt" in query:
                return {"repository": {"pullRequest": first}}, 4000
            if "object(oid:$oid)" in query:
                return {"repository": {"object": {"statusCheckRollup": {"contexts": {
                    "pageInfo": {"hasNextPage": False}, "nodes": [run("late", "FAILURE", T0 + 50)]}}}}}, 4000
            return {"repository": {"pullRequest": {"commits": {"pageInfo": {"hasNextPage": False}, "nodes": [{"commit": c} for c in many[99:]]}}}}, 4000
        real, ci.gh = ci.gh, gh
        try:
            pr, used = ci.ask("o", "r", 1)
        finally:
            ci.gh = real
        self.assertEqual((len(ci.heads(pr)), used, sorted(map(str, calls))), (151, 3, ["None", "k2", "p2"]))
        self.assertEqual(ci.verdict(pr, T0)["ci"], "failed")  # the 101st check of the first commit decides


class Gh(unittest.TestCase):
    """What gh's failures become: never an answer."""

    def test_errors(self):
        self.assertIsInstance(ci.trouble(127, "", "gh: command not found"), ci.Unreachable)
        self.assertIn("sign", str(ci.trouble(4, "", "To get started with GitHub CLI, please run:  gh auth login")))
        self.assertIn("sign", str(ci.trouble(1, "", "HTTP 401: Bad credentials (https://api.github.com/graphql)")))
        self.assertIsInstance(ci.trouble(1, '{"errors":[{"type":"NOT_FOUND","message":"Could not resolve"}]}', ""), ci.Refused)
        self.assertIsInstance(ci.trouble(1, "", "HTTP 502: Bad Gateway"), ci.Unreachable)
        self.assertIsInstance(ci.trouble(1, '{"errors":[{"type":"RATE_LIMITED"}]}', ""), ci.Unreachable)


if __name__ == "__main__":
    unittest.main()
