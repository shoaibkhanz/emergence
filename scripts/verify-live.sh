#!/usr/bin/env bash
# Live checks in the Herdr running here, against whatever checkout its mods are linked to (install.sh's links):
#  1. The keyboard handoff: each of our dialogs takes the keyboard from whoever had it and gives it back on close.
#  2. The frame: each dialog whose content is fixed draws pixel-for-pixel as the recorded baseline.
#  3. Excalidraw: a fixture drawing (dev/verify/fixtures) draws as its baseline at Herdr's zoom (shapes on their words).
# dev/verify (a small window that holds the keyboard as a panel does) is linked in for the run and removed after;
# no mod's code is touched. It reloads the layout first (main, then emergence), which closes open windows.
#   scripts/verify-live.sh            check; exits 1 if any dialog failed
#   scripts/verify-live.sh --record   record the pixel baseline (once, on main, before a change to how dialogs draw)
# Some dialogs are a share of the window, so each window size has its own baseline (<git-common-dir>/verify/live/
# <width>x<height>, in the shot's pixels): --record writes only the current size's, and a size with none fails.
# Needs herdr-app and ImageMagick. SCALE: the display's backing scale (2 on a Retina Mac, the default).
set -uo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
base="$(cd "$here" && cd "$(git rev-parse --git-common-dir)" && pwd)/verify/live" || exit 2 # git's answer can be relative to $here
link="$app/mods/verify"
scale="${SCALE:-2}"
out="$(mktemp -d)"
command -v herdr-app >/dev/null && command -v magick >/dev/null || { echo "verify-live: needs herdr-app and ImageMagick (magick)" >&2; exit 2; }
if [ -e "$link" ] && [ "$(readlink "$link")" != "$here/dev/verify" ]; then echo "verify-live: $link is something else; not touching it" >&2; exit 2; fi
mkdir -p "$base"

cleanup() {
  herdr-app do verify.quit >/dev/null 2>&1
  [ -L "$link" ] && rm "$link"
  find "$app/data" -maxdepth 1 -name 'verify-focus-*' -delete
}
trap cleanup EXIT
find "$app/data" -maxdepth 1 -name 'verify-focus-*' -delete
ln -sfn "$here/dev/verify" "$link"

echo "verify-live: checking the mods linked from $(cd "$(dirname "$(readlink "$app/mods/agent-graph")")/.." && pwd) ($(git -C "$(dirname "$(readlink "$app/mods/agent-graph")")" log --oneline -1))"
herdr-app do layout.switch --name main >/dev/null; sleep 1.5
herdr-app do layout.switch --name emergence >/dev/null; sleep 6 # commands sent sooner can land in a copy that isn't shown
herdr-app do mod.open --name verify >/dev/null; sleep 2.5

focus() { /bin/ls "$app/data" | grep '^verify-focus-' | sort | tail -1 | grep -oE 'held|lost'; }
zoom=$(herdr-app status | python3 -c "import json,sys; print(json.load(sys.stdin).get('zoom', 1))")
# name -> width height (px at zoom 1, or up to 1: a share of the window), as dev/verify opens them. Only dialogs whose
# content is fixed get the pixel check; the port card's uptime, System's CPU and Jump's sessions change by themselves.
declare -a PIXEL=(confirm sweep details keys settings rename renameall excalidraw)
declare -a NOHANDOFF=(excalidraw) # a canvas, not a dialog: only its drawing is checked
size() { case $1 in confirm) echo "440 242" ;; sweep) echo "0.7 0.85" ;; details) echo "1000 0.9" ;; keys) echo "680 0.9" ;; settings) echo "560 600" ;; rename) echo "440 203" ;; renameall) echo "440 327" ;; excalidraw) echo "720 480" ;; esac; }
crop() { # crop <dialog> <shot>: the dialog's own area (it opens centred), 12px inside its edge
  read -r W H < <(magick identify -format "%w %h" "$2")
  read -r w h < <(size "$1")
  python3 -c "
W,H,w,h,k=$W,$H,$w,$h,$scale*$zoom
pw=(w*W if w<=1 else w*k)-24; ph=(h*H if h<=1 else h*k)-24
print(f'{int(pw)}x{int(ph)}+{int((W-pw)/2)}+{int((H-ph)/2)}')"
}

fail=0
printf '%-9s %-28s %s\n' dialog "keyboard: before/open/after" frame
for d in confirm menu sweep port details system keys settings rename renameall jump excalidraw; do
  [ "$(focus)" = held ] || { herdr-app do verify.focus >/dev/null; sleep 1; }
  pre=$(focus)
  herdr-app do "verify.open-$d" >/dev/null; sleep 2.2
  [ "$d" = excalidraw ] && sleep 2.5 # the canvas reads and fits the drawing
  mid=$(focus)
  frame="-"
  if [[ " ${PIXEL[*]} " == *" $d "* ]]; then
    herdr-app shot "$out/$d-full.png" >/dev/null
    if ! win=$(magick identify -format "%wx%h" "$out/$d-full.png" 2>/dev/null) ||
      ! magick "$out/$d-full.png" -crop "$(crop "$d" "$out/$d-full.png")" +repage "$out/$d.png"; then frame="FAIL: no picture of the window"; fail=1
    elif [ "${1:-}" = "--record" ]; then
      if mkdir -p "$base/$win" && cp "$out/$d.png" "$base/$win/$d.png"; then frame="recorded ($win)"; else frame="FAIL: not recorded ($win)"; fail=1; fi
    elif [ -f "$base/$win/$d.png" ]; then
      px=$(magick compare -metric AE -fuzz 3% "$base/$win/$d.png" "$out/$d.png" "$out/$d-diff.png" 2>&1 >/dev/null | cut -d' ' -f1)
      if [ "${px%.*}" = 0 ]; then frame="same as baseline ($win)"; else frame="DIFFERS ($win): $px px ($out/$d-diff.png)"; fail=1; fi
    else frame="FAIL: no image for $win (--record on main)"; fail=1; fi
  fi
  herdr-app do verify.close >/dev/null; sleep 1.6
  post=$(focus)
  hand="$pre/$mid/$post"
  if [[ " ${NOHANDOFF[*]} " == *" $d "* ]]; then hand="-"
  elif [ "$hand" = held/lost/held ]; then hand="ok ($hand)"
  else hand="FAIL ($hand)"; fail=1; fi
  printf '%-9s %-28s %s\n' "$d" "$hand" "$frame"
done
[ "$fail" = 0 ] && echo "verify-live: all dialogs passed" || echo "verify-live: some dialogs failed (shots in $out)"
exit "$fail"
