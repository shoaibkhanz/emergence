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
        self.assertEqual(fill["files"], 4000)
        self.assertNotIn("old words", str(out))
        self.assertLess(fill.get("talk", 0), 3000)  # what was said before the compaction isn't counted
        self.assertEqual([(b["what"], b["how"], b["n"]) for b in out["big"]][0], ("src/a.ts", "read", 2))
        self.assertGreater(out["turns"], 0)
        self.assertIsNotNone(out["compactedAt"])

    def test_a_50_mb_log_is_read_in_time(self):
        path = os.path.join(self.home, "p", "big.jsonl")
        os.makedirs(os.path.dirname(path))
        with open(path, "w") as f:
            i = 0
            while f.tell() < 50 << 20:
                f.write(json.dumps(claude_say(i % 3000, f"m{i}", [use(f"c{i}", "Bash", command=f"ls {i % 50}")], 1000)) + "\n")
                f.write(json.dumps(result(i % 3000, f"c{i}", "o" * 1500)) + "\n")
                i += 1
        for kind in ("context",):
            start = time.monotonic()
            out = cards.card(kind, "claude", path, {"used": 1000}, None, self.env)
            took = time.monotonic() - start
            print(f"\n50 MB {kind}: {took:.2f} s, partial {out['partial']}", file=sys.stderr)
            self.assertLess(took, 1.8)


if __name__ == "__main__":
    unittest.main()
