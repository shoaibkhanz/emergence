"""Side chats, the status bar and the Agents graph each find the session a terminal's agent is on: here they must all
name the same one. Each runs as it does in Herdr (its own process, its own real_env), in one made-up home, with a `ps`
and an `lsof` that answer from a made-up list of processes.

Only exact answers are compared. What each does without one differs on purpose: for a pi started without --session, a
side chat guesses and says so, the status bar shows nothing, and the graph goes by when pi started."""
import json
import os
import subprocess
import sys
import tempfile
import unittest

MODS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "mods")

# Each prints {"session": a path or a Claude Code id, or null, "why": its error}.
READERS = {
    "side": """
import side
r = side.handle("locate", req, side.real_env())
s = r.get("session") or {}
out = s.get("file") or s.get("id"), r.get("error")""",
    "status-plus": """
import context, side
path, _, why = context.session_file(req["harness"], req, side.real_env())
out = path, why""",
    "agent-graph": """
import subagents
r = subagents.scan([{**req, "address": "t", "top": None}], subagents.real_env())["agents"]["t"]
out = r.get("session"), r.get("error")""",
}
RUN = "import json, sys\nsys.path.insert(0, sys.argv[1])\nreq = json.loads(sys.argv[2])\n%s\nprint(json.dumps({'session': out[0], 'why': out[1]}))"

# procs.json: [{pid, ppid, tty, args, files, gone}]; gone: it ended after ps listed it.
PS = """#!%s
import json, os, sys
rows = json.load(open(os.path.join(os.path.dirname(__file__), "procs.json")))
a = sys.argv[1:]
if "-p" in a:
    rows = [r for r in rows if str(r["pid"]) == a[a.index("-p") + 1] and not r["gone"]]
cols = next(x for x in a if "=" in x).split(",")
show = {"pid=": lambda r: str(r["pid"]), "ppid=": lambda r: str(r["ppid"]), "tty=": lambda r: r["tty"], "args=": lambda r: r["args"],
        "command=": lambda r: r["args"], "lstart=": lambda r: "Sat Dec 12 03:18:40 2026"}
for r in rows:
    print(" ".join(show[c](r) for c in cols))
sys.exit(not rows)
""" % sys.executable
# As macOS's lsof: with one of the pids gone it lists the others' files, says nothing, and exits 1.
LSOF = """#!%s
import json, os, sys
rows = {r["pid"]: r for r in json.load(open(os.path.join(os.path.dirname(__file__), "procs.json")))}
pids = [int(p) for p in sys.argv[sys.argv.index("-p") + 1].split(",")]
live = [rows[p] for p in pids if p in rows and not rows[p]["gone"]]
for r in live:
    print("p%%d" %% r["pid"])
    for i, f in enumerate([*r["files"], "/dev/null"]):
        print("f%%d\\nn%%s" %% (i, f))
sys.exit(len(live) != len(pids))
""" % sys.executable


class SameSessionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = os.path.realpath(tmp.name)
        self.home, self.bin = os.path.join(self.root, "home"), os.path.join(self.root, "bin")
        os.makedirs(self.bin)
        for name, text in (("ps", PS), ("lsof", LSOF)):
            with open(os.path.join(self.bin, name), "w") as f:
                f.write(text)
            os.chmod(os.path.join(self.bin, name), 0o755)
        self.procs = []
        self.proc(100, 1, "-zsh")

    def proc(self, pid, ppid, args, files=(), gone=False, tty="ttys001"):
        self.procs.append({"pid": pid, "ppid": ppid, "tty": tty, "args": args, "files": list(files), "gone": gone})

    def put(self, path, *records):
        path = os.path.join(self.home, path)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write("".join((r if isinstance(r, str) else json.dumps(r)) + "\n" for r in records))
        return path

    def answers(self, harness):
        """{mod: the session it names for the terminal (pid 100)}, or its reason."""
        with open(os.path.join(self.bin, "procs.json"), "w") as f:
            json.dump(self.procs, f)
        env = {**os.environ, "HOME": self.home, "HERDR_APP_HOME": os.path.join(self.root, "app"),
               "PATH": self.bin + os.pathsep + os.environ["PATH"]}
        out = {}
        for mod, code in READERS.items():
            r = subprocess.run([sys.executable, "-B", "-c", RUN % code, os.path.join(MODS, mod),
                                json.dumps({"harness": harness, "pid": 100, "cwd": "/w"})],
                               capture_output=True, text=True, env=env, timeout=60)
            self.assertEqual(r.returncode, 0, f"{mod}: {r.stderr}")
            got = json.loads(r.stdout)
            session = got["session"]
            if session and harness == "claude":  # an id, or the file named after it
                session = os.path.basename(session).split(".")[0]
            out[mod] = session or got["why"] or "none"
        return out

    def all_say(self, harness, session):
        self.assertEqual(self.answers(harness), dict.fromkeys(READERS, session))

    def claude(self, pid, sid, **fields):
        self.put(f".claude/sessions/{pid}.json", {"pid": pid, "sessionId": sid, "cwd": "/w", **fields})
        self.put(f".claude/projects/-w/{sid}.jsonl", {})

    def rollout(self, tid, source="cli"):
        return self.put(f".codex/sessions/2026/12/20/rollout-2026-12-20T10-00-00-{tid}.jsonl",
                        {"type": "session_meta", "payload": {"id": tid, "cwd": "/w", "source": source}})

    def test_claude_its_own_session(self):
        self.proc(300, 100, "claude")
        self.claude(300, "own")
        self.all_say("claude", "own")

    def test_claude_parked_on_a_background_session(self):
        self.proc(300, 100, "claude")
        self.proc(400, 1, "claude", tty="??")  # run by its background service, not under the terminal
        self.claude(300, "own", parkedJobId="job-1")
        self.claude(400, "background", kind="bg", jobId="job-1")
        self.all_say("claude", "background")

    def test_claude_parked_on_a_session_that_ended(self):
        self.proc(300, 100, "claude")
        self.claude(300, "own", parkedJobId="job-1")
        self.claude(400, "background", kind="bg", jobId="job-1")  # its record was left behind
        self.all_say("claude", "own")

    def test_claude_with_a_damaged_record_is_never_another_claude_it_runs(self):
        self.proc(300, 100, "claude")
        self.proc(310, 300, "claude -p")
        self.claude(310, "nested")
        for text in ("", "{broken", "[]", "{}"):
            with self.subTest(text):
                self.put(".claude/sessions/300.json", text)
                self.assertNotIn("nested", self.answers("claude").values())

    def test_codex_the_rollout_it_holds_open_past_its_sub_agents(self):
        main, sub = self.rollout("main"), self.rollout("sub", {"subagent": {"thread_spawn": {"parent_thread_id": "main"}}})
        self.proc(300, 100, "codex", [sub, main])
        self.all_say("codex", main)

    def test_codex_run_through_node(self):
        main = self.rollout("main")
        self.proc(300, 100, "node /opt/homebrew/bin/codex", [main])
        self.all_say("codex", main)

    def test_codex_while_one_of_its_processes_ends(self):
        main = self.rollout("main")
        self.proc(300, 100, "codex", [main])
        self.proc(301, 300, "codex exec-helper", gone=True)
        self.all_say("codex", main)

    def test_omp_by_its_terminal(self):
        session = self.put(".omp/agent/sessions/w/2026_abc.jsonl", {"type": "session"})
        self.put(".omp/agent/terminal-sessions/ttys001", "/w", session)
        self.proc(300, 100, "omp")
        self.all_say("omp", session)

    def test_pi_by_its_session_flag(self):
        session = self.put(".pi/agent/sessions/--w--/2026_abc.jsonl", {"type": "session"})
        self.put(".pi/agent/sessions/--w--/2027_newer.jsonl", {"type": "session"})
        self.procs[0]["args"] = "pi --session abc"  # the foreground process Herdr names
        self.all_say("pi", session)


if __name__ == "__main__":
    unittest.main()
