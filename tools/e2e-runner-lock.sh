#!/bin/sh
# Runs a command while holding one of the machine's E2E runner slots, waiting until one is free.
#
#   sh tools/e2e-runner-lock.sh <command> [args...]
#
# The browser gate (game/tests/e2e/gate.sh) limits browsers, but an E2E run also builds the game, starts its own
# wrangler dev and loads the game in several contexts. Two runs at once ran a 4-core cloud container out of memory
# ("Target crashed" in both), so tools/run-e2e.sh runs its build, Worker and suite through this.
#
# LEVI_E2E_RUNNERS     how many runs may go at once on the machine (default 1; run-e2e.sh sets 2 on GPU rendering)
# LEVI_E2E_RUNNER_DIR  where the slot locks live (default: a directory under the system temp dir, shared by all
#                      checkouts and worktrees)
# LEVI_E2E_RUNNER_POLL seconds between looks at a busy slot (default 5)
# LEVI_E2E_RUNNER_NOTICE file that says the run waits, removed when the wait is over
set -u

e2e_lock_slots=${LEVI_E2E_RUNNERS:-1}
case "$e2e_lock_slots" in
  '' | *[!0-9]*) e2e_lock_slots=1 ;;
esac
[ "$e2e_lock_slots" -ge 1 ] || e2e_lock_slots=1
e2e_lock_dir=${LEVI_E2E_RUNNER_DIR:-${TMPDIR:-/tmp}/levi-e2e-runners}
mkdir -p "$e2e_lock_dir" || exit 2

# not inherited: a nested run must not write into the outer run's file
e2e_lock_notice=${LEVI_E2E_RUNNER_NOTICE:-}
unset LEVI_E2E_RUNNER_NOTICE
e2e_lock_waiting=false
e2e_lock_held=
e2e_lock_child=
e2e_lock_release() {
  [ "$e2e_lock_waiting" = false ] || [ -z "$e2e_lock_notice" ] || echo 'ended while waiting for another E2E run' >"$e2e_lock_notice"
  [ "${e2e_lock_in_pass:-false}" = false ] || rm -rf "$e2e_lock_pass"
  e2e_lock_in_pass=false
  [ -z "$e2e_lock_held" ] || rm -rf "$e2e_lock_held"
  e2e_lock_held=
}
e2e_lock_tree() {
  echo "$1"
  for e2e_lock_next in $(pgrep -P "$1" 2>/dev/null || true); do
    e2e_lock_tree "$e2e_lock_next"
  done
}
# Stop everything the command started, so a stopped wrapper never leaves a run going without its slot. The whole tree is
# listed before the first kill: a child whose parent has gone can no longer be found.
e2e_lock_stop() {
  # a second signal must not start over: the tree can no longer be listed once its top has gone
  trap '' HUP INT TERM
  if [ -n "$e2e_lock_child" ]; then
    e2e_lock_pids=$(e2e_lock_tree "$e2e_lock_child")
    kill $e2e_lock_pids 2>/dev/null || true
    for _ in $(seq 20); do
      e2e_lock_left=
      for e2e_lock_next in $e2e_lock_pids; do
        ! kill -0 "$e2e_lock_next" 2>/dev/null || e2e_lock_left="$e2e_lock_left $e2e_lock_next"
      done
      e2e_lock_pids=$e2e_lock_left
      [ -n "$e2e_lock_pids" ] || break
      sleep 0.5
    done
    [ -z "$e2e_lock_pids" ] || kill -9 $e2e_lock_pids 2>/dev/null || true
    wait "$e2e_lock_child" 2>/dev/null || true
  fi
  e2e_lock_release
  exit "$1"
}
trap e2e_lock_release EXIT
trap 'e2e_lock_stop 129' HUP
trap 'e2e_lock_stop 130' INT
trap 'e2e_lock_stop 143' TERM

# A slot or pass whose owner is gone is stale. One without its pid yet is being taken, unless that is a minute old.
e2e_lock_stale() {
  e2e_lock_owner=$(cat "$1/pid" 2>/dev/null || true)
  if [ -n "$e2e_lock_owner" ]; then
    ! kill -0 "$e2e_lock_owner" 2>/dev/null
  else
    [ -n "$(find "$1" -maxdepth 0 -mmin +1 2>/dev/null)" ]
  fi
}

# Waiters look at and take slots one at a time, under the pass directory: two waiters clearing the same stale slot
# could otherwise each think the slot they then take is theirs.
e2e_lock_pass=$e2e_lock_dir/pass
e2e_lock_in_pass=false
e2e_lock_started=$(date +%s)
e2e_lock_said=false
while [ -z "$e2e_lock_held" ]; do
  if ! mkdir "$e2e_lock_pass" 2>/dev/null; then
    if e2e_lock_stale "$e2e_lock_pass"; then rm -rf "$e2e_lock_pass"; fi
    sleep "${LEVI_E2E_RUNNER_POLL:-5}"
    continue
  fi
  e2e_lock_in_pass=true
  echo $$ >"$e2e_lock_pass/pid"
  e2e_lock_i=1
  e2e_lock_owners=
  while [ "$e2e_lock_i" -le "$e2e_lock_slots" ]; do
    e2e_lock_slot=$e2e_lock_dir/slot$e2e_lock_i
    if [ -d "$e2e_lock_slot" ] && e2e_lock_stale "$e2e_lock_slot"; then rm -rf "$e2e_lock_slot"; fi
    if mkdir "$e2e_lock_slot" 2>/dev/null; then
      echo $$ >"$e2e_lock_slot/pid"
      e2e_lock_held=$e2e_lock_slot
      break
    fi
    e2e_lock_owners="$e2e_lock_owners $(cat "$e2e_lock_slot/pid" 2>/dev/null || true)"
    e2e_lock_i=$((e2e_lock_i + 1))
  done
  rm -rf "$e2e_lock_pass"
  e2e_lock_in_pass=false
  [ -z "$e2e_lock_held" ] || break
  if [ "$e2e_lock_said" = false ]; then
    printf 'e2e: another E2E run is using this machine (pid%s); waiting for it to finish\n' "$e2e_lock_owners" >&2
    e2e_lock_said=true
  fi
  if [ -n "$e2e_lock_notice" ]; then
    mkdir -p "$(dirname "$e2e_lock_notice")" &&
      printf 'waiting: another E2E run is using this machine (pid%s)\n' "$e2e_lock_owners" >"$e2e_lock_notice"
    e2e_lock_waiting=true
  fi
  sleep "${LEVI_E2E_RUNNER_POLL:-5}"
done
[ "$e2e_lock_waiting" = false ] || rm -f "$e2e_lock_notice"
e2e_lock_waiting=false
[ "$e2e_lock_said" = false ] ||
  printf 'e2e: waited %s s for an E2E runner slot\n' "$(($(date +%s) - e2e_lock_started))" >&2

"$@" &
e2e_lock_child=$!
# wait returns early when a trapped signal arrives; the trap then stops the command.
wait "$e2e_lock_child"
e2e_lock_status=$?
e2e_lock_child=
e2e_lock_release
exit "$e2e_lock_status"
