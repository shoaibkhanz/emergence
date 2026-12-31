#!/usr/bin/env python3
"""What this Mac says, for the demo: copied to <demo>/bin as lsof, ps, df, du, osascript, sysctl, iostat and pmset, so no screenshot shows this
Mac's servers, apps or disk. lsof: only the demo's servers (each call noted in <demo>/lsof.log). ps, as System reads it:
the demo's agents with made-up CPU and memory, and macOS's own programs. Everything else is the real command's."""
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAME, ARGS = os.path.basename(sys.argv[0]), sys.argv[1:]
REAL = {"lsof": "/usr/sbin/lsof", "ps": "/bin/ps", "df": "/bin/df", "du": "/usr/bin/du", "osascript": "/usr/bin/osascript", "sysctl": "/usr/sbin/sysctl", "iostat": "/usr/sbin/iostat", "pmset": "/usr/bin/pmset"}[NAME]
# screen -> (program, MB, cores it keeps busy)
AGENTS = {"checkout": ("claude", 612, 0.42), "limits": ("claude", 438, 0.03), "tax": ("codex", 354, 0.02), "plan": ("omp", 296, 0.16),
          "docs": ("opencode", 221, 0.12)}
DU_MB = {"acme-shop": 846, "acme-shop-checkout": 912, "acme-shop-tax-rounding": 851, "acme-shop-search": 848, "acme-shop-cart": 843,
         "payments-api": 318, "payments-api-rate-limit": 326, "docs-site": 204}


def real(*args):
    return subprocess.run(args, capture_output=True, text=True)


def cpu_time(cores):  # grows as a process using that many cores would, so two readings give its share
    s = 60 + (time.time() - os.path.getmtime(os.path.join(ROOT, "places.json"))) * cores
    return f"{int(s // 60)}:{s % 60:05.2f}"


def processes():
    seen = set()
    commands = dict(line.strip().split(None, 1) for line in real(REAL, "-axo", "pid=,command=").stdout.splitlines() if " " in line.strip())
    for line in real(REAL, *ARGS).stdout.splitlines():
        pid, ppid, _, _, comm = line.split(None, 4)
        command = commands.get(pid, "")
        screen = command.split("/screens/")[1].split()[0] if "demo-agent" in command and "/screens/" in command else None
        if screen in seen:  # macOS runs python as two processes: the agent is the first
            print(pid, ppid, 2048, "0:00.01", AGENTS[screen][0])
        elif screen in AGENTS:
            seen.add(screen)
            program, mb, cores = AGENTS[screen]
            print(pid, ppid, mb * 1024, cpu_time(cores), program)
            if screen == "checkout":
                print(900001, pid, 884 * 1024, cpu_time(1.9), "bun")
        elif comm.startswith(("/System/", "/usr/libexec/", "/usr/sbin/", "/sbin/")) and "Virtualization" not in comm or ROOT in command:
            print(line)


if NAME == "ps" and ARGS == ["-axo", "pid=,ppid=,rss=,time=,comm="]:
    processes()
elif NAME == "lsof" and "-iTCP" in ARGS:
    with open(os.path.join(ROOT, "lsof.log"), "a") as f:
        f.write(" ".join(ARGS) + "\n")
    mine = False
    for line in real(REAL, *ARGS).stdout.splitlines():
        if line.startswith("p"):
            mine = ROOT in real(REAL, "-a", "-p", line[1:], "-d", "cwd", "-Fn").stdout
        if mine:
            print(line)
elif NAME == "du" and ARGS[:1] == ["-sk"]:
    print(f"{DU_MB.get(os.path.basename(ARGS[-1]), 120) * 1024}\t{ARGS[-1]}")
elif NAME == "df" and ARGS[:1] == ["-k"]:
    head, line = real(REAL, *ARGS).stdout.splitlines()[:2]
    f = line.split()
    print(head, " ".join([f[0], "971350180", "559130112", "412220068", "58%", *f[5:]]), sep="\n")
elif NAME == "osascript" and "AvailableCapacity" in " ".join(ARGS):
    print(0)  # df has the demo's
elif NAME == "iostat":  # 37% busy, after the wait it was asked for
    time.sleep(float(ARGS[ARGS.index("-w") + 1]))
    print("       cpu    load average\n us sy id   1m   5m   15m\n  5  3 92  2.10 2.00 1.90\n 28  9 63  2.10 2.00 1.90")
elif NAME == "pmset":
    print("Now drawing from 'AC Power'")
elif NAME == "sysctl" and "kern.memorystatus_vm_pressure_level" in ARGS:
    print("\n".join([*real(REAL, *ARGS).stdout.splitlines()[:-1], "1"]))  # normal pressure
else:
    r = subprocess.run([REAL, *ARGS])
    sys.exit(r.returncode)
