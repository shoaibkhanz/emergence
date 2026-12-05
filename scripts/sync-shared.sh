#!/usr/bin/env bash
# Copies each shared/*.js (not tests) into every mod that opted in by having a file of that name
# (keyboard.js and keyboard-lib.js: the keyboard rules; slots.js: side chats' slots; code-view.js: the code view; glyphs.js: how a key binding is drawn;
# dialog.js: a dialog's half of the keyboard handoff; waiting.js: who needs you, counted the same in the inbox and the tab bar;
# git-read.js: reading a worktree's Git state, for the sidebar's Git card and for Changes;
# fold.js and fold-title.js: which sidebar sections are folded, and the part of a heading that folds one;
# ctx-meter.js and ctx-dots.js: an agent's context meter, in the status bar and the Agents list;
# harness.js: which harness an agent runs, for Side sessions, the Agents list's sub-agents and the status bar's context;
# task.js: what an agent is on, for the Inbox, the Spaces hover card, Ports and the Agents graph).
#   scripts/sync-shared.sh          write the copies
#   scripts/sync-shared.sh --check  exit 1 if any copy differs from shared/ (CI)
set -euo pipefail
cd "$(dirname "$0")/.."
check=${1:-}
status=0
for src in shared/*.js; do
  case "$src" in *.test.js) continue ;; esac
  for mod in mods/*/ dev/*/; do # dev/: tools that are never installed (dev/verify)
    dst="$mod$(basename "$src")"
    [ -f "$dst" ] || continue
    if [ "$check" = "--check" ]; then
      cmp -s "$src" "$dst" || { echo "::error file=$dst::differs from $src: run scripts/sync-shared.sh"; status=1; }
    else
      cp "$src" "$dst"
    fi
  done
done
exit $status
