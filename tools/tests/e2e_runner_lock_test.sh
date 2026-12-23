#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
lock="$root/tools/e2e-runner-lock.sh"
tmp=$(mktemp -d)
first=
trap '[ -z "$first" ] || kill "$first" 2>/dev/null || true; rm -rf "$tmp"' EXIT
export LEVI_E2E_RUNNER_DIR="$tmp/locks" LEVI_E2E_RUNNER_POLL=0.2 LEVI_E2E_RUNNERS=1

fail() {
  echo "FAIL $*" >&2
  exit 1
}

# A second run waits until the first one ends.
sh "$lock" sh -c "echo first-start >>'$tmp/order'; while [ ! -f '$tmp/go' ]; do sleep 0.1; done; echo first-end >>'$tmp/order'" &
first=$!
for _ in $(seq 50); do [ -s "$tmp/order" ] && break; sleep 0.1; done
[ -s "$tmp/order" ] || fail 'first run did not start'
sh "$lock" sh -c "echo second >>'$tmp/order'" 2>"$tmp/second.err" &
second=$!
sleep 1
grep -q second "$tmp/order" && fail 'second run started while the first held the only slot'
grep -q 'another E2E run is using this machine' "$tmp/second.err" || fail 'waiting run did not say why it waits'
touch "$tmp/go"
wait "$first"
first=
wait "$second"
[ "$(tr '\n' ' ' <"$tmp/order")" = 'first-start first-end second ' ] || fail "runs overlapped: $(cat "$tmp/order")"

# A waiting run says so in its notice file, which goes away when its turn comes.
rm "$tmp/go"
sh "$lock" sh -c "while [ ! -f '$tmp/go' ]; do sleep 0.1; done" &
first=$!
for _ in $(seq 50); do [ -s "$LEVI_E2E_RUNNER_DIR/slot1/pid" ] && break; sleep 0.1; done
notice="$tmp/steps/ready.out"
LEVI_E2E_RUNNER_NOTICE="$notice" sh "$lock" sh -c "[ ! -e '$notice' ] && [ -z \"\${LEVI_E2E_RUNNER_NOTICE:-}\" ]" 2>/dev/null &
second=$!
for _ in $(seq 50); do [ -s "$notice" ] && break; sleep 0.1; done
grep -q "^waiting: .*pid $first)" "$notice" || fail 'waiting run did not say so in its notice file'
touch "$tmp/go"
wait "$first"
first=
wait "$second" || fail 'notice file or its variable was still there when the command ran'

# A run stopped while it waits says that it ended.
rm "$tmp/go"
sh "$lock" sh -c "while [ ! -f '$tmp/go' ]; do sleep 0.1; done" &
first=$!
for _ in $(seq 50); do [ -s "$LEVI_E2E_RUNNER_DIR/slot1/pid" ] && break; sleep 0.1; done
LEVI_E2E_RUNNER_NOTICE="$notice" sh "$lock" true 2>/dev/null &
second=$!
for _ in $(seq 50); do [ -s "$notice" ] && break; sleep 0.1; done
kill "$second"
wait "$second" || true
grep -q '^ended' "$notice" || fail 'stopped waiting run did not say that it ended'
touch "$tmp/go"
wait "$first"
first=

# The command's exit status comes through, and the slot is released after a failure.
set +e
sh "$lock" sh -c 'exit 7'
status=$?
set -e
[ "$status" -eq 7 ] || fail "exit status $status, expected 7"
[ -z "$(ls -A "$LEVI_E2E_RUNNER_DIR")" ] || fail 'slot left behind after the command ended'

# Runs a command that must finish within 10 s; stock macOS has no timeout(1).
within_10s() {
  "$@" &
  local pid=$! _
  for _ in $(seq 100); do
    kill -0 "$pid" 2>/dev/null || { wait "$pid"; return; }
    sleep 0.1
  done
  kill "$pid" 2>/dev/null || true
  return 124
}

# A slot whose owner is gone does not block, nor does a pass left by a finished waiter.
mkdir "$LEVI_E2E_RUNNER_DIR/slot1"
sh -c 'exit 0' &
dead=$!
wait "$dead"
echo "$dead" >"$LEVI_E2E_RUNNER_DIR/slot1/pid"
mkdir "$LEVI_E2E_RUNNER_DIR/pass"
echo "$dead" >"$LEVI_E2E_RUNNER_DIR/pass/pid"
within_10s sh "$lock" true || fail 'stale slot or pass of a finished process blocked the run'
[ -z "$(ls -A "$LEVI_E2E_RUNNER_DIR")" ] || fail 'stale slot or pass left behind'

# Stopping the wrapper stops its command and frees the slot.
sh "$lock" sh -c "echo \$\$ >'$tmp/child'; sleep 30" &
first=$!
for _ in $(seq 50); do [ -s "$tmp/child" ] && break; sleep 0.1; done
child=$(cat "$tmp/child")
kill "$first"
wait "$first" || true
first=
for _ in $(seq 50); do kill -0 "$child" 2>/dev/null || break; sleep 0.1; done
kill -0 "$child" 2>/dev/null && { kill "$child"; fail 'command kept running after its wrapper was stopped'; }
[ -z "$(ls -A "$LEVI_E2E_RUNNER_DIR")" ] || fail 'slot left behind after the wrapper was stopped'

# With two slots, two runs go at once.
LEVI_E2E_RUNNERS=2 within_10s sh "$lock" sh -c "LEVI_E2E_RUNNERS=2 sh '$lock' true" ||
  fail 'second of two slots was not used'


# Stopping the wrapper stops everything the command started, not only the command itself.
sh "$lock" sh -c "sh -c 'echo \$\$ >\"$tmp/grandchild\"; exec sleep 60'; true" &
wrapper=$!
for _ in $(seq 100); do [ -s "$tmp/grandchild" ] && break; sleep 0.1; done
[ -s "$tmp/grandchild" ] || fail 'the grandchild did not start'
kill "$wrapper"
wait "$wrapper" 2>/dev/null || true
if kill -0 "$(cat "$tmp/grandchild")" 2>/dev/null; then fail 'a grandchild outlived the stopped wrapper'; fi
[ -z "$(ls -A "$LEVI_E2E_RUNNER_DIR")" ] || fail 'slot left behind by the stopped wrapper'

printf '%s\n' 'PASS e2e runs wait for a free machine-wide runner slot, pass on exit status and free stale or stopped slots'
