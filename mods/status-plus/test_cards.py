"""cards.py on made-up logs for the four harnesses. Run: python3 -m unittest test_cards"""
import json
import os
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cards  # noqa: E402

ENV = None


def at(s):
    return f"2026-01-01T10:{s // 60:02d}:{s % 60:02d}.000Z"


def jl(path, records):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.writelines(json.dumps(r) + "\n" for r in records)
    return path


def claude_say(s, mid, content, used, cached=0, **extra):
    return {"type": "assistant", "timestamp": at(s), "message": {"id": mid, "model": "claude-opus-5-5", "content": content, "usage": {
        "input_tokens": used - cached, "cache_read_input_tokens": cached, "output_tokens": 0}}, **extra}


def use(cid, name, **inp):
    return {"type": "tool_use", "id": cid, "name": name, "input": inp}


def result(s, cid, out, error=False, **extra):
    return {"type": "user", "timestamp": at(s), "message": {"content": [{"type": "tool_result", "tool_use_id": cid, "content": out, "is_error": error}]}, **extra}


CLAUDE = [
    {"type": "user", "timestamp": at(0), "message": {"content": "old words " * 4000}},
    {"type": "system", "subtype": "compact_boundary", "timestamp": at(5), "compactMetadata": {}},
    {"type": "user", "timestamp": at(10), "permissionMode": "acceptEdits", "message": {"content": "fix the flow " * 200}},
    claude_say(20, "m1", [use("c1", "Bash", command="cd /w && bun test 2>&1 | tail -5")], 20000, 10000),
    result(50, "c1", "x" * 4000 + "\n7 pass\n0 fail\n"),
    claude_say(60, "m2", [use("c2", "Edit", file_path="/w/src/a.ts")], 30000, 27000),
    result(61, "c2", "ok"),
    claude_say(62, "m3", [use("c3", "Read", file_path="/w/src/a.ts")], 40000, 36000),
    result(63, "c3", "y" * 8000),
    claude_say(70, "m4", [use("c4", "Read", file_path="/w/src/a.ts")], 50000, 45000),
    result(71, "c4", "y" * 8000),
    claude_say(80, "m5", [use("c5", "Agent", prompt="look")], 60000, 54000),
    result(200, "c5", "found it " * 500),
    claude_say(210, "m6", [{"type": "text", "text": "done"}], 70000, 63000),
    {"type": "api-request", "timestamp": at(211), "messages": "z" * 1000},
]


class Cards(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.home = self.dir.name
        self.env = cards.GraphEnv(self.home)

    def tearDown(self):
        self.dir.cleanup()

    def claude(self):
        path = jl(os.path.join(self.home, "p", "s1.jsonl"), CLAUDE)
        jl(os.path.join(self.home, "p", "s1", "subagents", "agent-a.jsonl"),
           [claude_say(90, "s1", [use("d1", "Bash", command="false")], 1000), result(91, "d1", "no", True)])
        return path

    def test_claude_context(self):
        out = cards.card("context", "claude", self.claude(), {"used": 70000, "point": 367000}, "/w", self.env)["context"]
        fill = dict(out["fill"])
        self.assertEqual(sum(fill.values()), 70000)
        self.assertEqual(fill["files"], 12000)  # 4,000 by length; the real total says it takes more, up to 3 times
        self.assertNotIn("old words", str(out))
        self.assertLess(fill.get("talk", 0), 3000)  # what was said before the compaction isn't counted
        self.assertEqual([(b["what"], b["how"], b["n"]) for b in out["big"]][0], ("src/a.ts", "read", 2))
        self.assertGreater(out["turns"], 0)
        self.assertIsNotNone(out["compactedAt"])

    def test_claude_model(self):
        out = cards.card("model", "claude", self.claude(), {}, "/w", self.env)["model"]
        self.assertEqual({k: out["test"][k] for k in ("verdict", "passed", "failed", "since")}, {"verdict": "pass", "passed": 7, "failed": 0, "since": ["src/a.ts"]})
        self.assertEqual((out["calls"], out["failed"], out["subs"], out["failedSteps"], out["cache"]), (5, 0, 1, 1, 90))
        self.assertEqual(out["time"]["subs"], 120000)
        self.assertGreater(out["cost"], 0)
        self.assertEqual(out["allowed"], "Edit files. It asks before other commands.")

    def test_codex(self):
        def item(s, **it):
            return {"type": "event_msg", "timestamp": at(s), "payload": {"type": "item_completed", "item": it}}
        path = jl(os.path.join(self.home, "r.jsonl"), [
            {"type": "turn_context", "timestamp": at(0), "payload": {"model": "gpt", "approval_policy": "never", "sandbox_policy": {"type": "read-only"}}},
            item(10, type="CommandExecution", id="a", command=["bash", "-lc", "cargo test"], exit_code=101, aggregated_output="test result: FAILED. 2 passed; 1 failed;", duration={"secs": 4, "nanos": 0}),
            {"type": "event_msg", "timestamp": at(11), "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 100, "cached_input_tokens": 80, "total_tokens": 120}}}},
        ])
        out = cards.card("model", "codex", path, {}, None, self.env)["model"]
        self.assertEqual((out["test"]["verdict"], out["test"]["passed"], out["test"]["failed"]), ("fail", 2, 1))
        self.assertEqual((out["cost"], out["cache"], out["allowed"], out["time"]["tools"]), (None, 80, "Read only, without asking.", 4000))
        fill = dict(cards.card("context", "codex", path, {"used": 5000}, None, self.env)["context"]["fill"])
        self.assertEqual(sum(fill.values()), 5000)

    def pi_like(self, h):
        def msg(s, role, content, **m):
            return {"type": "message", "id": f"{role}{s}", "timestamp": at(s), "message": {"role": role, "content": content, **m}}
        usage = {"input": 1000, "cacheRead": 3000, "cacheWrite": 0, "totalTokens": 4200, "cost": {"total": 0.5}}
        path = jl(os.path.join(self.home, h, "s.jsonl"), [
            msg(0, "user", [{"type": "text", "text": "go"}]),
            msg(10, "assistant", [{"type": "toolCall", "id": "a", "name": "write", "arguments": {"path": "/w/x.py"}},
                                  {"type": "toolCall", "id": "b", "name": "bash", "arguments": {"command": "pytest -q; echo done"}}], usage=usage),
            msg(11, "toolResult", "ok", toolCallId="a"),
            msg(20, "toolResult", "no tests ran", toolCallId="b"),
        ])
        return cards.card("model", h, path, {}, "/w", self.env)["model"]

    def test_omp_and_pi(self):
        for h in ("omp", "pi"):
            out = self.pi_like(h)
            self.assertEqual((out["calls"], out["cost"], out["cache"], out["allowed"], out["edited"]), (2, 0.5, 75, None, ["x.py"]), h)
            self.assertIsNone(out["test"]["verdict"], h)  # the status is echo's, and nothing was counted

    def test_names(self):
        for line, name in (("cd /w/shop && git diff --stat | tail", "git diff --stat"), ("cd '/w/my shop'; S=/tmp/x; bun $S/a.mjs\necho", "bun $S/a.mjs"),
                           ("bun test", "bun test"), ("cd /w", "cd /w"), ("FOO=1 make", "FOO=1 make")):
            self.assertEqual(cards.named(line), name)
        self.assertEqual([cards.place(p, "/w") for p in ("/w/src/a.ts", "/tmp/x/shots/b.png", "/b.png")], ["src/a.ts", "…/shots/b.png", "/b.png"])

    def test_runners(self):
        for yes in ("bun test", "cd a && npx vitest run", "FOO=1 uv run pytest -q", "timeout 60 go test ./...", "python3 -m unittest x"):
            self.assertTrue(cards.test_run(yes)[0], yes)
        for no in ("echo bun test", "grep pytest setup.py", "cat <<EOF\nbun test\nEOF", "git commit -m 'cargo test'", "ls tests"):
            self.assertFalse(cards.test_run(no)[0], no)
        self.assertEqual(cards.test_run("cd /w && bun test && git push"), ("bun test", True))
        self.assertEqual(cards.test_run("cat a.test.js; bun test mods/x | tail"), ("bun test mods/x", False))

    def test_a_50_mb_log_is_read_in_time(self):
        path = os.path.join(self.home, "p", "big.jsonl")
        os.makedirs(os.path.dirname(path))
        with open(path, "w") as f:
            i = 0
            while f.tell() < 50 << 20:
                f.write(json.dumps(claude_say(i % 3000, f"m{i}", [use(f"c{i}", "Bash", command=f"ls {i % 50}")], 1000)) + "\n")
                f.write(json.dumps(result(i % 3000, f"c{i}", "o" * 1500)) + "\n")
                i += 1
        for kind in ("context", "model"):
            start = time.process_time()  # its own work: a busy Mac doesn't fail it
            out = cards.card(kind, "claude", path, {"used": 1000}, None, self.env)
            took = time.process_time() - start
            print(f"\n50 MB {kind}: {took:.2f} s, partial {out['partial']}", file=sys.stderr)
            self.assertLess(took, 1.8)


if __name__ == "__main__":
    unittest.main()
