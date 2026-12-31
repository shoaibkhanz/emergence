#!/usr/bin/env bash
# The README's pictures, cut from demo.sh's screenshots (3200 x 2002): dev/demo/images.sh <shots> <out>. Needs ImageMagick.
set -euo pipefail
in="$1"; out="$2"; mkdir -p "$out"
cut() { magick "$in/$1.png" -crop "$2" +repage -resize "${4:-1600}x" -strip -define png:compression-level=9 "$out/$3.png"; }
# At 100%: 2 px each.
cut agents 2592x1520+588+106 agents
cut agents-trails 2592x1330+588+106 agents-list
# The right end of the status bar, from the model's name to "commands", with the checkout agent focused.
cut agents 1660x52+1520+1948 status-context 1660
for v in overview compare output harnesses skills rhythm; do cut "usage-$v" 2040x1826+1144+100 "usage-$v" 1400; done
cut library 2040x1240+1144+100 library
cut excalidraw 2040x1826+1144+100 excalidraw
cut prs 2664x1760+536+84 prs 2000
# The Git log's panel alone, down to its last commit (the rest of the panel is empty).
cut git-log 2186x940+990+112 git-log 2000
# At 120%: 2.4 px each. Dialogs are centred, and cut 10 px inside their edge (the terminal shows at it).
for v in overview steps files; do cut "details-$v" 2355x1250+424+111 "subagent-$v"; done
cut jump 2193x1422+505+291 jump
cut jump-needs-you 2193x960+505+291 jump-needs-you # the box, the rows and the question
cut jump-c 2193x860+505+291 jump-commits
cut jump-d 2193x860+505+291 jump-drawings
cut drawings 1587x1660+808+172 drawings 1100
cut settings 1953x1472+625+266 settings 1200
cut side 3200x1500+0+0 side 2000
for v in cpu mem disk; do cut "system-$v" 1299x1516+952+244 "system-$v" 900; done
cut context 1111x1507+1046+248 context 900
# The sidebar open, then the left part of the window with it hidden. The hidden one's right edge fades to black over
# 300 px, so no word looks cut off by mistake.
magick \( "$in/sidebar-open.png" -crop 643x2000+0+0 +repage \) \( -size 70x2000 xc:black \) \
  \( "$in/sidebar-hidden.png" -crop 1120x2000+0+0 +repage \
     \( -size 300x2000 -define gradient:direction=east gradient:none-black \) -gravity east -composite \) \
  -gravity northwest -background black +append -resize 1300x -depth 8 -strip -define png:compression-level=9 "$out/sidebar.png"
# git-card.png isn't made here, because the demo can't hover. It's a screenshot of the card in the demo at 120%, cut to
# 1700x545+0+110, with the same 300 px fade on its right edge, then resized to 1300 wide.
# preview.png and overview.png are laid out by hand from these shots (Open Design holds both pages).
