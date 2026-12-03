import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import context  # noqa: E402
import side  # noqa: E402 (context puts mods/side on the path)

SECRET = "MARKER-never-in-the-answer"


def jl(path, records):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write("".join(json.dumps(r) + "\n" for r in records))


def claude_turn(n, model="claude-opus-5-5", side_chain=False, effort=None):
    u = {"input_tokens": n - 300, "cache_read_input_tokens": 200, "cache_creation_input_tokens": 100, "output_tokens": 9}
    r = {"type": "assistant", "isSidechain": side_chain, "message": {"model": model, "usage": u, "content": [{"type": "text", "text": SECRET}]}}
    return {**r, "effort": effort} if effort else r


def omp_turn(prompt, total=None):
    m = {"role": "assistant", "provider": "anthropic", "model": "claude-opus-5-5", "content": [{"type": "text", "text": SECRET}],
         "usage": {"totalTokens": total or prompt + 50}}
    if prompt:
        m["contextSnapshot"] = {"promptTokens": prompt}
    return {"type": "message", "message": m}


def claude_files(home, settings, window):
    jl(os.path.join(home, ".claude", "settings.json"), [settings])
    cat = os.path.join(home, ".claude", "cache", "model-catalog")
    jl(os.path.join(cat, "x-cc.badges.json"), [{"catalog": {"config": {"models": [{"id": "claude-opus-5-5"}]}}}])
    jl(os.path.join(cat, "x-cc.json"), [{"catalog": {"config": {"models": [{"id": "claude-opus-5-5", "runtime": {"max_input_tokens": window}}]}}}])


class ScanTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.f = os.path.join(self.dir, "s.jsonl")

    def test_claude_usage_deep_before_a_long_last_line(self):
        jl(self.f, [claude_turn(1000), claude_turn(182000), claude_turn(5000, side_chain=True),
                    {"type": "assistant", "message": {"model": "<synthetic>", "usage": {"input_tokens": 0}}},
                    {"type": "user", "message": {"content": SECRET * 2000}}])
        self.assertEqual(context.scan(self.f, "claude", chunk=64), (182000, "claude-opus-5-5", None))

    def test_claude_effort_from_the_last_request(self):
        jl(self.f, [claude_turn(1000, effort="low"), claude_turn(2000, effort="high")])
        self.assertEqual(context.scan(self.f, "claude"), (2000, "claude-opus-5-5", "high"))

    def test_claude_compaction_with_nothing_after_it(self):
        jl(self.f, [claude_turn(368000), {"type": "system", "subtype": "compact_boundary", "compactMetadata": {"preTokens": 368674, "postTokens": 70362}},
                    {"type": "user", "isCompactSummary": True, "message": {"content": SECRET}}])
        self.assertEqual(context.scan(self.f, "claude", chunk=64), (70362, "claude-opus-5-5", None))

    def test_omp_snapshot_then_total_then_compaction(self):
        jl(self.f, [omp_turn(90000), {"type": "model_usage", "usage": {"totalTokens": 7}}])
        self.assertEqual(context.scan(self.f, "omp"), (90000, ["anthropic", "claude-opus-5-5"], None))
        jl(self.f, [omp_turn(None, total=1234)])
        self.assertEqual(context.scan(self.f, "omp")[0], 1234)
        jl(self.f, [omp_turn(209780), {"type": "compaction", "tokensBefore": 209780, "tokensAfter": 75968, "summary": SECRET}])
        self.assertEqual(context.scan(self.f, "omp"), (75968, ["anthropic", "claude-opus-5-5"], None))

    def test_nothing_within_the_limit(self):
        jl(self.f, [claude_turn(1000), {"type": "user", "message": {"content": "x" * 5000}}])
        self.assertEqual(context.scan(self.f, "claude", chunk=64, limit=1024), (None, None, None))


class PointTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp()

    def claude_files(self, settings, window):
        claude_files(self.home, settings, window)

    def test_claude_window_skips_a_catalog_entry_without_one(self):
        self.claude_files({}, 1000000)  # x-cc.badges.json, read first, names the model with no max_input_tokens
        self.assertEqual(context.claude_window(self.home, "claude-opus-5-5"), 1000000)
        self.assertIsNone(context.claude_window(self.home, "claude-other"))

    def catalog(self, name, fetched, models, surface="cc"):
        jl(os.path.join(self.home, ".claude", "cache", "model-catalog", name), [{"fetchedAt": fetched, "catalog": {"surface": surface, "config": {"models": models}}}])

    def test_claude_name_from_the_newest_cc_file_that_names_it(self):
        self.catalog("a-cc.json", 100, [{"id": "claude-opus-5-5", "name": "Opus Old"}])
        self.catalog("b-cc.json", 300, [{"id": "claude-opus-5-5", "name": "Opus 5.5"}])
        self.catalog("c-cc.badges.json", 400, [{"id": "claude-opus-5-5"}])  # newest, but names no model
        self.catalog("d-ccd.json", 500, [{"id": "claude-opus-5-5", "name": "Desktop name"}], surface="ccd")
        self.catalog("e-cc.json", 600, [])
        self.assertEqual(context.claude_name(self.home, "claude-opus-5-5"), "Opus 5.5")
        self.assertIsNone(context.claude_name(self.home, "claude-other"))

    def test_claude_estimate_from_the_setting_then_the_full_window(self):
        self.claude_files({"modelSettings": {"claude-opus-5-5": {"autoCompactWindow": 400000}}, "apiKey": SECRET}, 1000000)
        p, why = context.claude_point(self.home, "claude-opus-5-5", 182000, 1000000)
        self.assertEqual(p, 367000)
        self.assertIn("autoCompactWindow", why)
        self.assertEqual(context.claude_point(self.home, "claude-opus-5-5", 370000, 1000000)[0], 967000)

    def test_claude_default_and_unknown(self):
        self.claude_files({}, 200000)
        self.assertEqual(context.claude_point(self.home, "claude-opus-5-5", 1000, 200000)[0], 167000)
        self.assertIsNone(context.claude_point(self.home, "claude-other", 1000, None)[0])

    def omp_files(self, config):
        os.makedirs(os.path.join(self.home, ".omp", "agent"))
        with open(os.path.join(self.home, ".omp", "agent", "config.yml"), "w") as f:
            f.write(config)
        con = sqlite3.connect(os.path.join(self.home, ".omp", "agent", "models.db"))
        con.execute("create table model_cache (provider_id text, updated_at integer, models text)")
        row = lambda w: json.dumps([{"id": "claude-opus-5-5", "provider": "anthropic", "contextWindow": w}])
        con.executemany("insert into model_cache values (?, ?, ?)", [("anthropic", 1, row(1)), ("anthropic:v5", 2, row(872000)), ("other", 3, row(5))])
        con.commit()
        con.close()

    def test_omp_threshold_and_default(self):
        self.omp_files("theme:\n  dark: x\ncompaction:\n  enabled: true\n  thresholdPercent: 20\nretry:\n  thresholdPercent: 99\n")
        self.assertEqual(context.omp_window(self.home, "anthropic", "claude-opus-5-5"), 872000)
        self.assertIsNone(context.omp_window(self.home, "anthropic", "nope"))
        p, why = context.omp_point(self.home, 872000)
        self.assertEqual(p, 174400)
        self.assertIn("thresholdPercent", why)
        with open(os.path.join(self.home, ".omp", "agent", "config.yml"), "w") as f:
            f.write("compaction:\n  enabled: true\n")
        self.assertEqual(context.omp_point(self.home, 872000)[0], 872000 - 130800)
        self.assertIsNone(context.omp_point(self.home, None)[0])
        self.assertIsNone(context.omp_window(tempfile.mkdtemp(), "anthropic", "claude-opus-5-5"))  # no models.db


class ReadTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp()
        self.env = side.Env(home=self.home, run=lambda argv: (1, ""), procs=lambda pid: [side.Proc(300, ["claude"], "ttys009")])

    def test_claude_end_to_end_prints_only_numbers_and_names(self):
        jl(os.path.join(self.home, ".claude", "sessions", "300.json"), [{"sessionId": "abc", "cwd": SECRET}])
        jl(os.path.join(self.home, ".claude", "projects", "p", "abc.jsonl"), [claude_turn(182000, effort="high")])
        claude_files(self.home, {"modelSettings": {"claude-opus-5-5": {"autoCompactWindow": 400000}}, "env": {"KEY": SECRET}}, 1000000)
        out = context.read({"harness": "claude", "pid": 1, "cwd": SECRET}, self.env)
        self.assertEqual({k: out[k] for k in ("harness", "model", "name", "effort", "used", "point", "window", "estimate")},
                         {"harness": "claude", "model": "claude-opus-5-5", "name": "claude-opus-5-5", "effort": "high", "used": 182000,
                          "point": 367000, "window": 1000000, "estimate": True})  # no catalog name: the id
        self.assertNotIn(SECRET, json.dumps(out))
        jl(os.path.join(self.home, ".claude", "cache", "model-catalog", "y-cc.json"),
           [{"fetchedAt": 1, "catalog": {"surface": "cc", "config": {"models": [{"id": "claude-opus-5-5", "name": "Opus 5.5"}]}}}])
        self.assertEqual(context.read({"harness": "claude", "pid": 1}, self.env)["name"], "Opus 5.5")

    def test_omp_name_is_the_id_without_its_provider(self):
        self.env = side.Env(home=self.home, run=lambda argv: (1, ""), procs=lambda pid: [side.Proc(300, ["omp"], "ttys009")])
        jl(os.path.join(self.home, "s.jsonl"), [omp_turn(9000)])
        found = {"session": {"file": os.path.join(self.home, "s.jsonl")}}
        real = side.handle
        side.handle = lambda *a: found
        try:
            out = context.read({"harness": "omp", "pid": 1}, self.env)
        finally:
            side.handle = real
        self.assertEqual((out["model"], out["name"], out["effort"]), ("anthropic/claude-opus-5-5", "claude-opus-5-5", None))

    def test_not_found_gives_the_adapters_reason(self):
        out = context.read({"harness": "omp", "pid": 1}, self.env)
        self.assertEqual(out, {"harness": "omp", "error": "no ~/.omp/agent/terminal-sessions/<tty> for this pane"})
        self.assertEqual(context.read({"harness": "codex", "pid": 1}, self.env)["error"], "not read for this agent")

    def test_command_line_finds_sides_adapters(self):
        r = subprocess.run([sys.executable, "-B", os.path.join(HERE, "context.py"), "--json", json.dumps({"harness": "claude", "pid": 999999999})],
                           capture_output=True, text=True, timeout=20, env={**os.environ, "HOME": self.home})
        self.assertEqual(json.loads(r.stdout), {"harness": "claude", "error": "no ~/.claude/sessions/<pid>.json under this pane"})


if __name__ == "__main__":
    unittest.main()
