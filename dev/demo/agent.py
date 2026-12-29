#!/usr/bin/env python3
"""A made-up agent for the demo: agent.py <app> <state> <title> <screen file> [session id]. It prints its screen, tells
Herdr what it is and its state (docs/platform-notes.md), and waits. With a session id it's found as a Claude session;
a Codex one is given its rollout file instead, and holds it open as Codex does. A screen that ends in {ask} and a JSON
question ({"title", "text", "choices", "then"}) is asked as Claude Code asks one: ↑/↓ move, Enter picks."""
import json
import os
import subprocess
import sys
import termios
import time
import tty

app, state, title, screen = sys.argv[1:5]
home = os.environ["HOME"]
if "emdemo" not in home:
    sys.exit("agent.py runs only in the demo's home")


def say(s):
    sys.stdout.write(f"\033]7501;state={s}:app={app}\033\\")
    sys.stdout.flush()


if len(sys.argv) > 5 and app == "codex":
    rollout = open(sys.argv[5], "a")  # open until it ends: context.py finds it with lsof
elif len(sys.argv) > 5:
    d = os.path.join(home, ".claude", "sessions")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, f"{os.getpid()}.json"), "w") as f:
        json.dump({"sessionId": sys.argv[5], "cwd": os.getcwd()}, f)
if os.environ.get("DEMO_PORT"):  # a web server it started, for Ports
    subprocess.Popen([sys.executable, "-m", "http.server", os.environ["DEMO_PORT"], "--bind", "127.0.0.1"],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
sys.stdout.write(f"\033]0;{title}\007\033[2J\033[H")
with open(screen, encoding="utf-8") as f:
    text, _, ask = f.read().partition("{ask}")
for mark, code in (("{b}", "1"), ("{d}", "38;5;245"), ("{g}", "32"), ("{r}", "31"), ("{a}", "38;2;255;190;137"), ("{0}", "0")):
    text = text.replace(mark, f"\033[{code}m")
print(text, end="", flush=True)
say("working")
if state != "working":
    time.sleep(12)  # "done" counts only after a working report, and from a tab that isn't in front
    say(state)
if ask:
    ask, at, rule = json.loads(ask), 0, "─" * 60
    tty.setcbreak(sys.stdin.fileno(), termios.TCSANOW)
    print("\0337", end="")
    while True:
        rows = [f"{'❯' if i == at else ' '} {i + 1}. {c}" for i, c in enumerate(ask["choices"])]
        print("\0338\033[J" + "\n".join([rule, f" {ask['title']}", "", f" {ask['text']}", *(f" {r}" for r in rows), "",
                                       " ↑/↓ to navigate · enter to select · esc to cancel"]), end="", flush=True)
        key = os.read(sys.stdin.fileno(), 16)
        if key in (b"\033[A", b"\033OA"):
            at = max(0, at - 1)
        elif key in (b"\033[B", b"\033OB"):
            at = min(len(rows) - 1, at + 1)
        elif key in (b"\r", b"\n"):
            break
    print(f"\0338\033[J\033[32m●\033[0m You chose: \033[1m{ask['choices'][at]}\033[0m\n\n{ask['then']}", flush=True)
    say("working")
while True:
    time.sleep(3600)
