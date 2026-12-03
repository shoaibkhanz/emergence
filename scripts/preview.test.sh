#!/usr/bin/env bash
# Checks preview.sh against throwaway repos, worktrees, homes and a stand-in herdr-app. Needs git and python3, no
# Herdr; touches nothing outside its two temp folders. The test itself is Python: it needs process groups, terminals,
# and names with new lines. A script is only ever run by Run, below, which starts this chain:
#   keeper.py   leads a new process group, which the test ends when the run is over (or the test dies)
#   env -i      with only the variables the run needs
#   guard.py    checks everything in that exact environment, then becomes bash running the script, or says REFUSED
# The script's python3, herdr-app and sleep are stand-ins (stand.py), which note each change and call as a "point". A test
# can make something happen at any point: a failure, a signal, kill -9, or somebody else changing a link.
#   bash scripts/preview.test.sh
#   PREVIEW_SRC=<a changed copy> bash scripts/preview.test.sh   to see that the tests catch a change. Also:
#   PREVIEW_ONLY=<words,in,names> runs only those tests, after the guard's; PREVIEW_TOOLS=<names,of,tools> for an older copy
set -euo pipefail
t="$(mktemp -d)"; trap 'rm -rf "${t:?}"' EXIT # its own line: a failed mktemp stops here, before anything is removed
o="$(mktemp -d)"; trap 'rm -rf "${t:?}" "${o:?}"' EXIT # outside $t: only harmless marker scripts, to see them refused
trap 'exit 1' HUP INT TERM
t="$(cd "$t" && pwd -P)"; o="$(cd "$o" && pwd -P)"
: > "$t/.preview-test"
cp "${PREVIEW_SRC:-$(dirname "$0")/preview.sh}" "$t/source" # only ever read: what runs is a copy of it in a throwaway repo
cat > "$t/stand.py" <<'PY'
import builtins, errno, fcntl, json, os, signal, sys, time
C, role, args = os.environ["PREVIEW_TEST"], sys.argv[1], sys.argv[2:]
W = os.path.dirname(C)
real = {n: getattr(os, n) for n in ("replace", "rename", "symlink", "link", "unlink", "remove", "mkdir", "rmdir", "open", "fsync")}
real_open, real_fcntl = builtins.open, fcntl.fcntl
def read(name, default):
    try:
        with real_open(C + "/" + name) as f: return f.read()
    except FileNotFoundError: return default
def act(do, *rest):
    if do == "fail": return True
    if do == "pause":
        real_open(C + "/at", "w").close()
        for _ in range(4000):
            if os.path.exists(C + "/go"): return real["unlink"](C + "/go")
            time.sleep(0.005)
        raise SystemExit("stand-in: paused for too long")
    if do in ("link", "file", "gone"):  # somebody else changes something
        if not os.path.realpath(os.path.dirname(rest[0])).startswith(W + "/"): raise SystemExit("stand-in: not in this test's folder")
        if os.path.lexists(rest[0]): real["unlink"](rest[0])
        if do == "link": real["symlink"](rest[1], rest[0])
        if do == "file":
            with real_open(rest[0], "w") as f: f.write(rest[1])
        return False
    group, pid = int(read("group", "0")), int(read("pid", "0"))  # only ever the process and group this test started
    if group <= 1 or pid <= 1 or os.getpgrp() != group or os.getpgid(pid) != group: raise SystemExit("stand-in: not the test's own group")
    if do == "KILL":
        os.kill(pid, signal.SIGKILL)
        if pid != os.getpid(): os.kill(os.getpid(), signal.SIGKILL)
    elif do == "TERM": os.kill(pid, signal.SIGTERM)
    else: os.killpg(group, {"HUP": signal.SIGHUP, "INT": signal.SIGINT}[do])
def point(what):
    """Notes a point, and does what the test asked for there. True if it must fail."""
    with real_open(C + "/points", "a+") as f:
        f.seek(0); seen = [json.loads(s) for s in f] + [what]
        f.write(json.dumps(what) + "\n")
    bad = False
    for a in json.loads(read("acts", "[]")):
        n = sum(a.get("on", "") in s for s in seen)
        if a.get("on", "") in what and a.get("nth", n) == n and n >= a.get("from", 0): bad = act(*a["do"]) or bad
    return bad
def mine(p): return isinstance(p, (str, bytes)) and os.fsdecode(p).startswith(W + "/") and not os.fsdecode(p).startswith(W + "/control")
def short(p): return os.fsdecode(p)[len(W) + 1:]
def broken(): raise OSError(errno.EIO, "made to fail")
def hook(name):
    def f(*a, **k):
        p = a[1] if name in ("replace", "rename", "symlink", "link") else a[0]
        idle = (name in ("unlink", "remove", "rmdir") and not os.path.lexists(p)) or (name == "mkdir" and os.path.lexists(p)) \
            or (name == "open" and not a[1] & os.O_CREAT)
        if mine(p) and not idle:
            what = {"open": "create ", "symlink": "symlink -> ", "link": "link -> "}.get(name, name + " ")
            if name in ("replace", "rename"): what = "replace %s -> " % short(a[0])
            if point(what + short(p)): broken()
        return real[name](*a, **k)
    return f
def fd_path(fd):
    return real_fcntl(fd, 50, bytes(1024)).rstrip(b"\0") if sys.platform == "darwin" else os.readlink("/proc/self/fd/%d" % fd)
def fake_fcntl(fd, cmd, *a):  # a stand-in for the sync: noted, and never sent to the disk
    if cmd != getattr(fcntl, "F_FULLFSYNC", None): return real_fcntl(fd, cmd, *a)
    return broken() if point("fullsync " + short(fd_path(fd))) else 0
def fake_fsync(fd): return broken() if point("fsync " + short(fd_path(fd))) else None
def fake_open(p, mode="r", *a, **k):
    if mine(p) and set(mode) & set("wax+") and point("create " + short(p)): broken()
    return real_open(p, mode, *a, **k)
if role == "python3":
    with real_open(C + "/flags", "w") as f: f.write(args[0])
    if args[0] == "-IB": args = args[1:]
    if args[0] != "-c": sys.exit("stand-in: python3 is only used with -c")
    sys.argv = ["-c"] + args[2:]
    for n in real: setattr(os, n, hook(n))
    os.fsync, fcntl.fcntl, builtins.open = fake_fsync, fake_fcntl, fake_open
    exec(compile(args[1], "preview", "exec"), {"__name__": "__main__"})
elif role == "sleep": sys.exit(1 if point("sleep " + args[0]) else 0)
else:
    s = {"layout": "emergence", "errors": [], "overlays": [], "floats": {}, "after": [], **json.loads(read("herdr", "{}"))}
    if args == ["status"]:
        if point("herdr-app status"): sys.exit(7)
        print(s["raw"] if "raw" in s else json.dumps({k: s[k] for k in ("layout", "errors", "overlays", "floats")}))
    elif args[:3] == ["do", "layout.switch", "--name"]:
        has = "with" if os.path.lexists(os.environ["HERDR_APP_HOME"] + "/mods/newmod") else "without"
        if point("herdr-app to %s, %s newmod" % (args[3], has)): sys.exit(7)
        s["layout"] = args[3]
        if args[3] == "emergence":  # "after": what each reload leads to
            s.pop("raw", None); s.update({"errors": [], **(s["after"].pop(0) if s["after"] else {})})
        with real_open(C + "/herdr", "w") as f: json.dump(s, f)
    else: sys.exit("stand-in: herdr-app doesn't know " + repr(args))
PY

cat > "$t/keeper.py" <<'PY'
import fcntl, os, signal, subprocess, sys, termios, threading
report, leash, groupfile, tty, cmd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5:]
me, stops = os.getpid(), (signal.SIGHUP, signal.SIGINT, signal.SIGTERM)
if os.getpgrp() != me or me <= 1: sys.exit("keeper: not leading its own process group")
if tty: fcntl.ioctl(0, termios.TIOCSCTTY, 0)
with open(groupfile, "w") as f: f.write(str(me))
for s in stops: signal.signal(s, signal.SIG_IGN)
def fresh():
    for s in stops: signal.signal(s, signal.SIG_DFL)
run = subprocess.Popen(cmd, preexec_fn=fresh)
def end():  # the test let go of the leash, or died: everything in this group ends
    os.read(leash, 1)
    if os.getpgrp() == me and me > 1: os.killpg(me, signal.SIGKILL)
threading.Thread(target=end, daemon=True).start()
os.write(report, b"%d" % run.wait())
threading.Event().wait()
PY

cat > "$t/guard.py" <<'PY'
import os, subprocess, sys
T, herdr, tools, out, control, script = sys.argv[1:7]
NEEDED = {"PATH", "HOME", "HERDR_APP_HOME", "TMPDIR", "PREVIEW_TEST", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_CEILING_DIRECTORIES"}
OWN = {"LC_CTYPE", "__CF_USER_TEXT_ENCODING"}  # what Python itself sets at its start
def refuse(why):
    print("REFUSED: " + why, flush=True)
    sys.exit(97)
def inside(p): return os.path.isabs(p) and os.path.realpath(p).startswith(T + "/")
def git(folder, *args):
    p = subprocess.run(["git", "-C", folder] + list(args), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20)
    return p.stdout if p.returncode == 0 else refuse("git finds no repo from " + folder)
if len(T) < 5 or os.path.realpath(T) != T or not os.path.isfile(T + "/.preview-test"): refuse("the test's folder isn't one")
for k in sorted(set(os.environ) - NEEDED - OWN):
    if (k, os.environ[k]) not in (("PYTHONOPTIMIZE", "1"), ("PY", 'open("ran", "w")')): refuse("the environment has " + k)
for k in sorted(NEEDED):
    if not os.environ.get(k): refuse("the environment lacks " + k)
for k in ("HOME", "HERDR_APP_HOME", "TMPDIR", "PREVIEW_TEST", "GIT_CONFIG_GLOBAL"):
    if not inside(os.environ[k]): refuse(k + " isn't inside the test's folder")
if os.environ["GIT_CONFIG_NOSYSTEM"] != "1" or os.environ["GIT_CEILING_DIRECTORIES"] != T: refuse("git's settings aren't the test's")
if not inside(os.getcwd()): refuse("the working folder isn't inside the test's folder")
if os.path.islink(script) or not os.path.isfile(script) or not inside(script): refuse("the script isn't inside the test's folder")
for d in os.environ["PATH"].split(":"):
    if not inside(d): refuse("PATH has a folder outside the test's folder")
    for n in os.listdir(d):
        if n not in tools.split(","): refuse("PATH has a tool it shouldn't: " + n)
found = subprocess.run(["/bin/sh", "-c", "command -v herdr-app"], stdout=subprocess.PIPE, timeout=20).stdout.decode()
if found != (herdr + "\n" if herdr else "") or (herdr and (os.path.islink(herdr) or not inside(herdr))):
    refuse("herdr-app isn't the stand-in")
p = None
for folder in (os.path.dirname(script), os.getcwd()):
    if folder == p: continue  # the top of the checkout just found: the same answers
    for what in ("--absolute-git-dir", "--git-common-dir", "--show-toplevel"):
        p = os.fsdecode(git(folder, "rev-parse", what))[:-1]
        if not inside(os.path.join(folder, p)): refuse("git finds a repo outside the test's folder")
    for line in os.fsdecode(git(folder, "worktree", "list", "--porcelain", "-z")).split("\0"):
        if line.startswith("worktree ") and not inside(line[9:]): refuse("git finds a worktree outside the test's folder")
with open(control + "/pid", "w") as f: f.write(str(os.getpid()))
if out == "closed": os.close(1); os.close(2)
os.execv("/bin/bash", ["/bin/bash", script] + sys.argv[7:])
PY

python3 -IB - "$t" "$o" <<'PY'
import concurrent.futures, json, os, re, select, shlex, shutil, signal, subprocess, sys, tempfile, time, traceback, types
T, O = sys.argv[1:3]
PY3, GIT, LIMIT = sys.executable, shutil.which("git"), 60  # seconds for one run
MORE = [n for n in ("dirname", "mkdir", "cp", "rm", "mv", "mktemp") if n in os.environ.get("PREVIEW_TOOLS", "").split(",")]  # no others
TOOLS = ",".join(["herdr-app", "sleep", "python3", "git"] + MORE)
class Failed(Exception): pass
def check(ok, why):
    if not ok: raise Failed(why)
def put(path, text="", mode=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.write(text)
    if mode: os.chmod(path, mode)  # only then: a stand-in can take the file away as soon as it's there
def read(path):
    with open(path, "rb") as f: return f.read()
class Run:
    """One run of a script, through the chain above. `out`: file, closed, broken (a pipe nobody reads) or tty."""
    def __init__(self, env, script, *args, control, cwd=None, herdr=T + "/bin/herdr-app", out="file"):
        check(control.startswith(T + "/"), "a run's control folder must be in the test's folder")
        self.file, self.master = tempfile.TemporaryFile(dir=T), None
        if out == "broken": r, to = os.pipe(); os.close(r)
        elif out == "tty": self.master, to = os.openpty()
        else: to = os.dup(self.file.fileno())
        self.report, report = os.pipe(); leash, self.leash = os.pipe()
        cmd = [PY3, "-IBS", T + "/keeper.py", str(report), str(leash), control + "/group", "tty" if out == "tty" else "",
               "/usr/bin/env", "-i"] + ["%s=%s" % kv for kv in env.items()]
        cmd += [PY3, "-IBS", T + "/guard.py", T, herdr, TOOLS, out, control, script] + list(args)
        self.keeper = subprocess.Popen(cmd, env={}, cwd=cwd or os.path.dirname(script), stdin=to if out == "tty" else subprocess.DEVNULL,
                                       stdout=to, stderr=to, pass_fds=(report, leash), start_new_session=True)
        for fd in (to, report, leash): os.close(fd)
    def group(self):
        """The run's process group, only if it's really this run's: the keeper is ours and not reaped, so its ID can't be reused."""
        pid = self.keeper.pid
        check(self.keeper.returncode is None and pid > 1 and os.getpgid(pid) == pid and pid not in (os.getpgrp(), os.getpid()), "not this run's group")
        return pid
    def hang_up(self):
        """Closes the terminal, and tells the run's group, as the shell in a closed terminal does."""
        os.close(self.master); self.master = None
        os.killpg(self.group(), signal.SIGHUP)
    def end(self):
        """Waits for the run, and always ends everything it started. Returns its exit code and output."""
        try:
            ready = select.select([self.report], [], [], LIMIT)[0]
            code = os.read(self.report, 20) if ready else b""
        finally:
            try: os.killpg(self.group(), signal.SIGKILL)
            finally:  # the terminal first: on macOS, its leader can't end while there's output that nobody has read
                if self.master is not None: os.close(self.master)
                os.close(self.leash); os.close(self.report); self.keeper.wait(LIMIT)
        check(code, "the run didn't finish in %d seconds" % LIMIT)
        self.file.seek(0)
        with self.file: return int(code), self.file.read().decode(errors="replace")
def env_for(folder, **more):
    return {"PATH": T + "/bin", "HOME": folder + "/home dir", "HERDR_APP_HOME": folder + "/app home", "TMPDIR": T + "/tmp",
            "PREVIEW_TEST": folder + "/control", "GIT_CONFIG_GLOBAL": T + "/gitconfig", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CEILING_DIRECTORIES": T, **more}
def git(folder, *args):
    check(os.path.realpath(folder).startswith(T + "/"), "git is only used in the test's folder")
    env = {k: v for k, v in env_for(folder).items() if k.startswith("GIT_")}
    subprocess.run([GIT, "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"] + list(args),
                   env={**env, "PATH": T + "/bin", "HOME": T + "/tmp"}, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, timeout=LIMIT)

# The only folders a run's PATH can have: the stand-ins and git, or the same without one of them.
put(T + "/gitconfig", "[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n"); os.mkdir(T + "/tmp") # a commit starts nothing in the background
for missing in ("", "herdr-app", "python3", "sleep"):
    d = T + "/bin" + ("" if not missing else " without " + missing)
    os.mkdir(d)
    for n, flags in (("python3", "-BS"), ("herdr-app", "-IBS"), ("sleep", "-IBS")):  # python3 takes PYTHONOPTIMIZE, as a real one can
        if n != missing: put(d + "/" + n, "#!/bin/sh\nexec %s %s %s %s \"$@\"\n" % (shlex.quote(PY3), flags, shlex.quote(T + "/stand.py"), n), 0o755)
    # git can be made to fail, but only for the script: the guard makes the pid file after its own checks
    put(d + "/git", "#!/bin/sh\n[ ! -f \"$PREVIEW_TEST/no-git\" ] || [ ! -f \"$PREVIEW_TEST/pid\" ] || exit 128\nexec %s \"$@\"\n" % shlex.quote(GIT), 0o755)
    for n in MORE:  # an older copy's tools; its mktemp would use the system's own folder, so it's told to use ours
        if n == "mktemp": put(d + "/mktemp", "#!/bin/sh\nexec %s \"$@\" \"$TMPDIR/tmp.XXXXXX\"\n" % shlex.quote(shutil.which("mktemp")), 0o755)
        else: os.symlink(shutil.which(n), d + "/" + n)

# 0. The guard, with a harmless marker script that only makes <itself>.ran: each check refuses by itself, and nothing runs.
MARKER = '#!/bin/bash\n: > "$0.ran"\n'
def guard():
    w = T + "/guard"; repo = w + "/repo"; script = repo + "/scripts/marker.sh"; outside = O + "/scripts/marker.sh"
    for d in ("home dir", "app home", "control", "repo/scripts", "no repo", "other bin"): os.makedirs(w + "/" + d)
    put(script, MARKER, 0o755); put(outside, MARKER, 0o755)
    for d in (O + "/home", O + "/app home", O + "/bin"): os.makedirs(d)
    put(O + "/bin/herdr-app", MARKER, 0o755); put(O + "/startup", ': > "%s.ran"\n' % outside)
    git(w, "init", "-q", "repo"); git(repo, "commit", "-q", "--allow-empty", "-m", "base")
    good = env_for(w)
    def ran(): return [p for p in (script, outside, O + "/bin/herdr-app", w + "/linked/scripts/marker.sh", w + "/no repo/marker.sh",
                                   w + "/gitfile/marker.sh", w + "/tree/scripts/marker.sh", w + "/other bin/herdr-app") if os.path.lexists(p + ".ran")]
    def go(env=good, run=script, **how): return Run(env, run, control=w + "/control", **how).end()
    code, text = go()
    check(code == 0 and ran() == [script], "the guard refused a run that is inside the test's folder: " + text)
    os.unlink(script + ".ran"); print("guard: the marker ran when everything was inside")
    def refused(why, what, **how):
        code, text = go(**how)
        check(code == 97 and text == "REFUSED: " + why + "\n", "%s: exit %d, %r, not %r" % (what, code, text, why))
        check(not ran(), "%s: something ran: %r" % (what, ran()))
        print("guard: %-48s REFUSED: %s" % (what, why))
    def without(k): return {a: b for a, b in good.items() if a != k}
    os.symlink(O + "/home", w + "/home link"); os.symlink(O + "/app home", w + "/app link")
    for k, real, link in (("HOME", O + "/home", "/home link"), ("HERDR_APP_HOME", O + "/app home", "/app link")):
        refused(k + " isn't inside the test's folder", k + " outside", env={**good, k: real})
        refused(k + " isn't inside the test's folder", k + " a link that leads outside", env={**good, k: w + link})
        refused("the environment lacks " + k, k + " not set", env=without(k))
    for k, v in (("TMPDIR", O), ("PREVIEW_TEST", O), ("GIT_CONFIG_GLOBAL", O + "/c")):
        refused(k + " isn't inside the test's folder", k + " outside", env={**good, k: v})
    refused("git's settings aren't the test's", "the system's git config on", env={**good, "GIT_CONFIG_NOSYSTEM": "0"})
    refused("git's settings aren't the test's", "another ceiling for git", env={**good, "GIT_CEILING_DIRECTORIES": O})
    for k, v in (("BASH_ENV", O + "/startup"), ("ENV", O + "/startup"), ("GIT_DIR", O), ("PYTHONPATH", O), ("PYTHONOPTIMIZE", "2"), ("PY", "x")):
        refused("the environment has " + k, k + " set", env={**good, k: v})
    refused("the script isn't inside the test's folder", "a script outside", run=outside, cwd=repo)
    os.makedirs(w + "/linked/scripts"); os.symlink(outside, w + "/linked/scripts/marker.sh"); os.symlink(O + "/scripts", w + "/scripts link")
    refused("the script isn't inside the test's folder", "a script that's a link to one outside", run=w + "/linked/scripts/marker.sh")
    refused("the script isn't inside the test's folder", "a script in a folder that leads outside", run=w + "/scripts link/marker.sh", cwd=repo)
    refused("the working folder isn't inside the test's folder", "a working folder outside", cwd=O)
    refused("PATH has a folder outside the test's folder", "PATH with another herdr-app first", env={**good, "PATH": O + "/bin:" + T + "/bin"})
    refused("PATH has a folder outside the test's folder", "PATH with another herdr-app last", env={**good, "PATH": T + "/bin:" + O + "/bin"})
    refused("PATH has a folder outside the test's folder", "PATH with the current folder", env={**good, "PATH": T + "/bin:"})
    put(w + "/other bin/herdr-app", MARKER, 0o755)
    refused("herdr-app isn't the stand-in", "another herdr-app inside", env={**good, "PATH": w + "/other bin:" + T + "/bin"})
    refused("herdr-app isn't the stand-in", "a herdr-app where there should be none", herdr="")
    os.rename(w + "/other bin/herdr-app", w + "/other bin/open")
    refused("PATH has a tool it shouldn't: open", "a tool the script doesn't need", env={**good, "PATH": T + "/bin:" + w + "/other bin"})
    put(w + "/no repo/marker.sh", MARKER, 0o755)
    refused("git finds no repo from " + w + "/no repo", "a script outside any repo", run=w + "/no repo/marker.sh")
    refused("git finds no repo from " + w + "/no repo", "a working folder outside any repo", cwd=w + "/no repo")
    shutil.copytree(repo + "/.git", O + "/repo.git")  # what git would find outside, through a .git file inside
    put(w + "/gitfile/marker.sh", MARKER, 0o755); put(w + "/gitfile/.git", "gitdir: " + O + "/repo.git\n")
    refused("git finds a repo outside the test's folder", "a repo outside", run=w + "/gitfile/marker.sh")
    git(repo, "worktree", "add", "-q", w + "/tree", "-b", "tree"); put(w + "/tree/scripts/marker.sh", MARKER, 0o755)
    put(repo + "/.git/worktrees/tree/gitdir", O + "/tree/.git\n")  # the repo is inside, but one of its worktrees isn't
    refused("git finds a worktree outside the test's folder", "a worktree outside")
try: guard()
except Failed as e: sys.exit("FAIL: guard: " + str(e))
print("guard tests passed", flush=True)

SUBS = ("mods", "layouts", "themes")
NAMES = ("mods/jump", "mods/tabs", "mods/foo", "mods/l\nne", "layouts/emergence.json", "themes/emergence.json")  # the home's links
FINAL = {"on": "herdr-app status", "nth": 2, "do": ["fail"]}  # `on`'s check after its reload fails, so it puts everything back
class World:
    """A main checkout, two worktrees (one under an odd folder, one elsewhere), and an installed home. Names have spaces and new lines."""
    def __init__(self, previous="an older preview's copy"):
        w = self.w = tempfile.mkdtemp(prefix="world\n", dir=T)
        self.app, self.repo = w + "/app home", w + "/my repo"
        self.wt1, self.wt2 = self.repo + "/.claude/worktrees/feat/wt 1", w + "/elsewhere/wt\n2"
        self.bk, self.copy = self.app + "/backups/preview", self.repo + "/.git/preview/emergence.json"
        self.rec, self.newmod = self.bk + "/links.json", self.app + "/mods/newmod"
        for d in ("/home dir", "/elsewhere/mine", "/my repo", "/app home/mods/own"): os.makedirs(w + d)
        for m in ("jump", "tabs", "foo", "l\nne"): put(self.repo + "/mods/" + m + "/mod.json", "{}")
        put(self.repo + "/layouts/emergence.json", '{"id": "main"}'); put(self.repo + "/themes/emergence.json", "{}")
        os.mkdir(self.repo + "/scripts"); shutil.copyfile(T + "/source", self.repo + "/scripts/preview.sh")
        git(self.repo, "init", "-q"); git(self.repo, "add", "-A"); git(self.repo, "commit", "-q", "-m", "base")
        git(self.repo, "worktree", "add", "-q", self.wt1, "-b", "wt1"); git(self.repo, "worktree", "add", "-q", self.wt2, "-b", "wt2")
        put(self.wt1 + "/mods/newmod/mod.json", "{}"); put(self.wt1 + "/layouts/emergence.json", '{"id": "wt1", "theme": "emergence"}')
        put(self.wt2 + "/mods/other/mod.json", "{}"); put(self.wt2 + "/layouts/emergence.json", '{"id": "wt2", "theme": "emergence"}')
        shutil.rmtree(self.wt2 + "/mods/tabs")
        put(self.app + "/layouts/.state/emergence.json", "state"); put(self.app + "/mods/own/file", "mine"); os.mkdir(self.app + "/themes")
        odd = {"mods/tabs": self.repo + "/mods/tabs/", "mods/foo": "../../my repo/mods/foo"}  # these must come back exactly like this
        self.links = {self.app + "/" + k: odd.get(k, self.repo + "/" + k) for k in NAMES}
        for k, v in self.links.items(): os.symlink(v, k)
        os.symlink(w + "/elsewhere/nothing", self.app + "/mods/mine")
        if previous is not None: put(self.copy, previous)
        self.before = self.snap()
    def target(self, link):
        return self.copy if link.endswith("layouts/emergence.json") else self.wt1 + link[len(self.app):]
    def herdr(self, **state): put(self.w + "/control/herdr", json.dumps(state))
    def run(self, mode="on", where=None, acts=(), out="file", bin="bin", control="control", during=None, **env):
        """Runs the script's copy in a worktree (wt1) and leaves what it did in self.points. Returns its exit code and output."""
        where, c, stand = where or self.wt1, self.w + "/" + control, T + "/" + bin + "/herdr-app"
        put(c + "/acts", json.dumps(acts))
        for n in {"points", "at", "go", "pid", "group", "flags"} & set(os.listdir(c)): os.unlink(c + "/" + n)
        env = {**env_for(self.w), "PREVIEW_TEST": c, "PATH": T + "/" + bin, **env}
        r = Run(env, where + "/scripts/preview.sh", mode, control=c, cwd=where, herdr=stand if os.path.exists(stand) else "", out=out)
        try:
            while during and not os.path.exists(c + "/at") and not select.select([r.report], [], [], 0.005)[0]: pass
            if during and os.path.exists(c + "/at"): during(r)
            if during: put(c + "/go")
        finally: code, text = r.end()
        check(code != 97, text)
        with open(c + "/points", "a+") as f: f.seek(0); self.points = [json.loads(s) for s in f]
        return code, text
    def on(self):
        """Turns the preview on. Returns its record."""
        code, text = self.run("on"); check(code == 0, "on failed: " + text)
        return self.record()
    def snap(self, root=None):
        """Everything in this world, but the backups, the stand-ins' files, and git's own (except the layout copy's folder)."""
        found, root = {}, root or self.w
        for d, dirs, files in os.walk(root):
            if root == self.w:
                dirs[:] = [n for n in dirs if d + "/" + n not in (self.app + "/backups", self.repo + "/.git") and not (d == self.w and n.startswith("control"))]
            for n in dirs + files:
                p = d + "/" + n
                if os.path.islink(p): found[p] = "link to " + os.readlink(p)
                elif os.path.isdir(p): found[p] = "a folder"
                else: found[p] = read(p)
        if root == self.w: found.update(self.snap(os.path.dirname(self.copy)))
        return found
    def diff(self, before=None):
        before, now = before or self.before, self.snap()
        return sorted(p for p in {**before, **now} if before.get(p) != now.get(p))
    def record(self):
        return read(self.rec) if os.path.isfile(self.rec) else None
    def complete(self):
        """The record holds every link's exact text and target, and the new mod's."""
        r = json.loads(self.record())
        check({(e["path"], e["orig"], e["target"]) for e in r["links"]} == {(k, v, self.target(k)) for k, v in self.links.items()},
              "the record doesn't hold every link's exact text and target: %r" % r)
        check(r["added"] == [{"path": self.newmod, "target": self.wt1 + "/mods/newmod"}], "the record's new mods are wrong: %r" % r)
    def is_on(self):
        for k in self.links: check(os.readlink(k) == self.target(k), "%r isn't the worktree's" % k)
        check(os.readlink(self.newmod) == self.wt1 + "/mods/newmod", "the new mod isn't linked")
        self.complete()
    def kept(self): return os.listdir(self.bk) if os.path.isdir(self.bk) else []
    def back(self, what, temporary=False):
        """Everything is back, with no record and (unless `temporary`) no temporary files left."""
        check(not self.diff(), "%s: not back: %r" % (what, self.diff()))
        check(not os.path.lexists(self.rec), what + ": a record is left")
        odd = [n for n in self.kept() if not n.endswith(".json")]
        check(temporary or not odd, "%s: temporary files left: %r" % (what, odd))
    def off_twice(self, what):
        for n in ("off", "a second off"):
            had = os.path.lexists(self.rec)
            code, text = self.run("off")
            check(code == 0, "%s, then %s: exit %d: %s" % (what, n, code, text))
            self.back(what + ", then " + n, temporary=not had)  # with no record, `off` changes nothing, so a crash's leftovers stay
        for n in self.kept():  # or each sweep would have more names to try, and more points
            if re.fullmatch(r"links\.\d+\.json", n): os.unlink(self.bk + "/" + n)
    def left(self, code, text, what, paths=None):
        """Only these links (or at most one) aren't back. Each is named, the record is complete, and the exit code is 1."""
        bad, layout = self.diff(), self.app + "/layouts/emergence.json"
        needed = [self.copy] if layout in bad and os.path.islink(layout) and os.readlink(layout) == self.copy else []  # still in use
        check(len(set(bad) - set(needed)) <= 1 if paths is None else bad == sorted(paths), "%s: not back: %r" % (what, bad))
        if bad:
            check(code == 1, "%s: exit %d, but these aren't back: %r" % (what, code, bad))
            check(self.record() is not None, what + ": no record left"); self.complete()
            for p in bad: check(repr(p)[1:-1] in text, "%s: %r isn't named in: %s" % (what, p, text))
        return bad
def said(text, *words):
    for s in words: check(s in text, "the output doesn't say %r: %s" % (s, text))
def ran(w, word): return [p for p in w.points if word in p]
def swaps(w):
    """(n, link): the link that each run's n-th new symlink is for, however the script names its temporary one."""
    found, n = [], 0
    for i, p in enumerate(w.points):
        if not p.startswith("symlink -> "): continue
        n += 1
        to = next((q for q in w.points[i + 1:] if q.startswith("replace ")), "") if not p.endswith("home/mods/newmod") else p
        link = w.w + "/" + to.split(" -> ")[-1]
        if os.path.dirname(link) in [w.app + "/" + s for s in SUBS]: found.append((n, link))
    return found
def points(start=1):
    """Each point in turn. The test stops once a run ends before the next one."""
    yield from range(start, start + 150)
    raise Failed("there's always another point")
def last_check(w):
    """The number of the point where a clean `on` checks Herdr after its reload."""
    w.on(); n = max(i for i, p in enumerate(w.points) if p == "herdr-app status") + 1
    w.off_twice("a clean on"); return n

def test_on_then_off():
    w = World(); code, text = w.run("on"); check(code == 0, text); w.is_on()
    check(json.loads(read(w.copy)) == {"id": "wt1"}, "the layout copy isn't the worktree's layout with no theme")
    for n, was in (("emergence.json", b'{"id": "main"}'), ("emergence.state.json", b"state")): check(read(w.bk + "/" + n) == was, n + " wasn't kept")
    changed = [p for p in w.diff() if p not in w.links and p not in (w.newmod, w.copy)]
    check(not changed, "on changed something else: %r" % changed)
    check(len(ran(w, "herdr-app to ")) == 2 and ran(w, "sleep ") == ["sleep 1.5", "sleep 6"], "on's reload isn't main, 1.5 s, emergence, 6 s")
    homes = tuple("%s app home/%s/" % (op, s) for op in ("symlink ->", "unlink", "remove") for s in SUBS)
    check([p for p in w.points if p.startswith(homes)] == ["symlink -> app home/mods/newmod"], "a link was missing, or a temporary one was where Herdr reads: %r" % w.points)
    check(len([p for p in w.points if re.search("-> app home/(mods|layouts|themes)/", p) and p.startswith("replace")]) == 6, "each link isn't replaced by one rename, or a new mod's is")
    said(text, "preview: on,", "base"); record = w.record()
    code, text = w.run("off"); check(code == 0, text); w.back("off"); said(text, "every link is back")
    with open(w.bk + "/links.1.json", "rb") as f: check(f.read() == record, "the record that's kept isn't the full one")
    check([p[10:] for p in ran(w, "herdr-app to")] == ["to main, with newmod", "to emergence, with newmod", "to main, without newmod", "to emergence, without newmod"],
          "off doesn't reload before and after the new mod goes: %r" % w.points)
    code, text = w.run("off"); check(code == 0 and not w.points, "off with no record did something: %r" % w.points); said(text, "nothing to put back"); w.back("off with no record")
    w = World(previous=None); code, text = w.run("on"); check(code == 0, text); w.off_twice("with no earlier copy")
    w = World(); real_home = w.app; os.symlink(real_home, w.w + "/home link"); w.before = w.snap()
    code, text = w.run("on", HERDR_APP_HOME=w.w + "/home link"); check(code == 0, text); w.is_on(); w.off_twice("a home that's a link")
def test_themes():
    w = World(); put(w.repo + "/layouts/emergence.json", '{"id": "main", "theme": "my own"}'); w.before = w.snap()
    w.on(); check(json.loads(read(w.copy)) == {"id": "wt1", "theme": "my own"}, "the live layout's own theme wasn't kept")
    w.off_twice("their own theme value")
    for kind, make in (("a file", lambda p: put(p, "mine")), ("a link", lambda p: os.symlink(w.w + "/elsewhere/mine", p)), ("nothing", lambda p: None)):
        w = World(); theme = w.app + "/themes/emergence.json"; os.unlink(theme); del w.links[theme]; make(theme)
        w.before = w.snap(); code, text = w.run("on"); check(code == 0, text)
        check(theme not in w.diff(), "on touched their theme: " + kind); w.is_on(); w.off_twice("their theme: " + kind)
def test_odd_links():
    w = World(); os.symlink(w.repo, w.w + "/alias"); other = w.w + "/elsewhere/other checkout/mods/jump"; put(other + "/mod.json", "{}")
    for d in (w.wt1 + "/mods/ghost", w.wt1 + "/mods/theirs", w.repo + "/mods/gone", w.wt1 + "/dev/verify"): put(d + "/mod.json", "{}")
    mods = w.app + "/mods/"
    keep = {mods + "ghost": "/nonexistent/x", mods + "theirs": other, mods + "gone": w.repo + "/mods/gone", mods + "near": w.repo + " 2/mods/jump"}
    move = {mods + "alias": (w.w + "/alias/mods/jump", "mods/jump"), mods + "wt2": (w.wt2 + "/mods/foo", "mods/foo"),
            mods + "dots": (w.repo + "/layouts/../mods/tabs", "mods/tabs"), mods + "dev": (w.repo + "/dev/verify", "dev/verify")}
    if os.path.exists(w.repo.upper()): move[mods + "case"] = (w.w + "/MY REPO/mods/jump", "mods/jump")  # a disk that ignores case
    for k, v in keep.items(): os.symlink(v, k)
    for k, (v, _) in move.items(): os.symlink(v, k)
    w.before = w.snap(); code, text = w.run("on"); check(code == 0, text)
    for k, v in keep.items(): check(os.readlink(k) == v, "changed %r" % k)
    for k, (_, r) in move.items(): check(os.readlink(k) == w.wt1 + "/" + r, "%r leads to %r" % (k, os.readlink(k)))
    said(text, "partly on", "mods/gone", "mods/ghost", "mods/theirs"); check("preview: on," not in text, "it says it's fully on")
    w.off_twice("odd links")
    w = World(); os.rename(w.app + "/mods", w.app + "/real mods"); os.makedirs(w.app + "/real"); os.rename(w.app + "/real mods", w.app + "/real/mods")
    os.symlink(w.app + "/real/mods", w.app + "/mods")  # still in the home: a relative link is joined to the folder's real path
    for k in [k for k in w.links if "/mods/" in k]: w.links[k.replace("/mods/", "/real/mods/", 1)] = w.links.pop(k)
    foo = w.app + "/real/mods/foo"; os.unlink(foo); os.symlink("../../../my repo/mods/foo", foo)
    w.before = w.snap(); code, text = w.run("on"); check(code == 0, text)
    check(os.readlink(foo) == w.wt1 + "/mods/foo", "a relative link in a linked folder wasn't followed"); w.off_twice("a linked mods folder inside the home")
def test_two_links_to_the_layout():
    """Both use the layout copy, so it stays as it is until neither does."""
    w = World(); other = w.app + "/layouts/other.json"; os.symlink(w.repo + "/layouts/emergence.json", other); w.before = w.snap()
    code, text = w.run("on"); check(code == 0, text); on = w.snap()
    code, text = w.run("off", acts=[{"on": "-> app home/layouts/other.json", "do": ["fail"]}])
    check(code == 1 and w.diff() == sorted([other, w.copy]), "exit %d, not back: %r" % (code, w.diff()))
    check(w.snap()[w.copy] == on[w.copy], "the layout copy changed while a link still uses it"); w.off_twice("two links to the layout")
def test_folders():
    for sub in SUBS:
        w = World(); out = w.w + "/elsewhere/" + sub; os.rename(w.app + "/" + sub, out); os.symlink(out, w.app + "/" + sub); w.before = w.snap()
        code, text = w.run("on"); check(not [p for p in w.diff() if p.startswith(out)], "on changed links outside the home")
        check(code == 0, text); said(text, "partly on", w.app.split("\n")[-1] + "/" + sub); w.off_twice(sub + " outside the home")
    w = World(); shutil.rmtree(w.app + "/mods"); w.before = w.snap()
    code, text = w.run("on"); check(code == 0, text); said(text, "partly on", "/mods"); w.off_twice("no mods folder")
def test_refuses():
    """Each changes nothing at all, not even in the backups."""
    def refused(w, what, *words, **how):
        before, backups = w.snap(), w.snap(w.app)
        code, text = w.run("on", **how)
        check(not w.diff(before) and w.snap(w.app) == backups, what + ": something changed")
        check(code == 1, "%s: exit %d, not 1: %s" % (what, code, text)); said(text, *words)
        check(not ran(w, "herdr-app to"), what + ": it reloaded Herdr")
    w = World(); refused(w, "from main", "worktree", where=w.repo)
    for state, word in (({"layout": "main"}, "main"), ({"errors": ["boom"]}, "boom"), ({"overlays": ["x"]}, "overlays"), ({"floats": {"a": 1}}, "floating windows")):
        w.herdr(**state); refused(w, repr(state), word)
    for raw in BAD_STATUS: w.herdr(raw=raw); refused(w, "a bad status " + raw[:40], "status")
    w.herdr(); refused(w, "status fails", "status", acts=[{"on": "status", "do": ["fail"]}])
    refused(w, "no herdr-app", "herdr-app", bin="bin without herdr-app"); refused(w, "no python3", "python3", bin="bin without python3")
    put(w.w + "/control/no-git"); refused(w, "git fails", "git"); os.unlink(w.w + "/control/no-git")
    put(w.wt1 + "/layouts/emergence.json", "[]"); refused(w, "a layout that isn't one", "layout")
    w = World(); [os.unlink(k) for k in w.links]; shutil.rmtree(w.wt1 + "/mods"); refused(w, "nothing to preview", "nothing to preview")
    for kind, make in (("malformed", lambda p: put(p, "x")), ("a folder", os.mkdir), ("a broken link", lambda p: os.symlink("/nonexistent/x", p))):
        w = World(); os.makedirs(w.bk); make(w.rec)
        refused(w, "a record that's " + kind, "scripts/preview.sh off")
        check(w.run("off")[0] == 1 and not w.diff() and not ran(w, "herdr-app to"), "off took a record that's " + kind)
    w = World(); record = w.on()
    for where in (w.wt2, w.wt1): refused(w, "a second on", "scripts/preview.sh off", where=where)
    check(w.record() == record, "a second on changed the record"); w.is_on(); w.off_twice("a refused second on")
    w = World(previous='{"id": "old"}')  # an old preview: the first script's links and theme, with no record
    for k in w.links: os.unlink(k); os.symlink(w.copy if "/layouts/" in k else w.wt2 + k[len(w.app):], k)
    refused(w, "an old preview", "ln -sfn", "themes"); check(w.run("off")[0] == 0, "off with an old preview")
    layout = w.app + "/layouts/emergence.json"; os.unlink(layout); os.symlink("../../my repo/.git/preview/emergence.json", layout)
    refused(w, "an old preview, by a relative link", "ln -sfn")
BAD_STATUS = ["nonsense", "", "[1]", "null", '{"layout": "emergence"}', '{"layout": "emergence", "errors": {}, "overlays": [], "floats": {}}',
              '{"layout": "emergence", "errors": [], "overlays": {}, "floats": {}}', '{"layout": "emergence", "errors": [], "overlays": [], "floats": []}',
              '{"errors": [], "overlays": [], "floats": {}}', "[" * 100000]
def test_on_fails_after_its_changes():
    """Whatever goes wrong with Herdr after the links change, they all go back, with the exit code 1."""
    for what, state, acts, words in (
            ("errors", {"after": [{"errors": ["boom"]}]}, [], ["boom"]), ("another layout", {"after": [{"layout": "main"}]}, [], ["main"]),
            ("a bad status", {"after": [{"raw": "nonsense"}]}, [], ["status"]), ("status fails", {}, [FINAL], ["status"]),
            ("switching to main fails", {}, [{"on": "to main", "nth": 1, "do": ["fail"]}], ["to main"]),
            ("switching to emergence fails", {}, [{"on": "to emergence", "nth": 1, "do": ["fail"]}], ["to emergence"]),
            ("the wait fails", {}, [{"on": "sleep 6", "nth": 1, "do": ["fail"]}], ["sleep"])):
        for previous in ("older", None):
            w = World(previous); w.herdr(**state); code, text = w.run("on", acts=acts)
            check(code == 1, "%s: exit %d: %s" % (what, code, text)); w.back(what); said(text, *words)
            check(len(ran(w, "herdr-app to")) == 4, what + ": it didn't reload after putting everything back"); w.off_twice(what)
    # The reload after putting everything back fails too: the links stay back, and it says what to do next.
    for what, acts, words in (("to main", [{"on": "to main", "nth": 2, "do": ["fail"]}], ["to main", "estart"]),
                              ("to emergence", [{"on": "to emergence", "nth": 2, "do": ["fail"]}], ["the main layout", "estart"]),
                              ("status", [{"on": "herdr-app status", "nth": 3, "do": ["fail"]}], ["status", "estart"])):
        w = World(); code, text = w.run("on", acts=[FINAL] + acts); check(code == 1, "exit %d" % code); w.back("a failed second reload, " + what); said(text, *words)
    w = World(); w.herdr(after=[{"errors": ["first"]}, {"errors": ["second"]}]); code, text = w.run("on"); check(code == 1, text); w.back("errors twice"); said(text, "first", "second")

def sweep(mode, acts, after, back=False, keep=False, out="file", during=None):
    """Something happens at each point of a run in turn (`back`: from where `on` starts putting everything back), until a run
    ends before the next one. Each run is checked, then followed by `off`, twice. Returns every path that wasn't back."""
    w = World(); r = types.SimpleNamespace(last=last_check(w), back=back); hit = set()
    for r.k in points(r.last + 1 if back else 1):
        w.herdr()
        if not keep: shutil.rmtree(w.app + "/backups", ignore_errors=True)  # so the points stay the ones that were counted
        r.record = w.on() if mode == "off" else None
        r.before = w.snap(); r.code, r.text = w.run(mode, out=out, acts=[FINAL] * back + acts(r.k), during=during)
        r.reached = len(w.points) >= r.k; r.what = "%s, output %s, at point %d of %r" % (mode, out, r.k, w.points[r.k - 1:r.k])
        hit.update(after(w, r) or ())
        w.off_twice(r.what)
        if not r.reached: return hit
def once(do): return lambda k: [{"nth": k, "do": [do]}]
def from_then_on(do): return lambda k: [{"from": k, "do": [do]}]  # so it comes again while everything is put back
def after_stop(w, r):
    check(r.code == (1 if r.reached and r.k <= r.last else 0), "%s: exit %d" % (r.what, r.code))
    if r.code: w.back(r.what)
    else: w.is_on()
    if ran(w, "herdr-app to"):  # a signal mustn't stop the rollback's own commands either
        check(json.loads(read(w.w + "/control/herdr")).get("layout") == "emergence", r.what + ": Herdr was left on another layout")
def after_stop_of_off(w, r):  # once it's changing things, it finishes
    if not r.code: w.back(r.what)
    else: check(r.k == 1 and r.code == 1 and not w.diff(r.before), "%s: exit %d" % (r.what, r.code)); w.is_on()
def after_kill(w, r):  # the record already covers every changed link
    check(r.code == (-9 if r.reached else r.back), "%s: exit %d" % (r.what, r.code))
    if w.diff(): check(w.record() is not None, r.what + ": links changed with no record"); w.complete()
def after_failure_of_on(w, r):
    sure = r.reached and r.k <= r.last and not w.points[r.k - 1].startswith("fullsync")  # fsync is used instead
    check(r.code in ((1,) if sure else (0, 1) if r.reached else (0,)), "%s: exit %d" % (r.what, r.code))
    if r.code: w.back(r.what)
    else: w.is_on()
def after_failure_of_putting_back(w, r):
    check(r.code == 1 or not r.back, "%s: exit %d" % (r.what, r.code))
    if w.record() is not None:
        check(r.code == 1 and r.record in (None, w.record()), r.what + ": the record changed, or exit 0 with one left"); said(r.text, "scripts/preview.sh off")
    return w.left(r.code, r.text, r.what)
def each_had_its_turn(hit):
    ends = {re.sub("^.*(app home|my repo)/", "", p, flags=re.S) for p in hit}
    check(ends == {*NAMES, "mods/newmod", ".git/preview/emergence.json"}, "not every link and the copy had its turn: %r" % ends)
def test_stopped_by_hup_as_the_terminal_closes():
    sweep("on", lambda k: [{"nth": k, "do": ["pause"]}, {"from": k + 1, "do": ["HUP"]}], after_stop, out="tty", during=lambda run: run.hang_up())
def test_stopped_by_int_with_a_broken_pipe(): sweep("on", from_then_on("INT"), after_stop, out="broken")
def test_stopped_by_term_with_output_closed(): sweep("on", from_then_on("TERM"), after_stop, out="closed")
def test_stopped_off_by_hup(): sweep("off", from_then_on("HUP"), after_stop_of_off, out="broken")
def test_stopped_off_by_int(): sweep("off", from_then_on("INT"), after_stop_of_off, out="closed")
def test_stopped_off_by_term(): sweep("off", from_then_on("TERM"), after_stop_of_off)
def test_killed_during_on(): sweep("on", once("KILL"), after_kill, keep=True)  # what's left of one run is there for the next
def test_killed_during_off(): sweep("off", once("KILL"), after_kill)
def test_killed_while_putting_back(): sweep("on", once("KILL"), after_kill, back=True)
def test_a_failure_at_every_point_of_on(): sweep("on", once("fail"), after_failure_of_on)
def test_a_failure_at_every_point_while_putting_back(): each_had_its_turn(sweep("on", once("fail"), after_failure_of_putting_back, back=True))
def test_a_failure_at_every_point_of_off(): each_had_its_turn(sweep("off", once("fail"), after_failure_of_putting_back))
def test_failed_with_no_output():
    for out in ("closed", "broken"):
        w = World(); w.herdr(after=[{"errors": ["boom"]}]); code, _ = w.run("on", out=out)
        check(code == 1, "exit %d with output %s" % (code, out)); w.back("a failure with output " + out); w.off_twice("a failure with output " + out)
        w = World(); check(w.run("on", out=out)[0] == 0, "on, output " + out); w.is_on()
        check(w.run("off", out=out)[0] == 0, "off, output " + out); w.back("off, output " + out)
def relink(path, to=None):
    if os.path.lexists(path): os.unlink(path)
    if to: os.symlink(to, path)
def others(w, path, kind): return ["link", path, w.w + "/elsewhere/mine"] if kind == "link" else [kind, path, "mine"]
def test_changed_just_before_on_changes_it():
    w = World(); w.run("on"); order = swaps(w); w.off_twice("a clean on")
    check({p for _, p in order} == set(w.links) | {w.newmod}, "on's changes: %r" % order)
    for n, path in order:
        for kind in ("link", "file") + (("gone",) if path != w.newmod else ()):
            what = "%r turned into %s" % (path, kind)
            code, text = w.run("on", acts=[{"on": "symlink -> ", "nth": n, "do": others(w, path, kind)}])
            check(w.diff() == [path], "%s: changed %r" % (what, w.diff()))
            now = os.readlink(path) if kind == "link" else os.path.isfile(path) if kind == "file" else not os.path.lexists(path)
            check(now == (w.w + "/elsewhere/mine" if kind == "link" else True), what + ": on changed it")
            check(code == 1 and w.record() is None, "%s: exit %d, or a record left" % (what, code)); said(text, repr(path)[1:-1])
            check(w.run("off")[0] == 0 and w.diff() == [path], what + ": off changed something")
            relink(path, w.links.get(path))
    for kind in ("link", "file"):  # between planning and changing: at the name of the new mod, as the record is saved
        w = World(); code, _ = w.run("on", acts=[{"on": "-> app home/backups/preview/links.json", "nth": 1, "do": others(w, w.newmod, kind)}])
        check(w.diff() == [w.newmod] and code == 1, "a new mod's name taken by a %s: %r" % (kind, w.diff()))
def test_changed_just_before_off_changes_it():
    w = World(); w.run("on"); w.run("off"); order = swaps(w)
    check({p for _, p in order} == set(w.links), "off's changes: %r" % order)
    cases = [("symlink -> ", n, p, k) for n, p in order for k in ("link", "file", "gone")] + [("sleep 6", 1, w.newmod, k) for k in ("link", "file")]
    for on, n, path, kind in cases:
        what = "%r turned into %s" % (path, kind); record = w.on()
        code, text = w.run("off", acts=[{"on": on, "nth": n, "do": others(w, path, kind)}])
        w.left(code, text, "off: " + what, [path]); check(w.record() == record, what + ": off changed the record")
        relink(path, w.target(path)); w.off_twice(what)
def changed_while_on(part):
    """`off` leaves what changed alone, names it, keeps the record as it is, and finishes once that's sorted out."""
    w = World()
    for path in (list(w.links) + [w.newmod])[part::3]:
        for to in ("link", "file", "gone", w.repo + "/mods/foo", w.wt2 + "/mods/foo"):
            record = w.on(); what = "%r changed to %r" % (path, to)
            relink(path, {"link": w.w + "/elsewhere/mine", "file": None, "gone": None}.get(to, to))
            if to == "file": put(path, "mine")
            now = w.snap().get(path)
            for n in (1, 2):
                code, text = w.run("off")
                if path == w.newmod and to == "gone": check(code == 0, what + ": " + text); w.back(what); continue
                w.left(code, text, what, [path]); check(w.record() == record and w.snap().get(path) == now, what + ": off changed it, or the record")
            relink(path, None if path == w.newmod and to == "gone" else w.target(path)); w.off_twice(what)
for n in range(3): globals()["test_changed_while_the_preview_is_on_%d" % (n + 1)] = lambda part=n: changed_while_on(part)
def test_changed_while_on_fails_or_put_back_by_hand():
    w = World()
    for path in w.links:  # already back, by hand
        w.on(); os.unlink(path); os.symlink(w.links[path], path); w.off_twice("%r already back" % path)
    w = World()  # changed while `on` runs, which then fails
    for path in list(w.links) + [w.newmod]:
        code, text = w.run("on", acts=[FINAL, {"on": "sleep 6", "nth": 1, "do": others(w, path, "link")}])
        w.left(code, text, "%r changed during on" % path, [path]); said(text, "scripts/preview.sh off")
        os.unlink(path); os.symlink(w.target(path), path); w.off_twice("%r changed during on" % path)
def test_off_with_herdr_in_any_state():
    UNREACHED = "Couldn't reach Herdr, so it wasn't reloaded. Restart it if it's open."
    w = World()
    for what, state, how in [("missing", {}, {"bin": "bin without herdr-app"}), ("status fails", {}, {"acts": [{"on": "status", "do": ["fail"]}]})] \
            + [("status " + raw[:60], {"raw": raw}, {}) for raw in BAD_STATUS]:
        w.herdr(); w.on(); w.herdr(**state)
        code, text = w.run("off", **how); check(code == 0, "%s: exit %d: %s" % (what, code, text)); w.back(what); said(text, UNREACHED)
        check(not ran(w, "herdr-app to"), what + ": it reloaded"); w.off_twice(what)
    for state in ({"layout": "main"}, {"errors": ["boom"]}, {"layout": None}):
        w.herdr(); w.on(); w.herdr(**state)
        code, text = w.run("off"); check(code == 0, "%r: %s" % (state, text)); w.back(repr(state)); check(len(ran(w, "herdr-app to")) == 4, "%r: no reload" % state)
    for state in ({"overlays": ["x"]}, {"floats": {"a": 1}}, {"overlays": ["x"], "layout": "main", "errors": ["boom"]}):
        w.herdr(); w.on(); on, backups = w.snap(), w.snap(w.bk); w.herdr(**state)
        code, text = w.run("off"); check(code == 1 and not w.diff(on) and w.snap(w.bk) == backups, "off with %r changed something" % state)
        check(not ran(w, "herdr-app to"), "it reloaded"); said(text, "lose", "quit Herdr", "scripts/preview.sh off"); w.herdr(); w.off_twice(repr(state))
def test_off_when_a_reload_fails():
    """The links stay back, it says so and what to do next, and it exits with 1, not Herdr's 7."""
    for to in ("to main", "to emergence"):
        for n in (1, 2):
            w = World(); w.on(); what = "switch %d %s failed" % (n, to)
            code, text = w.run("off", acts=[{"on": to, "nth": n, "do": ["fail"]}])
            check(code == 1, "%s: exit %d" % (what, code)); said(text, to, "estart")
            if n == 1: w.left(code, text, what, [w.newmod])
            else: w.back(what)
            if n == 2 and to == "to emergence": said(text, "the main layout")
            w.off_twice(what)
    for after, words in (([{}, {"errors": ["boom"]}], ["boom"]), ([{}, {"layout": "main"}], ["the main layout", "estart"])):
        w = World(); w.on(); w.herdr(after=after)
        code, text = w.run("off"); check(code == 1, "exit %d" % code); w.back(repr(after)); said(text, *words)
def bad_records(w):
    """Each kind of malformed record, made from a real one (all of them still name links that `off` would change)."""
    good = json.loads(w.record()); first, mod = good["links"][0], good["added"][0]
    def links(*e): return {**good, "links": list(e)}
    for p in (w.w + "/victim", w.app + "/mods/../../victim", w.app + "/backups/victim", w.app + "/mods/own/victim", w.app + "//mods/victim", w.app + "/mods//victim",
              w.app + "/victim", w.app + "/mods", w.app + "/mods/", w.app + "/mods/.", w.app + "/mods/..", "victim", "mods/victim", w.app + "/out/victim"):
        yield "a link at %r" % p, {**good, "links": good["links"] + [{"path": p, "orig": "/orig", "target": "/target"}]}
        yield "a mod at %r" % p, {**good, "added": [{"path": p, "target": "/target"}]}
    yield from (("not JSON", b"not json"), ("empty", b""), ("cut short", w.record()[:-20]), ("not UTF-8", b'{"\xff": 1}'), ("too deep", b"[" * 100000))
    yield from (("type %r" % v, v) for v in ({}, [], None, "x", 1, [good]))
    yield from (("links %r" % v, {**good, "links": v}) for v in ({}, None, "x", [1], [None], ["x"], [[]]))
    yield from (("added %r" % v, {**good, "added": v}) for v in ({}, None, "x", [1], [None]))
    yield "both are objects", {**good, "links": {}, "added": {}}
    yield from (("without " + k, {a: b for a, b in good.items() if a != k}) for k in good)
    yield from (("copy %r" % v, {**good, "copy": v}) for v in (None, 1, "true")); yield "another field", {**good, "more": 1}
    for k in first:
        yield "a link without " + k, links(*good["links"][1:], {a: b for a, b in first.items() if a != k})
        yield from (("a link's %s is %r" % (k, v), links(*good["links"][1:], {**first, k: v})) for v in (None, 1, "", [], "a\0b", "\ud800"))
    for k in mod: yield "a mod without " + k, {**good, "added": [{a: b for a, b in mod.items() if a != k}]}
    yield from (("a link with another field", links({**first, "more": "x"})), ("a link twice", links(first, first)),
                ("a mod with another field", {**good, "added": [{**mod, "orig": "x"}]}), ("a mod twice", {**good, "added": [mod, mod]}),
                ("a mod that's also a link", {**good, "added": [{"path": first["path"], "target": first["target"]}]}),
                ("a mod in layouts", {**good, "added": [{"path": w.app + "/layouts/emergence.json", "target": w.copy}], "links": []}))
def malformed(**env):
    w = World(); good = w.on()
    for p in ("/victim", "/app home/victim", "/app home/mods/own/victim", "/elsewhere/victim", "/app home/backups/victim"): os.symlink("/target", w.w + p)
    os.symlink(w.w + "/elsewhere", w.app + "/out"); before = w.snap()
    for what, data in bad_records(w):
        with open(w.rec, "wb") as f: f.write(data if isinstance(data, bytes) else json.dumps(data).encode())
        backups = w.snap(w.app + "/backups"); code, text = w.run("off", **env)
        check(not w.diff(before) and w.snap(w.app + "/backups") == backups, what + ": something changed: %r" % w.diff(before))
        check(code == 1 and not w.points, "%s: exit %d, %r" % (what, code, w.points)); said(text, "malformed")
        with open(w.rec, "wb") as f: f.write(good)
    out = w.w + "/elsewhere/mods"; os.rename(w.app + "/mods", out); os.symlink(out, w.app + "/mods"); before, r = w.snap(), json.loads(good)
    there = {**r, **{k: [{**e, "path": e["path"].replace(w.app + "/mods/", out + "/")} for e in r[k]] for k in ("links", "added")}}
    for data in (json.dumps(there).encode(), good):  # the paths where the folder leads now, then the paths through its link
        with open(w.rec, "wb") as f: f.write(data)
        code, text = w.run("off", **env); check(not w.diff(before) and w.record() == data, "followed a mods folder that leads outside")
        check(code == 1, "exit %d with a mods folder that leads outside" % code); said(text, "malformed")
    os.unlink(w.app + "/mods"); os.rename(out, w.app + "/mods"); check(w.run("off", **env)[0] == 0 and w.record() is None, "off after the good record is back")
def test_malformed_records(): malformed()
def test_malformed_records_with_PYTHONOPTIMIZE(): malformed(PYTHONOPTIMIZE="1")
def test_the_record_is_on_the_disk_first():
    w = World(); w.on(); p = w.points
    saved = next(i for i, s in enumerate(p) if s.startswith("replace ") and s.endswith("-> app home/backups/preview/links.json"))
    temp = p[saved].split(" ")[1:]; temp = " ".join(temp).split(" -> ")[0]
    made = max((i for i in range(saved) if p[i] == "create " + temp), default=None)
    check(made is not None and any("sync " + temp in s for s in p[made:saved]), "the record isn't synced before its rename: %r" % p)
    first = next(i for i, s in enumerate(p) if i > saved and re.search("(-> app home/(mods|layouts|themes)/|/.git/preview/emergence)", s))
    check(not [s for s in p[:saved] if re.search("-> app home/(mods|layouts|themes)/", s)], "a link changed before the record was saved")
    for d in ("app home/backups/preview", "app home/backups", "app home"):
        check(any(s in ("fullsync " + d, "fsync " + d) for s in p[saved:first]), "%s isn't synced before anything changes: %r" % (d, p))
    if sys.platform == "darwin": check(not ran(w, "fsync "), "fsync was used where F_FULLFSYNC works")
    w.off_twice("sync")
    w = World(); check(w.run("on", acts=[{"on": "fullsync ", "do": ["fail"]}])[0] == 0, "a disk without F_FULLFSYNC isn't handled")
    check(ran(w, "fsync "), "no fsync without F_FULLFSYNC"); w.off_twice("fsync")
def test_record_names_already_taken():
    w = World(); record = w.on()
    put(w.bk + "/links.1.json", "theirs"); os.symlink("/nonexistent/x", w.bk + "/links.2.json"); os.mkdir(w.bk + "/links.3.json")
    code, text = w.run("off"); check(code == 0, text); w.back("names taken")
    with open(w.bk + "/links.1.json") as f: check(f.read() == "theirs", "a file was replaced")
    check(os.readlink(w.bk + "/links.2.json") == "/nonexistent/x" and os.listdir(w.bk + "/links.3.json") == [], "a link or folder was replaced")
    with open(w.bk + "/links.4.json", "rb") as f: check(f.read() == record, "the kept record isn't the full one")
def test_only_one_run_at_a_time():
    for mode, at in (("on", "-> app home/backups/preview/links.json"), ("on", "sleep 6"), ("off", "sleep 6")):
        for second, where in (("on", "wt2"), ("off", "wt1"), ("off", "repo")):
            w = World()
            if mode == "off": w.on()
            def during(r):
                before, backups = w.snap(), w.snap(w.bk)
                code, text = w.run(second, where=getattr(w, where), control="control 2")
                check(not w.diff(before) and w.snap(w.bk) == backups, "a second run, %s during %s, changed something" % (second, mode))
                check(code == 1, "a second run, %s during %s: exit %d: %s" % (second, mode, code, text)); said(text, "already running")
            code, text = w.run(mode, acts=[{"on": at, "nth": 1, "do": ["pause"]}], during=during); check(code == 0, text)
            if mode == "on": w.is_on()
            w.off_twice("two runs")
def test_no_other_program_runs():
    """If bash can't pass on the program, python3 never starts, even with a PY in the environment: the only one the guard allows
    would make a file in the working folder. A failing redirect, added to the copy's `read`, does that in any version of bash."""
    w = World(); script, start = w.wt1 + "/scripts/preview.sh", "-d '' PY <<'PY'\n"; good = read(script).decode()
    check(good.count(start) == 1, "the script's `read` isn't the one this test changes")
    for mode in ("on", "off"):
        if mode == "off": put(script, good); w.on()
        put(script, good.replace(start, "-d '' PY </dev/null/none <<'PY'\n")); before, home = w.snap(), w.snap(w.app)
        for env in ({}, {"PY": 'open("ran", "w")'}):
            code, text = w.run(mode, **env); what = "%s with %r" % (mode, env)
            check(not w.diff(before) and w.snap(w.app) == home, "%s: something changed: %r" % (what, w.diff(before)))
            check(code == 1 and "flags" not in os.listdir(w.w + "/control"), "%s: exit %d, or python3 ran" % (what, code))
            said(text, "Nothing was changed")
    put(script, good); w.off_twice("no other program")
def test_off_from_anywhere_and_without_git():
    w = World()
    for where in (w.repo, w.wt2): w.on(); check(w.run("off", where=where)[0] == 0, "off elsewhere"); w.back("off elsewhere")
    w.on(); put(w.w + "/control/no-git")
    code, text = w.run("off"); w.left(code, text, "off without git", [w.copy]); os.unlink(w.w + "/control/no-git"); w.off_twice("off without git")
    w.on(); os.makedirs(w.w + "/elsewhere/clone"); git(w.w + "/elsewhere/clone", "init", "-q")
    shutil.copytree(w.repo + "/scripts", w.w + "/elsewhere/clone/scripts"); w.before = {**w.before, **{k: v for k, v in w.snap().items() if "/clone" in k}}
    code, text = w.run("off", where=w.w + "/elsewhere/clone"); w.left(code, text, "off from another clone", [w.copy]); w.off_twice("off from another clone")
    w.on(); check(read(w.w + "/control/flags") == b"-IB", "python3 could take its modules from the folder it's run in, or write cache files")
    w.off_twice("flags")
    check(w.run("sideways")[0] == 1 and not w.points, "an unknown option did something"); w.back("an unknown option")

TESTS = {n[5:]: f for n, f in list(globals().items()) if n.startswith("test_")}
only, failed = [s for s in os.environ.get("PREVIEW_ONLY", "").split(",") if s], 0
def attempt(name):
    start = time.time()
    try: TESTS[name](); return "ok    %s (%d s)" % (name, time.time() - start)
    except Failed as e: return "FAIL  %s: %s" % (name, str(e)[:1500])
    except Exception: return "FAIL  %s: %s" % (name, traceback.format_exc()[-1500:])
with concurrent.futures.ThreadPoolExecutor(8) as pool:
    try:
        for done in concurrent.futures.as_completed([pool.submit(attempt, n) for n in TESTS if not only or any(s in n for s in only)]):
            print(done.result(), flush=True); failed += done.result().startswith("FAIL")
    except BaseException: pool.shutdown(wait=False, cancel_futures=True); raise  # Ctrl-C: the tests that haven't started never do
if failed: sys.exit("%d preview tests failed" % failed)
print("preview tests passed")
PY
