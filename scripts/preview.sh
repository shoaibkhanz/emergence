#!/usr/bin/env bash
# See a worktree's Emergence in the Herdr running here, then go back. Only links move: no checkout is switched.
#   scripts/preview.sh on    from a worktree: point the home's links into this repo at the worktree instead (its layout as
#                            a copy with the live layout's own theme, or none), and link the worktree's new mods
#   scripts/preview.sh off   from any checkout: put every link back exactly as it was, and remove the new mods' links
# There's one preview at a time. `on` first saves each link's exact text in <home>/backups/preview/links.json, and needs
# Herdr on `emergence` with no errors, overlays or floating windows. If it fails or is stopped, it puts everything back.
# `off` works whatever Herdr's state, unless overlays or floating windows are open. It leaves a link that has changed
# since `on` alone, names it, and keeps the record as it is: sort the link out and run `off` again, which is always safe.
# Once everything is back, the record is kept as links.<number>.json. Both reload the layout, if Herdr can be reached.
# That folder also keeps the live layout and its state, only to look at, and previous.json: the layout copy an earlier
# preview left, which `off` puts back. Your theme is never set or touched. Any failure exits with 1.
# Use this version for both `on` and `off`: an older script's `off` can delete the theme link. Preview in one Herdr home at a
# time for each clone. Layout changes made during a preview are lost when it's turned off.
case "${1:-}" in on|off) ;; *) echo "usage: scripts/preview.sh on|off" >&2; exit 1 ;; esac
command -v python3 >/dev/null || { echo "preview: python3 isn't installed. Nothing was changed." >&2; exit 1; }

unset -v PY  # so that nothing from the environment can run instead, if bash can't read the program below (on a full disk, say)
IFS= read -r -d '' PY <<'PY'
import errno, fcntl, itertools, json, os, shlex, signal, subprocess, sys

SUBS, LAYOUT, COPY = ("mods", "layouts", "themes"), "layouts/emergence.json", ".git/preview/emergence.json"
LIMIT = 60  # seconds for one command, so that a stuck one can't stop the links from going back
OFF = "scripts/preview.sh off"
here = os.path.dirname(os.path.dirname(os.path.realpath(sys.argv[1])))
app = os.path.realpath(os.environ.get("HERDR_APP_HOME") or os.environ.get("HOME", "") + "/.config/herdr-app")
BK = app + "/backups/preview"
REC, PREVIOUS, TMP = BK + "/links.json", BK + "/previous.json", BK + "/tmp"  # TMP: private, and Herdr doesn't read it
STOPS = (signal.SIGHUP, signal.SIGINT, signal.SIGTERM)
stops, notes, left = [], [], []  # the signals so far; what to say at the end; what couldn't be put back

class Problem(Exception): pass

def halt():  # signals are only noted as they come (see main), so a change is never cut short: `on` stops here instead
    if stops: raise Problem("it was stopped")
def ignore_signals():  # from here on, for this and every command it runs
    for s in STOPS: signal.signal(s, signal.SIG_IGN)
def command(*cmd):
    try: p = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=LIMIT)
    except FileNotFoundError: raise Problem(cmd[0] + " isn't installed")
    except (OSError, subprocess.SubprocessError) as e: raise Problem("%s didn't work (%s)" % (cmd[0], type(e).__name__))
    if p.returncode: raise Problem(" ".join(cmd) + " failed")
    return p.stdout

# Files and links
def text(path):  # a link's exact text; None if there's nothing there (any other error is raised); False if it's something else
    try: return os.readlink(path)
    except FileNotFoundError: return None
    except OSError as e:
        if e.errno != errno.EINVAL: raise
        return False
def same(a, b):
    try: return a == b or os.path.samefile(a, b)
    except OSError: return False
def drop(path):
    try: os.unlink(path)
    except FileNotFoundError: pass
def private():
    os.makedirs(BK, exist_ok=True)
    if os.path.islink(TMP) or not os.path.isdir(TMP): os.mkdir(TMP, 0o700)
def sync(fd):
    if hasattr(fcntl, "F_FULLFSYNC"):  # macOS: fsync alone doesn't make the drive save its cache
        try: return fcntl.fcntl(fd, fcntl.F_FULLFSYNC)
        except OSError: pass  # this disk can't
    os.fsync(fd)
def sync_folder(path):
    fd = os.open(path, os.O_RDONLY)
    try: sync(fd)
    finally: os.close(fd)
def read(path):
    with open(path, "rb") as f: return f.read()
def parse(data):  # a JSON object, or None
    try: d = json.loads(data.decode())
    except (ValueError, RecursionError): return None
    return d if type(d) is dict else None
def save(path, data, temp):  # all of it or none of it, and on the disk
    drop(temp)
    try:
        with open(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644), "wb") as f:
            f.write(data); f.flush(); sync(f.fileno())
        os.replace(temp, path)
    finally: drop(temp)
    sync_folder(os.path.dirname(path))
def change(path, old, new):
    """The only way a link changes: from its old text to the new one, where None is no link."""
    if old is None: return os.symlink(new, path)  # this can't replace anything
    if new is not None:
        private(); drop(TMP + "/link"); os.symlink(new, TMP + "/link")
    now = text(path)
    if now != old: raise Problem("it's gone" if now is None else "it's not a link any more" if now is False else "it leads to %r now" % now)
    # If something else changes it between that check and the next line, that change is lost. No call does both at
    # once, so the gap can't be closed, only kept this small.
    if new is None: os.unlink(path)
    else: os.replace(TMP + "/link", path)

# The record: {"links": [{path, orig, target}], "added": [{path, target}], "copy": whether previous.json is to go back}
def folders():  # the home's real mods, layouts and themes folders, but only those really inside it
    real = {s: os.path.realpath(app + "/" + s) for s in SUBS}
    return {s: d for s, d in real.items() if d.startswith(app + "/")}
def valid(r):
    where = folders()
    def entry(e, keys, subs):
        if type(e) is not dict or set(e) != set(keys): return False
        if not all(type(v) is str and v and b"\0" not in os.fsencode(v) for v in e.values()): return False
        folder, name = os.path.split(e["path"])
        return name not in ("", ".", "..") and folder in [where.get(s) for s in subs] and e["path"] == folder + "/" + name
    if set(r) != {"links", "added", "copy"} or [type(r[k]) for k in ("links", "added", "copy")] != [list, list, bool]: return False
    if not all(entry(e, ("path", "orig", "target"), SUBS) for e in r["links"]): return False
    if not all(entry(e, ("path", "target"), ("mods",)) for e in r["added"]): return False
    paths = [e["path"] for e in r["links"] + r["added"]]
    return len(set(paths)) == len(paths)
def load():
    try:
        r = parse(read(REC))
        if r and valid(r): return r
    except (OSError, ValueError): pass  # ValueError: text that can't be a path
    raise Problem("%r is malformed, or names a path that isn't directly in %r's own mods, layouts or themes. Nothing was changed." % (REC, app))
def retire(r):  # the whole record gets a new name, once what's back is on the disk. A hard link can't replace anything
    for d in {os.path.dirname(e["path"]) for e in r["links"] + r["added"]}:
        if os.path.isdir(d): sync_folder(d)
    for n in itertools.count(1):
        try: os.link(REC, "%s/links.%d.json" % (BK, n)); break
        except FileExistsError: pass
    sync_folder(BK); os.unlink(REC); sync_folder(BK)

# Herdr
def status():
    s = parse(command("herdr-app", "status"))
    if s is None or "layout" not in s or [type(s.get(k)) for k in ("errors", "overlays", "floats")] != [list, list, dict]:
        raise Problem("herdr-app status isn't what this expects")
    return s
def unready(s):
    return ["it's on the %s layout, not emergence" % s["layout"]] * (s["layout"] != "emergence") + ["it has errors: " + json.dumps(s["errors"])] * bool(s["errors"])
def reload():
    """Reloads the layout and checks it, whatever fails. Returns whether it reloaded, and everything that's wrong."""
    wrong = []
    for what, *cmd in (("switching to main", "herdr-app", "do", "layout.switch", "--name", "main"), ("waiting", "sleep", "1.5"),
                       ("switching to emergence", "herdr-app", "do", "layout.switch", "--name", "emergence"), ("waiting", "sleep", "6")):
        try: command(*cmd)
        except Problem as e: wrong.append("%s failed (%s)" % (what, e))
    reloaded = not wrong
    try: wrong += unready(status())
    except Problem as e: wrong.append(str(e))
    return reloaded, wrong

# Planning: none of this changes anything
def checkouts():  # the main one first
    out = os.fsdecode(command("git", "-C", here, "worktree", "list", "--porcelain", "-z"))
    found = [line[len("worktree "):] for line in out.split("\0") if line.startswith("worktree ")]
    if not any(same(c, here) for c in found) or not os.path.isdir(found[0] + "/.git"): raise Problem("git doesn't list %r as a checkout" % here)
    return found
def place(link, to, roots):  # the path that a link leads to inside its checkout, or None if it isn't in one
    at, name = os.path.split(os.path.join(os.path.realpath(os.path.dirname(link)), to.rstrip("/")))
    at, inside = os.path.realpath(at), name
    while name not in ("", ".", ".."):
        if any(same(at, r) for r in roots): return inside
        at, name = os.path.split(at); inside = name + "/" + inside
    return None
def plan(roots):
    where, links, added, skipped = folders(), [], [], []
    for sub in SUBS:
        d, shown = where.get(sub), set()
        if d is None or not os.path.isdir(d):
            skipped.append("%r: it's missing, or not really inside the home" % (app + "/" + sub)); continue
        for path in [d + "/" + n for n in sorted(os.listdir(d))]:
            old = text(path); to = place(path, old, roots) if old else None
            if to is None: continue
            if not os.path.exists(here + "/" + to): skipped.append("%r: the worktree doesn't have %r" % (path, to)); continue
            new = roots[0] + "/" + COPY if to == LAYOUT else here + "/" + to
            if to == sub + "/" + os.path.basename(path): shown.add(path)
            if new != old: links.append({"path": path, "orig": old, "target": new})
        for n in sorted(os.listdir(here + "/" + sub)) if os.path.isdir(here + "/" + sub) else []:
            path, source = d + "/" + n, here + "/" + sub + "/" + n
            if path in shown or not (os.path.isfile(source + "/mod.json") if sub == "mods" else n.endswith(".json")): continue
            if sub == "mods" and text(path) is None: added.append({"path": path, "target": source})
            else: skipped.append("%r: it isn't a link into this repo's %s/%s, so it's left alone" % (path, sub, n))
    return {"links": links, "added": added, "copy": False}, skipped
def layout_copy():  # the worktree's layout, with the live one's own theme, or none
    new, live = parse(read(here + "/" + LAYOUT)), parse(read(app + "/" + LAYOUT))
    if new is None or live is None: raise Problem("the worktree's layout or the live one isn't a JSON object. Nothing was changed.")
    new.pop("theme", None)
    if "theme" in live: new["theme"] = live["theme"]
    return (json.dumps(new, indent=2, ensure_ascii=False) + "\n").encode()

# Putting things back: each step is tried, whatever happens to the others
def attempt(what, do, *args):
    try: do(*args)
    except Exception as e: left.append("%r: %s" % (what, getattr(e, "strerror", None) or e))
def restore(e):
    if text(e["path"]) != e.get("orig"): change(e["path"], e["target"], e.get("orig"))
def restore_copy(target, r):
    if any(text(e["path"]) == target for e in r["links"]): raise Problem("a link still leads to it")
    copy = checkouts()[0] + "/" + COPY
    if not same(os.path.dirname(copy), os.path.dirname(target)): raise Problem("it's another checkout's: run off from there")
    drop(copy + ".tmp")
    if r["copy"]: save(copy, read(PREVIOUS), copy + ".tmp")
    else: drop(copy)
def restore_copies(r):
    for target in {e["target"] for e in r["links"] if e["target"].endswith("/" + COPY)}: attempt(target, restore_copy, target, r)
def still_needed(e):
    if text(e["path"]) is not None: raise Problem("Herdr couldn't reload, so it may still need what's there")
def clean():  # only our own names. Anything left here is cleaned up by the next run
    try:
        if not os.path.islink(TMP) and os.path.isdir(TMP):
            drop(TMP + "/link"); drop(TMP + "/file"); os.rmdir(TMP)
    except OSError as e: notes.append("couldn't clean up %r (%s)" % (TMP, e.strerror))
def finish(r, wrong):
    if not left and os.path.lexists(REC): attempt(REC, retire, r)
    clean()
    notes.extend("not put back: " + x for x in left)
    if left: notes.append("%r still has the full record. Sort out what's named above (if Herdr can't reload, quit it), then run %s." % (REC, OFF))
    else: notes.append("every link is back")
    if wrong: notes.append("Herdr didn't reload properly: %s. Restart it, or switch to the main layout, then to emergence." % "; ".join(wrong))
    return 1 if left or wrong else 0

def turn_on(r, data, copy, done):
    private()
    for source, kept in ((app + "/" + LAYOUT, "emergence.json"), (app + "/layouts/.state/emergence.json", "emergence.state.json"), (copy, "previous.json")):
        if os.path.exists(source): save(BK + "/" + kept, read(source), TMP + "/file"); r["copy"] = source == copy
    save(REC, (json.dumps(r, indent=2) + "\n").encode(), TMP + "/file")
    for d in (os.path.dirname(BK), app): sync_folder(d)  # the folders above it can be new too
    if data is not None:
        os.makedirs(os.path.dirname(copy), exist_ok=True); save(copy, data, copy + ".tmp")
    for e in r["added"] + r["links"]:  # new mods first, so the layout never needs one that isn't there
        halt()
        try: change(e["path"], e.get("orig"), e["target"])
        except Exception as x: raise Problem("%r: %s" % (e["path"], getattr(x, "strerror", None) or x))
        done.append(e)
    halt()
    wrong = reload()[1]
    if wrong: raise Problem("; ".join(wrong))
    halt()
def on():
    if text(REC) is not None: raise Problem("%r shows that a preview is already on. Run %s first. Nothing was changed." % (REC, OFF))
    roots = checkouts(); main, layout = roots[0], app + "/" + LAYOUT
    if same(here, main): raise Problem("run this from a worktree, not the main checkout. Nothing was changed.")
    if text(layout) and place(layout, text(layout), roots) == COPY:
        raise Problem("an old preview is on, with no record: %r leads to its copy of the layout. Nothing was changed. To end it by hand, run:\n"
                      "  ln -sfn %s %s\nDo the same for each link in mods that leads to a worktree, or remove it if the main checkout doesn't have "
                      "that mod. Remove themes/emergence.json if it leads to a worktree. Then restart Herdr."
                      % (layout, shlex.quote(main + "/" + LAYOUT), shlex.quote(layout)))
    s = status()
    why = unready(s) + ["overlays are open"] * bool(s["overlays"]) + ["floating windows are open"] * bool(s["floats"])
    if why: raise Problem("Herdr isn't ready: %s. Nothing was changed." % "; ".join(why))
    r, skipped = plan(roots)
    notes.extend("not shown from the worktree: " + x for x in skipped)
    if not r["links"] and not r["added"]: raise Problem("there's nothing to preview. Nothing was changed.")
    if not valid(r): raise Problem("the home's folders overlap, so a record wouldn't be safe. Nothing was changed.")
    copy, done = main + "/" + COPY, []
    data = layout_copy() if any(e["target"] == copy for e in r["links"]) else None
    commit = command("git", "-C", here, "log", "-1", "--format=%h %s").decode(errors="replace").strip()
    halt()
    try: turn_on(r, data, copy, done)
    except BaseException as e:
        ignore_signals()
        for x in reversed(done): attempt(x["path"], restore, x)
        if os.path.lexists(REC): restore_copies(r)
        finish(r, reload()[1] if done else [])
        notes.insert(0, "couldn't turn the preview on: %s" % e)
        return 1
    clean()
    notes.append("%s, %s" % ("partly on" if skipped else "on", commit))
    return 0
def off():
    if text(REC) is None: notes.append("there's no record in %r, so there's nothing to put back" % BK); return 0
    r = load()
    try: s = status()
    except Problem: s = None
    halt()
    if s and (s["overlays"] or s["floats"]):
        raise Problem("Herdr has overlays or floating windows open. Close them, or quit Herdr, then run %s again. Nothing was changed." % OFF)
    ignore_signals()
    for e in r["links"]: attempt(e["path"], restore, e)
    restore_copies(r)
    reloaded, wrong = reload() if s else (True, [])
    for e in r["added"]: attempt(e["path"], restore if reloaded else still_needed, e)
    if s and reloaded and r["added"]: wrong = reload()[1]
    if not s: notes.append("Couldn't reach Herdr, so it wasn't reloaded. Restart it if it's open.")
    return finish(r, wrong)

def main():
    for fd in (0, 1, 2):  # if one is closed, the next file opened would get its number, and then our messages
        try: os.fstat(fd)
        except OSError: os.open(os.devnull, os.O_RDWR)
    for s in STOPS: signal.signal(s, lambda *_: stops.append(1))
    signal.signal(signal.SIGPIPE, signal.SIG_IGN)
    try:
        if os.path.isdir(app):  # the lock is on the home's folder itself, so it makes nothing. It goes when this process ends
            try: fcntl.flock(os.open(app, os.O_RDONLY), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError: raise Problem("preview.sh is already running. Nothing was changed.")
        code = on() if sys.argv[2] == "on" else off()
    except Exception as e: code = notes.append(str(e)) or 1
    for note in notes:
        try: os.write(2 if code else 1, ("preview: " + note + "\n").encode(errors="backslashreplace"))
        except OSError: pass  # nobody's reading: that changes nothing
    sys.exit(code)
main()
PY
[ -n "$PY" ] || { echo "preview: bash couldn't read this script's own program (is the disk full?). Nothing was changed." >&2; exit 1; }
exec python3 -IB -c "$PY" "$0" "$1" # -I: no modules from the folder it's run in. -B: no cache files. exec: no bash left to be stopped
