#!/bin/sh
# Browser gate: limits how many browser test scripts run at once on this machine, across every checkout, worktree
# and agent. Each script is a browser running a WebGL game; too many at once starve each other and cause false failures.
#
#   sh tests/e2e/gate.sh node my-look.mjs      waits for a free slot, runs the command, frees the slot
#
# E2E_GATE_SLOTS  how many may run at once (default 3)
# E2E_GATE_DIR    where the slot locks live (default: a directory under the system temp dir, shared by all checkouts)
SLOTS=${E2E_GATE_SLOTS:-3}
L=${E2E_GATE_DIR:-${TMPDIR:-/tmp}/levi-e2e-gate}
mkdir -p "$L" || exit 1
while :; do
  i=1
  while [ "$i" -le "$SLOTS" ]; do
    d=$L/slot$i
    # a slot whose owner is gone is stale: free it
    if [ -d "$d" ]; then p=$(cat "$d/pid" 2>/dev/null); if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then rm -rf "$d"; fi; fi
    if mkdir "$d" 2>/dev/null; then
      echo $$ > "$d/pid"
      trap 'rm -rf "$d"' EXIT
      trap 'exit 130' INT TERM
      "$@"
      exit $?
    fi
    i=$((i + 1))
  done
  sleep 4
done
