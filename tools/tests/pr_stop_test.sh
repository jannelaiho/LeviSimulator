#!/bin/sh
# tools/pr.sh --stop: ends its own checkout's run with everything under it, and nothing else. --wait: waits for that run alone.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
bystander=
run=
cleanup() {
  [ -z "$bystander" ] || kill "$bystander" 2>/dev/null || true
  [ -z "$run" ] || kill "$run" 2>/dev/null || true
  for file in "$tmp"/*/deep; do
    [ ! -f "$file" ] || kill "$(cat "$file")" 2>/dev/null || true
  done
  rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
  printf 'pr_stop_test: %s\n' "$*" >&2
  exit 1
}
ended() {
  case $(ps -o stat= -p "$1" 2>/dev/null) in
    '' | Z*) return 0 ;;
    *) return 1 ;;
  esac
}

# A checkout whose run stays in its first stage, two processes deep, and would leave a mark if it ever went on.
checkout() {
  mkdir -p "$tmp/$1/tools"
  cp "$root/tools/pr.sh" "$root/tools/gh-list.sh" "$root/tools/t0-gate.sh" "$tmp/$1/tools/"
  cat >"$tmp/$1/tools/ensure-game-deps.sh" <<'STUB'
sh -c 'sleep 60 & echo $! >deep; wait'
touch went-on
STUB
  git -C "$tmp/$1" init -q
  git -C "$tmp/$1" -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m start
}
start() {
  (cd "$tmp/$1" && exec sh tools/pr.sh --no-record >out 2>&1) &
  run=$!
  i=0
  while [ ! -s "$tmp/$1/deep" ]; do
    i=$((i + 1))
    [ "$i" -lt 50 ] || fail "the run in $1 did not start: $(cat "$tmp/$1/out")"
    sleep 0.2
  done
}

checkout mine
checkout other
sleep 60 &
bystander=$!

said=$(cd "$tmp/mine" && sh tools/pr.sh --stop)
case $said in *'no run is going'*) ;; *) fail "stop with no run said: $said" ;; esac

start other
other_run=$run
start mine

rc=0
said=$(cd "$tmp/mine" && sh tools/pr.sh --wait 1 2>&1) || rc=$?
[ "$rc" = 124 ] || fail "--wait did not say that the run goes on (exit $rc): $said"
case $said in *"(pid $run) is still going"*) ;; *) fail "--wait said: $said" ;; esac

printf 'kept\n' >"$tmp/mine/log"
rc=0
said=$(cd "$tmp/mine" && sh tools/pr.sh --no-record --log "$tmp/mine/log" 2>&1) || rc=$?
[ "$rc" = 2 ] || fail "a second run was not refused (exit $rc): $said"
case $said in *'already going'*) ;; *) fail "the refusal said: $said" ;; esac
[ "$(cat "$tmp/mine/log")" = kept ] || fail "the refused run emptied the log"

# npm passes a TERM on to the run's shell, which must not leave its stage behind out of reach of --stop.
kill "$run"
sleep 0.3
ended "$run" && fail "a TERM to the run's shell ended it while its stage still ran"

said=$(cd "$tmp/mine" && sh tools/pr.sh --stop)
case $said in *"stopped the run (pid $run)"*) ;; *) fail "stop said: $said" ;; esac
ended "$run" || fail "the run is still going"
ended "$(cat "$tmp/mine/deep")" || fail "a process under the run is still going"
[ ! -e "$tmp/mine/went-on" ] || fail "the stopped run went on to its next command"
ended "$other_run" && fail "the run of another checkout was stopped"
ended "$(cat "$tmp/other/deep")" && fail "a process of another checkout's run was stopped"
ended "$bystander" && fail "an unrelated process was stopped"
(cd "$tmp/other" && sh tools/pr.sh --stop >/dev/null)
ended "$other_run" || fail "the other checkout could not stop its own run"
rc=0
said=$(cd "$tmp/other" && sh tools/pr.sh --wait 1 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "--wait after a stopped run gave exit $rc: $said"
case $said in *'was stopped before it ended'*) ;; *) fail "--wait after a stopped run said: $said" ;; esac

checkout never
rc=0
said=$(cd "$tmp/never" && sh tools/pr.sh --wait 1 2>&1) || rc=$?
[ "$rc" = 2 ] || fail "--wait without a run gave exit $rc: $said"

checkout ends
printf 'sleep 2; echo the reason; exit 7\n' >"$tmp/ends/tools/ensure-game-deps.sh"
(cd "$tmp/ends" && exec sh tools/pr.sh --no-record --log ../ends.log >/dev/null 2>&1) &
rc=0
said=$(cd "$tmp/ends/tools" && sh pr.sh --wait 30 2>&1) || rc=$?
[ "$rc" = 7 ] || fail "--wait did not exit as the run did (exit $rc): $said"
case $said in *'the reason'*'ended with exit 7'*) ;; *) fail "--wait did not show the end of the log: $said" ;; esac
git -C "$tmp/ends" -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m next
rc=0
said=$(cd "$tmp/ends" && sh tools/pr.sh --wait 1 2>&1) || rc=$?
[ "$rc" = 2 ] || fail "--wait gave the result of another commit as this one's (exit $rc): $said"
run=
printf 'pr_stop_test: PASS\n'
