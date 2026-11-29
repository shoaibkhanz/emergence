#!/usr/bin/env bash
# The README's pictures, cut from demo.sh's screenshots (3200 x 2002): dev/demo/images.sh <shots> <out>. Needs ImageMagick.
set -euo pipefail
in="$1"; out="$2"; mkdir -p "$out"
cut() { magick "$in/$1.png" -crop "$2" +repage -resize "${4:-1600}x" -strip -define png:compression-level=9 "$out/$3.png"; }
# In the window, at 120%: 2.4 px each. Dialogs are centred, and cut 10 px inside their edge (the terminal shows at it).
cut agents 1920x1010+1261+560 agents
cut details-overview 2380x1240+410+140 subagent-overview
cut details-steps 2380x1240+410+140 subagent-steps
cut details-files 2380x1240+410+140 subagent-files
cut jump 1612x1000+794+243 jump
cut jump-needs-you 1612x320+794+243 jump-needs-you
cut settings 1324x1420+938+291 settings 900
cut side 3200x1500+0+0 side 2000
for v in cpu mem disk; do cut "system-$v" 1324x1516+938+243 "system-$v" 900; done
# At 100%: 2 px each.
for v in overview compare output harnesses skills rhythm; do cut "usage-$v" 2040x1826+1144+100 "usage-$v" 1400; done
cut library 2040x1240+1144+100 library
cut excalidraw 2040x1826+1144+100 excalidraw
cut prs 2664x1700+536+84 prs 2000
# The sidebar at its three sizes, side by side.
magick \( "$in/sidebar-open.png" -crop 643x2002+0+0 +repage \) \( -size 70x2002 xc:black \) \( "$in/sidebar-rail.png" -crop 115x2002+0+0 +repage \) \
  \( -size 70x2002 xc:black \) \( "$in/sidebar-dots.png" -crop 48x2002+0+0 +repage \) +append -resize 900x -strip "$out/sidebar.png"
