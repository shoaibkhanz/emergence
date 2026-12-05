#!/usr/bin/env bash
# Emergence installer. One command, from anywhere (run it again to update):
#   curl -fsSL https://raw.githubusercontent.com/shoaibkhanz/emergence/main/install.sh | bash
# Clones (or pulls) the repo into ~/code/emergence (EMERGENCE_DIR moves it), links every mod and layout into the
# Herdr app home, merges keys.json and programs.json (omp's icon), checks each mod and switches to the `emergence` layout.
# Safe to rerun. Never replaces a key you set. A mod folder or layout with one of its names that isn't its link (an
# old copy, a link into another clone) is moved aside to <home>/replaced/, so no old copy keeps running.
set -euo pipefail
shopt -s nullglob
for need in git python3; do command -v "$need" >/dev/null || { echo "error: Emergence needs $need" >&2; exit 1; }; done

# Piped, or run outside a clone: get the clone first, then run its own copy of this script.
src="${BASH_SOURCE[0]:-}"
if [ -z "$src" ] || [ ! -f "$(dirname "$src")/layouts/emergence.json" ]; then
  dir="${EMERGENCE_DIR:-$HOME/code/emergence}"
  # Fast-forward. Herdr rewrites the linked layout in place (a removed slot, its own key order), which blocks a new
  # one: then its copy goes to <home>/replaced/ and comes back if the update can't happen after all. The Update chip
  # (mods/tabs-plus/main.js UPDATE) does the same; this is the way out for a chip from before it did.
  pull() {
    local kept="" to
    git -C "$dir" fetch --quiet && to="$(git -C "$dir" rev-parse --verify --quiet '@{u}')" || return 1
    if ! git -C "$dir" diff --quiet HEAD "$to" -- layouts && ! git -C "$dir" diff --quiet HEAD -- layouts; then
      kept="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/replaced/layouts.$(date +%Y%m%d-%H%M%S)-$$"
      mkdir -p "$kept" && cp "$dir"/layouts/*.json "$kept/" && git -C "$dir" checkout --quiet HEAD -- layouts || return 1
    fi
    if git -C "$dir" merge --ff-only --quiet "$to"; then
      [ -z "$kept" ] || echo "kept    the layout as Herdr had rewritten it, in $kept/"
    else
      [ -z "$kept" ] || { cp "$kept"/*.json "$dir/layouts/" && rm -r "$kept"; }
      return 1
    fi
  }
  if [ ! -d "$dir/.git" ]; then git clone --quiet https://github.com/shoaibkhanz/emergence "$dir"
  elif ! pull; then
    echo "error: $dir can't take the update (changes or commits of its own?). Move it aside and run this again." >&2; exit 1
  fi
  exec bash "$dir/install.sh"
fi
repo="$(cd "$(dirname "$src")" && pwd -P)" # the real path, as the Update chip finds it: one spelling, so no relinking
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mkdir -p "$home/mods" "$home/layouts" "$home/themes" # a home Herdr hasn't made yet

link() { # link <repo path> <home path> <label>
  if [ -L "$2" ] && [ "$(readlink "$2")" = "$1" ]; then echo "ok      $3"; return; fi
  if [ -e "$2" ] || [ -L "$2" ]; then
    mkdir -p "$home/replaced"
    mv "$2" "$home/replaced/$(basename "$2").$(date +%Y%m%d-%H%M%S)"
    echo "moved   $3 aside (not this clone's link; kept in $home/replaced/)"
  fi
  ln -s "$1" "$2" && echo "linked  $3"
}
for dir in "$repo"/mods/*/; do
  name="$(basename "$dir")"; link "${dir%/}" "$home/mods/$name" "mods/$name"
done
for file in "$repo"/layouts/*.json; do
  name="$(basename "$file")"; link "$file" "$home/layouts/$name" "layouts/$name"
done
offer() { # offer <repo path> <person's path> <label>: linked, unless something of theirs has the name
  if [ -L "$2" ] && [ "$(readlink "$2")" = "$1" ]; then echo "ok      $3"
  elif [ -e "$2" ] || [ -L "$2" ]; then echo "kept    $3 (yours, not this clone's)"
  else ln -s "$1" "$2" && echo "linked  $3"; fi
}
# Themes are only offered: Herdr lists them in its settings, and the layout sets none, so the person's stays.
for file in "$repo"/themes/*.json; do
  [ -e "$file" ] || continue
  name="$(basename "$file")"; offer "$file" "$home/themes/$name" "themes/$name"
done
# Agent skills (skills/*: how an agent works with Herdr, e.g. herdr-orchestrate) go where Claude Code finds them, and
# where Codex, pi and others do (~/.agents/skills), when those exist. A skill of the same name that isn't this clone's
# link is the person's: left alone. So is a skills folder inside a git repo (their dotfiles): nothing is added there.
# Names listed in <home>/emergence-skip, one per line, aren't linked, and our link to one goes.
skip="$home/emergence-skip"
claude_skills="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}"; agents_skills="${AGENTS_SKILLS_DIR:-$HOME/.agents/skills}"
skill_dirs=()
{ [ -n "${CLAUDE_SKILLS_DIR:-}" ] || [ -d "$HOME/.claude" ]; } && skill_dirs+=("$claude_skills")
{ [ -n "${AGENTS_SKILLS_DIR:-}" ] || [ -d "$HOME/.agents" ]; } && skill_dirs+=("$agents_skills")
for skills in ${skill_dirs[@]+"${skill_dirs[@]}"}; do # bash 3.2: an empty array is unbound under set -u
  probe="$skills"; [ -d "$probe" ] || probe="$(dirname "$skills")" # checked before anything is made there
  if git -C "$probe" rev-parse --show-toplevel >/dev/null 2>&1; then echo "skipped $skills (in a git repo: yours to manage)"; continue; fi
  mkdir -p "$skills"
  for dir in "$repo"/skills/*/; do
    name="$(basename "$dir")"
    if [ -f "$skip" ] && grep -qxF "$name" "$skip"; then
      [ "$(readlink "$skills/$name")" = "${dir%/}" ] && rm "$skills/$name" && echo "removed $skills/$name (in emergence-skip)"
      continue
    fi
    offer "${dir%/}" "$skills/$name" "skills/$name"
  done
done
# Our links to files this repo no longer has (a renamed mod, layout, theme or skill) go.
for l in "$home"/mods/* "$home"/layouts/* "$home"/themes/* "$claude_skills"/* "$agents_skills"/*; do
  if [ -L "$l" ] && [ ! -e "$l" ]; then case "$(readlink "$l")" in "$repo"/*) rm "$l" && echo "removed $(basename "$l") (no longer in the repo)";; esac; fi
done

python3 - "$repo" "$home" <<'PY'
import json, sys, os
# Keys we used to add, as (section, key, action): each goes while it still holds that action, but only once the
# action's key in ours is in their file or free to add, so no action is left without a key. A layout key isn't
# free while a global binding holds that key for something else (it would shadow it in the layout), except the
# Herdr default the layout key exists to replace (SHADOWS).
SHADOWS = {"cmd-b": "layout.toggle:sidebar", "cmd-shift-/": "app.help"}  # ⌘/ still opens Herdr's keys
RETIRED = {"keys.json": [("global", k, "tabs-plus." + a) for k, a in (
    ("cmd-shift-g", "graph"), ("cmd-shift-u", "prs"), ("cmd-shift-m", "usage"),  # before ⌘⇧A, ⌘⇧R, ⌘⇧U
    ("cmd-shift-a", "graph"), ("cmd-shift-r", "prs"), ("cmd-shift-k", "skills"),  # global until they moved to layout:emergence
    ("cmd-shift-u", "usage"), ("cmd-shift-j", "attention"), ("cmd-shift-o", "worktrees"))]
    + [("layout:emergence", "cmd-shift-j", "tabs-plus.attention")]  # ⌘⇧J -> ⌘⇧I: Homerow's scroll mode holds ⌘⇧J
    + [("layout:emergence", "cmd-alt-b", "tabs-plus.thinner")]  # the sidebar's narrow sizes went: it's open or hidden
    + [("layout:emergence", "cmd-shift-g", "tabs-plus.changes")]  # Herdr's Changes left the layout: ⌘⇧G opens Git's Changes
    + [("mod:inbox", "ctrl-j", "ports.focus")]  # Side chats sat between the inbox and Ports for a while
    + [("mod:inbox", "ctrl-j", "side-chats.down"), ("mod:ports", "ctrl-k", "side-chats.up"),  # then moved after Ports
       ("mod:side-chats", "ctrl-k", "inbox.focus"), ("mod:side-chats", "ctrl-j", "ports.focus")]}
for name in ("keys.json", "programs.json"):
    ours = json.load(open(os.path.join(sys.argv[1], name)))
    path = os.path.realpath(os.path.join(sys.argv[2], name))  # may be a dotfiles symlink: write through it
    try:
        theirs = json.load(open(path)) if os.path.exists(path) else {}
    except ValueError as e:
        sys.exit(f"error: {path} isn't valid JSON ({e}). Fix it and run this again.")
    changed = False
    retired = RETIRED.get(name, [])
    def free(section, key, value):
        held = theirs.get("global", {}).get(key) if section.startswith("layout:") else None
        return theirs.get(section, {}).get(key, value) == value and held in (None, value, SHADOWS.get(key))
    # Again until nothing goes: one going can free another's new key (old ⌘⇧U -> prs holds usage's). An action ours no
    # longer binds anywhere goes at once: there's no key of ours to wait for.
    bound = {v2 for e in ours.values() for v2 in e.values() if isinstance(v2, str)}  # programs.json values are objects
    while gone := [(s, k, v) for s, k, v in retired if theirs.get(s, {}).get(k) == v and ours.get(s, {}).get(k) != v
                   and (v not in bound or any(free(s2, k2, v) for s2, e in ours.items() for k2, v2 in e.items() if v2 == v))]:
        for section, key, value in gone:
            del theirs[section][key]; changed = True
            print(f"removed {section} {key} -> {value}")
    for section, entries in ours.items():
        current = theirs.setdefault(section, {})
        for key, value in entries.items():
            where = f"{section} {key}" if name == "keys.json" else f"{name} {key}"
            if current.get(key) == value:
                continue
            if free(section, key, value):
                current[key] = value; changed = True
                print(f"added   {where}" + (f" -> {value}" if name == "keys.json" else ""))
            else:
                why = f"already set to {current[key]}" if key in current else f"global {key} stays {theirs['global'][key]}"
                print(f"skip    {where} ({why})", file=sys.stderr)
    if changed:
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(theirs, f, indent=2); f.write("\n")
        os.replace(tmp, path)
PY

if [ -z "${EMERGENCE_UPDATE:-}" ] && herdr-app status >/dev/null 2>&1; then
  for dir in "$repo"/mods/*/; do herdr-app check "$home/mods/$(basename "$dir")"; done
  # Switching to the shown layout is a no-op, and a pull into the clone isn't a save Herdr sees (the mods are links),
  # so an emergence already showing goes via main to load the new mod code.
  if [[ "$(herdr-app status)" == *'"layout": "emergence"'* ]]; then herdr-app do layout.switch --name main >/dev/null && sleep 1; fi
  if herdr-app do layout.switch --name emergence >/dev/null; then echo "layout  emergence, reloaded (cmd-shift-l cycles back)"
  else echo "reload  couldn't switch layouts: switch to another layout and back (cmd-shift-l) to load the new mods" >&2; fi
elif [ -z "${EMERGENCE_UPDATE:-}" ]; then echo "next    Herdr isn't running: open it and press cmd-shift-l until the emergence layout shows"
fi
