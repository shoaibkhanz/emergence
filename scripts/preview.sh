#!/usr/bin/env bash
# See a worktree's Emergence in the Herdr running here, then go back. Only links move: no checkout is switched.
#   scripts/preview.sh on    point Herdr's links at this worktree, its layout as a copy wearing themes/emergence.json
#   scripts/preview.sh off   point them back at the main checkout
# Both reload the layout, which closes floating windows. Herdr keeps the layout's sizes itself (layouts/.state), so a
# branch previewed this way shouldn't change a block's id or size. `on` first keeps a copy of the live layout and that
# state in <home>/backups/preview (one copy, replaced by the next `on` from a normal setup), only to look at.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd -P)"
main="$(cd "$(git -C "$here" rev-parse --git-common-dir)/.." && pwd -P)"
app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
copy="$main/.git/preview/emergence.json"
theme="$app/themes/emergence.json"

# The links that are ours: into the main checkout, one of its worktrees, or the copy. Prints "<link> <path in the repo>".
ours() {
  local l to
  for l in "$app"/mods/* "$app"/layouts/*.json; do
    [ -L "$l" ] || continue
    to="$(readlink "$l")"
    case "$to" in
      "$copy") echo "$l layouts/emergence.json" ;;
      "$main"/.claude/worktrees/*/*) to="${to#"$main"/.claude/worktrees/}"; echo "$l ${to#*/}" ;;
      "$main"/*) echo "$l ${to#"$main"/}" ;;
    esac
  done
}
reload() {
  herdr-app do layout.switch --name main >/dev/null; sleep 1.5
  herdr-app do layout.switch --name emergence >/dev/null; sleep 6
  herdr-app status | python3 -c "import json,sys; d=json.load(sys.stdin); print('Herdr:', d['layout'], 'errors', d['errors'])"
}

case "${1:-}" in
  on)
    [ "$here" != "$main" ] || { echo "preview: run this from a worktree, not the main checkout" >&2; exit 2; }
    if [ -e "$theme" ] || [ -L "$theme" ]; then
      case "$(readlink "$theme" || true)" in "$main"/.claude/worktrees/*/themes/emergence.json) ;; *) echo "preview: $theme is yours; not touching it" >&2; exit 2 ;; esac
    fi
    if [ "$(readlink "$app/layouts/emergence.json")" = "$main/layouts/emergence.json" ]; then
      mkdir -p "$app/backups/preview"
      cp -p "$main/layouts/emergence.json" "$app/backups/preview/emergence.json"
      cp -p "$app/layouts/.state/emergence.json" "$app/backups/preview/emergence.state.json"
    fi
    mkdir -p "$(dirname "$copy")" "$app/themes"
    python3 - "$here/layouts/emergence.json" "$copy" <<'PY'
import json, os, sys
d = json.load(open(sys.argv[1]))
with open(sys.argv[2] + ".tmp", "w") as f:
    f.write(json.dumps({**d, "theme": "emergence"}, indent=2, ensure_ascii=False) + "\n")
os.replace(sys.argv[2] + ".tmp", sys.argv[2])
PY
    ln -sfn "$here/themes/emergence.json" "$theme"
    ours | while read -r link path; do
      if [ "$path" = layouts/emergence.json ]; then ln -sfn "$copy" "$link"
      elif [ -e "$here/$path" ]; then ln -sfn "$here/$path" "$link"; fi
    done
    echo "preview: on, $(git -C "$here" log --oneline -1)" ;;
  off)
    ours | while read -r link path; do
      if [ -e "$main/$path" ]; then ln -sfn "$main/$path" "$link"; else rm "$link"; fi
    done
    case "$(readlink "$theme" || true)" in "$main"/.claude/worktrees/*/themes/emergence.json) rm "$theme" ;; esac
    echo "preview: off, $(git -C "$main" log --oneline -1)" ;;
  *) echo "usage: scripts/preview.sh on|off" >&2; exit 2 ;;
esac
reload
