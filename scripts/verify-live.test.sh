#!/usr/bin/env bash
# Checks verify-live.sh's sets of images, one per window size, against a throwaway repo, home and stub herdr-app
# (which draws a window of the size asked). Needs git, python3 and ImageMagick, no Herdr; touches nothing outside its
# temp folder.
#   bash scripts/verify-live.test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
t="$(mktemp -d)"; trap 'rm -rf "${t:?}"' EXIT # its own line: a failed mktemp stops here, before anything is removed
t="$(cd "$t" && pwd -P)"
fail() { echo "FAIL: $*" >&2; [ -f "$t/log" ] && cat "$t/log" >&2; exit 1; }

repo="$t/my repo"; export HERDR_APP_HOME="$t/app home" SCALE=1 T="$t"
# Git here reads only this config: none of the machine's, and no background maintenance.
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$t/gitconfig"; printf '[maintenance]\n auto = false\n[gc]\n auto = 0\n' > "$t/gitconfig"
mkdir -p "$t/bin" "$repo/scripts" "$repo/dev/verify" "$repo/mods/agent-graph" "$HERDR_APP_HOME/mods" "$HERDR_APP_HOME/data"
cp "$here/verify-live.sh" "$repo/scripts/"
ln -s "$repo/mods/agent-graph" "$HERDR_APP_HOME/mods/agent-graph"
git -C "$repo" init -q
git -C "$repo" -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false -c maintenance.auto=false -c gc.auto=0 commit -q --allow-empty -m base
live="$repo/.git/verify/live"

# The stub: a dialog takes the keyboard while it's open, and the window is drawn in $T/color at $T/window's size.
cat > "$t/bin/herdr-app" <<'STUB'
#!/bin/sh
keyboard() { rm -f "$HERDR_APP_HOME"/data/verify-focus-*; : > "$HERDR_APP_HOME/data/verify-focus-1-$1"; }
case "$*" in
  status) echo '{"zoom": 1}' ;;
  "do verify.open-"*) keyboard lost ;;
  "do verify.focus" | "do verify.close") keyboard held ;;
  shot*) [ -f "$T/no-shot" ] || magick -size "$(cat "$T/window")" "xc:$(cat "$T/color")" "$2" ;;
esac
STUB
printf '#!/bin/sh\n' > "$t/bin/sleep" # nothing here needs waiting for
chmod +x "$t/bin/herdr-app" "$t/bin/sleep"
export PATH="$t/bin:$PATH"

window() { echo "$1" > "$t/window"; echo "$2" > "$t/color"; }
run() { code=0; bash "$repo/scripts/verify-live.sh" "$@" > "$t/log" 2>&1 || code=$?; }
passes() { run; [ "$code" = 0 ] && grep -q 'all dialogs passed' "$t/log" || fail "$1"; }
fails() { run; [ "$code" = 1 ] && ! grep -q 'all dialogs passed' "$t/log" && grep -q "$2" "$t/log" || fail "$1"; }
images() { find "$1" -name '*.png' 2>/dev/null | wc -l | tr -d ' '; }
sums() { (cd "$1" && cksum ./*.png); }

# 1. A size with no images isn't a pass; recording it makes one, in its own folder.
window 1200x800 '#101010'
fails "a window size with no images passed" 'no image for 1200x800'
run --record; [ "$code" = 0 ] || fail "recording failed"
[ "$(images "$live/1200x800")" = 8 ] && [ "$(images "$live")" = 8 ] || fail "1200x800 doesn't hold exactly its eight images"
passes "the recorded window size doesn't match itself"

# 2. Another size is never compared with the first one's images, and recording it leaves those alone.
first=$(sums "$live/1200x800")
window 1600x900 '#202020'
fails "a second window size used the first one's images" 'no image for 1600x900'
run --record; [ "$code" = 0 ] || fail "recording a second size failed"
[ "$(images "$live/1600x900")" = 8 ] && [ "$(images "$live")" = 16 ] || fail "1600x900 doesn't hold exactly its eight images"
[ "$(sums "$live/1200x800")" = "$first" ] || fail "recording one size changed the other's images"
passes "the second window size doesn't match itself"
window 1200x800 '#101010'; passes "going back to the first window size doesn't match"

# 3. A change in how it draws is still caught, at the size it's in.
window 1200x800 '#808080'; fails "a changed drawing passed" DIFFERS

# 4. With no picture of the window, nothing passes and nothing is recorded.
touch "$t/no-shot"; before=$(images "$live")
fails "a run with no picture of the window passed" 'no picture'
run --record; [ "$code" = 1 ] || fail "recording with no picture of the window passed"
[ "$(images "$live")" = "$before" ] && [ "$(sums "$live/1200x800")" = "$first" ] || fail "recording with no picture changed the images"

[ ! -e "$HERDR_APP_HOME/mods/verify" ] || fail "the verify link was left behind"
echo "verify-live tests passed"
