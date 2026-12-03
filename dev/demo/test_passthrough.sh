#!/usr/bin/env bash
# Without the demo up, do/shot/status/hc/drive exit 1 and never run herdr-app or hc. (Skipped while a demo is up.)
[ ! -e /private/tmp/emdemo ] || { echo "skip: a demo is up"; exit 0; }
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
for c in herdr-app hc; do printf '#!/bin/sh\ntouch "%s/ran"\n' "$t" > "$t/$c"; chmod +x "$t/$c"; done
fail=0
for sub in do shot status hc drive; do
  PATH="$t:$PATH" bash "$(dirname "$0")/demo.sh" "$sub" x >/dev/null 2>&1; rc=$?
  [ "$rc" = 1 ] && [ ! -e "$t/ran" ] || { echo "FAIL $sub: exit $rc, ran: $([ -e "$t/ran" ] && echo yes || echo no)"; fail=1; }
done
[ "$fail" = 0 ] && echo "ok"; exit "$fail"
