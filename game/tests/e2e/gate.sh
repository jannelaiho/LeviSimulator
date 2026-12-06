#!/bin/sh
# Browser gate: limits how many browsers run test scripts at once on this machine, across every checkout, worktree
# and agent. Each browser runs a WebGL game; too many at once starve each other and cause false failures.
#
#   sh tests/e2e/gate.sh node my-look.mjs                                   one slot (one browser)
#   sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:8787 3      a suite run: one slot per worker (3)
#
# A suite run (the command names run.sh or test:e2e) takes as many slots as it has workers: its last argument when
# that is a number, else $E2E_WORKERS, else 3. It takes them all at once or waits, so two suites never hold half each.
# How long the command waited for its slots is logged on stderr.
#
# E2E_GATE_SLOTS  how many browsers may run at once on the machine (default 5)
# E2E_GATE_NEED   slots this command takes (default: 1, or the worker count of a suite run); capped at E2E_GATE_SLOTS
# E2E_GATE_DIR    where the slot locks live (default: a directory under the system temp dir, shared by all checkouts)
SLOTS=${E2E_GATE_SLOTS:-5}
L=${E2E_GATE_DIR:-${TMPDIR:-/tmp}/levi-e2e-gate}
mkdir -p "$L" || exit 1

need=1
suite=0
for a in "$@"; do
  case $a in *run.sh | test:e2e) suite=1 ;; esac
  last=$a
done
if [ "$suite" = 1 ]; then
  case $last in
    '' | *[!0-9]*) need=${E2E_WORKERS:-3} ;;
    *) need=$last ;;
  esac
fi
need=${E2E_GATE_NEED:-$need}
[ "$need" -lt 1 ] && need=1
[ "$need" -gt "$SLOTS" ] && need=$SLOTS

held=""
release() {
  for d in $held; do rm -rf "$d"; done
  held=""
}
trap release EXIT
trap 'exit 130' INT TERM

t0=$(date +%s)
while :; do
  # one pass at a time across the machine: a pass takes every slot it needs or none (stale passes are cleared)
  if mkdir "$L/pass" 2>/dev/null; then
    echo $$ > "$L/pass/pid"
    i=1
    got=0
    while [ "$i" -le "$SLOTS" ] && [ "$got" -lt "$need" ]; do
      d=$L/slot$i
      # a slot whose owner is gone is stale: free it
      if [ -d "$d" ]; then p=$(cat "$d/pid" 2>/dev/null); if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then rm -rf "$d"; fi; fi
      if mkdir "$d" 2>/dev/null; then
        echo $$ > "$d/pid"
        held="$held $d"
        got=$((got + 1))
      fi
      i=$((i + 1))
    done
    [ "$got" -lt "$need" ] && release
    rm -rf "$L/pass"
    if [ "$got" -ge "$need" ]; then
      echo "gate: waited $(($(date +%s) - t0)) s for $need of $SLOTS browser slots" >&2
      "$@"
      exit $?
    fi
  else
    # a pass whose owner is gone, or that never wrote its pid a minute on, is stale
    p=$(cat "$L/pass/pid" 2>/dev/null)
    if [ -n "$p" ]; then
      kill -0 "$p" 2>/dev/null || rm -rf "$L/pass"
    elif [ -n "$(find "$L" -maxdepth 1 -name pass -mmin +1 2>/dev/null)" ]; then
      rm -rf "$L/pass"
    fi
  fi
  sleep 4
done
