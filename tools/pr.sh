#!/bin/sh
set -eu
# The whole script is one block, so sh reads all of it before running any: editing it during a run cannot make the
# running copy continue from the wrong byte.
{

usage() {
  cat <<'EOF'
Run the browser-test gate for a pull request.

Usage:
  tools/pr.sh [--full-selection REGEX] [--force] [--no-record] [--ignore-order] [--log FILE]
  tools/pr.sh --fix REVIEWED_SHA [--full-selection REGEX] [--log FILE]
  tools/pr.sh --wait [SECONDS]
  tools/pr.sh --stop

--wait blocks until the run started detached in this checkout or worktree has ended, prints the end of its --log and exits
as the run did. After SECONDS (570 unless given) it exits 124 while the run goes on: call it again.
--stop ends the run going in this checkout or worktree, with everything it started, and no other run. A second run here
is refused while one is going.

The default runs T0 (skipped when the T0 check on GitHub already passed for the head commit; when it is still running there, its answer is
read after the browser tests; --force runs it here) and the affected E2E tests plus smoke once for the pull request.
Between them it compiles every art style's shaders in a browser, when a changed file can affect them (game/tests/e2e/art-shaders.mjs, about 40 seconds),
and counts what the game draws, holds and downloads, when a changed file can make it heavier (game/tests/e2e/weight.mjs, about 1 minute).
When game/package-lock.json or game/vite.config.ts changed it also starts the built game as `Check main` does before a release
(game/tests/e2e/start-check.mjs, about 2 minutes). It stops before T0 when the installed packages or browser are not the ones asked for.
A change with no file under game/ runs only formatting, lint and the tools tests, and no E2E test.
--fix reruns T0 and only E2E tests mapped to changes since REVIEWED_SHA, without smoke. When a rebase left REVIEWED_SHA
  outside the history, the commit on the branch with the same patch stands in for it; with none, the run stops.
--full-selection REGEX overrides the default when test:affected answers FULL (the change touches something wide, such as the
  harness, the sim step or the world pipeline). Without it the run uses the smoke set plus the tests mapped to the other
  changed files, and says so. REGEX matches E2E test names (for example 'sanity|touch'). The smoke and two-player tests are
  added, except under --fix.

On a clean, committed head whose branch has an open pull request, a passing run comments a test:pr record there
(the commit, its stable patch id and the E2E selection): the merge gate needs it. When the pull request already
has a record for the same patch and selection, the run is skipped, so a rebase that leaves the patch alone needs
no rerun. --force runs anyway; --no-record neither skips nor posts. A --fix run posts a record only when the
newest record is for REVIEWED_SHA's patch, since it tests only the delta on top of that run; it never skips.
Before browser tests it stops when another pull request that conflicts with this one was reviewed clean first
(tools/merge-order.sh): that one merges first, and this run would be thrown away. It stops as well when this branch conflicts with main. --ignore-order runs anyway.
It stops before any test when the description of the pull request links no issue, since the merge would be refused.
--log FILE sends the full output to FILE and prints only the stages and the closing summary.
EOF
}

fix=false
reviewed_sha=
full_selection=
force=false
record=true
ignore_order=false
log=
stop=false
wait_s=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --fix)
      [ "$#" -ge 2 ] || {
        usage >&2
        exit 2
      }
      fix=true
      reviewed_sha=$2
      shift 2
      ;;
    --full-selection)
      [ "$#" -ge 2 ] || {
        usage >&2
        exit 2
      }
      full_selection=$2
      shift 2
      ;;
    --force)
      force=true
      shift
      ;;
    --no-record)
      record=false
      shift
      ;;
    --ignore-order)
      ignore_order=true
      shift
      ;;
    --log)
      [ "$#" -ge 2 ] || {
        usage >&2
        exit 2
      }
      log=$2
      shift 2
      ;;
    --stop)
      stop=true
      shift
      ;;
    --wait)
      wait_s=570
      shift
      case "${1:-}" in
        '' | -*) ;;
        *[!0-9]*) usage >&2; exit 2 ;;
        *) wait_s=$1; shift ;;
      esac
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
done

# The start time tells a run from a later process that got the same number.
# Linux's /proc value holds when the clock is stepped; macOS ps pads lstart with spaces, which read would drop.
started() {
  if [ -r "/proc/$1/stat" ]; then
    sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20
  else
    LC_ALL=C TZ=UTC0 ps -o lstart= -p "$1" 2>/dev/null | sed 's/ *$//'
  fi
}
run_file=$(git rev-parse --absolute-git-dir)/test-pr.pid
find_run() {
  running=
  [ -f "$run_file" ] || return 0
  { read -r run_pid && read -r run_started; } <"$run_file" || run_pid=
  [ -n "$run_pid" ] && [ "$(started "$run_pid")" = "$run_started" ] || return 0
  # An ended run whose parent has not collected it yet is still listed, as a zombie.
  case $(ps -o stat= -p "$run_pid" 2>/dev/null) in '' | Z*) ;; *) running=$run_pid ;; esac
}
find_run
if [ -n "$wait_s" ]; then
  waited=0
  # A run started just before this needs a moment to note itself.
  while [ -z "$running" ] && [ "$waited" -lt 10 ] && [ "$waited" -lt "$wait_s" ]; do
    sleep 1
    waited=$((waited + 1))
    find_run
  done
  while [ -n "$running" ] && [ "$waited" -lt "$wait_s" ]; do
    sleep 1
    waited=$((waited + 1))
    find_run
  done
  if [ -n "$running" ]; then
    printf 'test:pr: the run (pid %s) is still going after %s s; wait again with --wait\n' "$running" "$waited"
    exit 124
  fi
  [ -f "$run_file" ] || { printf 'test:pr: no run was started in this checkout\n' >&2; exit 2; }
  run_log=$(sed -n 's/^log //p' "$run_file")
  run_exit=$(sed -n 's/^exit //p' "$run_file")
  run_head=$(sed -n 's/^head //p' "$run_file")
  [ -z "$run_log" ] || [ ! -f "$run_log" ] || tail -n 15 "$run_log"
  case "$run_exit" in '' | 129 | 130 | 143) printf 'test:pr: the run was stopped before it ended\n' >&2; exit 1 ;; esac
  printf 'test:pr: the run of %s ended with exit %s\n' "$run_head" "$run_exit"
  [ "$run_head" = "$(git rev-parse HEAD)" ] ||
    { printf 'test:pr: that is not the commit checked out now, so no run of this one has started\n' >&2; exit 2; }
  exit "$run_exit"
fi

# Freezes each process before looking for its children, so none can start another or go on to its next stage.
freeze() {
  kill -STOP "$1" 2>/dev/null || return 0
  printf '%s\n' "$1"
  for child in $(pgrep -P "$1"); do
    freeze "$child"
  done
}
# A zombie has ended, though kill -0 still finds it.
alive() {
  for one in "$@"; do
    case $(ps -o stat= -p "$one" 2>/dev/null) in
      '' | Z*) ;;
      *) printf '%s\n' "$one" ;;
    esac
  done
}
if [ "$stop" = true ]; then
  if [ -z "$running" ]; then
    printf 'test:pr: no run is going in this checkout\n'
    exit 0
  fi
  command -v pgrep >/dev/null || { printf 'test:pr: pgrep is needed to find what the run started\n' >&2; exit 2; }
  tree=$(freeze "$running")
  kill $tree 2>/dev/null || true
  kill -CONT $tree 2>/dev/null || true
  left=$tree
  tries=0
  while [ -n "$left" ] && [ "$tries" -lt 20 ]; do
    sleep 1
    left=$(alive $left)
    tries=$((tries + 1))
  done
  if [ -n "$left" ]; then
    kill -9 $left 2>/dev/null || true
    sleep 1
    left=$(alive $left)
  fi
  if [ -n "$left" ]; then
    printf 'test:pr: could not stop these processes of the run: %s\n' "$(echo $left)" >&2
    exit 1
  fi
  printf 'test:pr: stopped the run (pid %s) and everything it started\n' "$running"
  exit 0
fi
if [ -n "$running" ]; then
  printf 'test:pr: a run is already going in this checkout (pid %s); wait for it, or stop it with --stop\n' "$running" >&2
  exit 2
fi
case "$log" in '' | /*) run_log=$log ;; *) run_log=$PWD/$log ;; esac
printf '%s\n%s\nlog %s\nhead %s\n' "$$" "$(started "$$")" "$run_log" "$(git rev-parse HEAD)" >"$run_file"
note_exit='printf "exit %s\n" "$?" >>"$run_file"'
trap "$note_exit" EXIT
# A signal to this shell alone waits for the running stage, so --stop can still find it; EXIT traps then run in dash too.
# INT does not wait for the background unit tests: background jobs ignore it, so Ctrl-C would hang.
wait_unit='[ -z "${unit_pid:-}" ] || wait "$unit_pid" || true'
trap "$wait_unit; exit 129" HUP
trap 'exit 130' INT
trap "$wait_unit; exit 143" TERM

# say prints a line that belongs on the terminal; with --log everything else goes only to the log.
exec 3>&1
if [ -n "$log" ]; then
  : >"$log"
  # A log inside the work tree would leave it unclean, so the run could pass with no record.
  [ -z "$(git status --porcelain -- "$log" 2>/dev/null)" ] ||
    { printf 'test:pr: --log %s is inside the work tree and not ignored; put the log outside the repository\n' "$log" >&2; rm -f "$log"; exit 2; }
  exec >>"$log" 2>&1
fi
say() {
  printf '%s\n' "$*"
  [ -z "$log" ] || printf '%s\n' "$*" >&3
}

# Left over in the shell, these would shrink the checks that a record vouches for.
unset CHECK_PART UNIT_PART LEVI_CHECKED_BUILD
root=$(git rev-parse --show-toplevel)
GH_LIST_WHO=test:pr
. "$root/tools/gh-list.sh"
. "$root/tools/t0-gate.sh"
if [ "$fix" = true ]; then
  git -C "$root" cat-file -e "$reviewed_sha^{commit}"
  if ! git -C "$root" merge-base --is-ancestor "$reviewed_sha" HEAD; then
    want=$(git -C "$root" show --binary "$reviewed_sha" | git -C "$root" patch-id --verbatim | cut -d' ' -f1)
    [ -n "$want" ] || { say "test:fix: $reviewed_sha has no patch of its own (a merge or empty commit); run a full npm run test:pr" >&2; exit 2; }
    twin=
    for candidate in $(git -C "$root" rev-list --no-merges origin/main..HEAD); do
      id=$(git -C "$root" show --binary "$candidate" | git -C "$root" patch-id --verbatim | cut -d' ' -f1)
      [ "$id" = "$want" ] && twin=$candidate && break
    done
    if [ -z "$twin" ]; then
      say "test:fix: $reviewed_sha is not in HEAD's history and no commit on this branch has its patch (amended, changed in a rebase or dropped); run a full npm run test:pr" >&2
      exit 2
    fi
    say "test:fix: $reviewed_sha was rebased; following its twin $twin"
    reviewed_sha=$twin
  fi
  base=$reviewed_sha
else
  base=origin/main
fi
tested_sha=$(git -C "$root" rev-parse HEAD)
# Prints the reasons in test-record.sh's error output FILE, each after the first on its own indented line.
record_errors() {
  sed -n '/; trying again in /d; s/^test-record: //p' "$1" | sed '2,$s/^/  /'
}
# The tests have not started, so an outage here costs nothing: without the records the run could repeat a passed one or not count.
stop_if_down() {
  [ "$1" = 75 ] || return 0
  say "test:pr: no test was run: $(record_errors "$2")" >&2
  say 'test:pr: run the same command again in a few minutes (--no-record runs without the records)' >&2
  rm -f "$2"
  exit 2
}
record_note='not posted (--no-record)'
fixed_selection=
fixed_untested=
if [ "$record" = true ] && [ "$fix" = true ]; then
  # Exit 1 means no matching record; any other failure (dirty tree, no pull request) says why on stderr.
  err=$(mktemp)
  rc=0
  fixed_selection=$(sh "$root/tools/test-record.sh" selection-of "$reviewed_sha" 2>"$err") || rc=$?
  stop_if_down "$rc" "$err"
  fixed_untested=$(printf '%s\n' "$fixed_selection" | sed -n 2p)
  fixed_selection=$(printf '%s\n' "$fixed_selection" | sed -n 1p)
  if [ "$rc" != 0 ]; then
    record=false
    record_note="not posted: the newest test:pr record is not for $reviewed_sha's patch, so a full npm run test:pr is needed"
    [ "$rc" = 1 ] || record_note="not posted: $(record_errors "$err")"
  fi
  rm -f "$err"
fi
if [ "$record" = true ] && ! record_note=$(sh "$root/tools/test-record.sh" patch 2>&1 >/dev/null); then
  record=false
  record_note="not posted: ${record_note#test-record: }"
elif [ "$record" = true ]; then
  record_note='not posted (the run did not pass)'
fi

# Settle the E2E selection before T0, so a FULL answer without --full-selection stops in seconds, not after the build.
sh "$root/tools/ensure-game-deps.sh"
# A stale origin/main (after open-pr.sh rebased onto another remote) makes every file main gained look changed.
sh "$root/tools/sync-main.sh"
selection=$(cd "$root/game" && sh tests/e2e/affected.sh "$base" | tail -n 1)
if [ "$selection" = FULL ] && [ -z "$full_selection" ]; then
  full_selection=$(cd "$root/game" && sh tests/e2e/affected.sh "$base" | sed -n 's/^FALLBACK="\(.*\)"$/\1/p' | tail -n 1)
  if [ -z "$full_selection" ]; then
    say 'test:pr: test:affected answered FULL and gave no fallback; pass --full-selection REGEX naming the E2E tests for the changed files (see tools/pr.sh --help)' >&2
    exit 2
  fi
  say "test:pr: test:affected answered FULL; no --full-selection given, so running the smoke set plus the tests mapped to changed files: $full_selection"
fi
recorded_selection=${selection:-none}
[ "$selection" != FULL ] || recorded_selection=$full_selection

if [ "$record" = true ]; then
  rc=0
  unlinked=$(sh "$root/tools/test-record.sh" linked 2>&1 >/dev/null) || rc=$?
  if [ "$rc" = 3 ]; then
    say "test:pr: no test was run: ${unlinked#test-record: }" >&2
    exit 2
  fi
fi

if [ "$record" = true ] && [ "$fix" = false ] && [ "$force" = false ]; then
  err=$(mktemp)
  rc=0
  url=$(sh "$root/tools/test-record.sh" find "$recorded_selection" 2>"$err") || rc=$?
  stop_if_down "$rc" "$err"
  rm -f "$err"
  if [ "$rc" = 0 ]; then
    earlier_untested=$(printf '%s\n' "$url" | sed -n 2p)
    say "test:pr: PASSED earlier on this patch with the same selection ($(printf '%s\n' "$url" | sed -n 1p)); skipped. --force runs it again."
    [ -z "$earlier_untested" ] || say "test:pr: NOT TESTED in that run: $earlier_untested"
    exit 0
  fi
fi

if [ "$record" = true ] && [ "$fix" = false ] && [ "$ignore_order" = false ] && [ "$recorded_selection" != NONE ]; then
  rc=0
  order=$(sh "$root/tools/merge-order.sh" 2>&1) || rc=$?
  case "$rc" in
    0) [ -z "$order" ] || say "$order" >&2 ;;
    3)
      say "$order" >&2
      say 'test:pr: no test was run (see above); --ignore-order runs now, for when the other pull request is stuck' >&2
      exit 3
      ;;
    *) say "test:pr: warning: could not tell whether another pull request goes first, so running anyway: $order" >&2 ;;
  esac
fi

# A change with no file under game/ (tools, docs, rules, workflows) cannot change the game, so T0 skips its
# type-checks, build and unit tests, and test:affected answers NONE, which runs no browser test. A script that a
# game unit test names (tools/release-notes.mjs) counts as game code, since only those unit tests check it.
from=$(git -C "$root" merge-base "$base" HEAD)
game_changed=false
for file in $({ git -C "$root" diff --name-only --no-renames "$from"; git -C "$root" ls-files --others --exclude-standard; }); do
  case "$file" in
    game/*) game_changed=true ;;
    tools/*)
      # covers-unit.mjs names tool paths only as test:affected fixtures, so it does not count.
      for unit in "$root"/game/tests/*-unit.mjs; do
        [ "${unit##*/}" != covers-unit.mjs ] || continue
        ! grep -qF "$file" "$unit" || game_changed=true
      done
      ;;
  esac
  [ "$game_changed" = false ] || break
done

start_why=$({ git -C "$root" diff --name-only --no-renames "$from"; git -C "$root" ls-files --others --exclude-standard; } |
  grep -Ex 'game/(package-lock\.json|vite\.config\.ts)' | paste -s -d' ' -)
start_state='did not run'

t0_kind='T0 full'
[ "$game_changed" = true ] || t0_kind='T0 no-game'
t0_state=passed
unit_state='did not run'
e2e_state='did not run'
retried=
untested=
overweight=

summary() {
  say ''
  say '--- test:pr summary ---'
  say "$t0_kind: $t0_state"
  say "unit and tools tests: $unit_state"
  [ -z "$start_why" ] || say "start check: $start_state"
  say "E2E ($recorded_selection): $e2e_state"
  [ -z "$retried" ] || say "passed on retry: $retried"
  [ -z "$untested" ] || say "NOT TESTED (skipped): $untested"
  [ -z "$overweight" ] || say "OVER A WEIGHT LIMIT (not failed; see docs/agent-testing.md): $overweight"
  say "record: $record_note"
  [ -z "$log" ] || say "full log: $log"
  say "$1"
}

if [ -n "$start_why" ]; then
  if ! tools_note=$(node "$root/tools/build-tools-ready.mjs"); then
    t0_state='did not run'
    start_state="cannot run: ${tools_note:-see the error above}"
    summary 'test:pr: FAILED: the changed build tools are not installed (see the start check above)'
    exit 1
  fi
  untested=$(printf '%s\n' "$tools_note" | paste -s -d'|' - | sed 's/|/ | /g')
fi

# The "T0" check of .github/workflows/t0.yml runs tools/check.sh on GitHub's free runners, on exactly the head
# commit. When its newest run passed for this commit (pushed, clean tree), run neither T0 nor the unit tests again;
# while it runs, do the browser tests first and read its answer then (ci_t0=later). --force reruns. A change to the
# workflows or to check.sh itself never skips, since that change could make the check green without running the checks.
ci_t0=false
ci_why=
if [ "$force" = true ]; then
  ci_why='--force'
elif [ -n "$(git -C "$root" status --porcelain)" ]; then
  ci_why='the work tree has uncommitted files'
elif git -C "$root" diff --name-only "$from" | grep -Eq '^(\.github/workflows/|tools/check\.sh$)'; then
  ci_why='the change touches the workflows or tools/check.sh'
else
  ci_head=$(git -C "$root" rev-parse HEAD)
  ci_result=$(t0_newest '{owner}/{repo}' "$ci_head" 2>&1) || ci_result="unreadable: $(printf '%s' "$ci_result" | head -n 1)"
  case "$ci_result" in
    'success '*) ci_t0=true ;;
    'queued '*|'in_progress '*|'waiting '*|'requested '*|'pending '*) ci_t0=later ;;
    unreadable*) ci_why="the newest T0 check on GitHub for this commit is $ci_result" ;;
    *) ci_why="the newest T0 check on GitHub for this commit is: ${ci_result%% *}" ;;
  esac
fi
if [ "$ci_t0" = true ]; then
  t0_kind='T0 (CI)'
  say "test:pr: T0 skipped: the T0 check on GitHub passed for $(git -C "$root" rev-parse --short HEAD), the commit under test. --force runs it here too."
elif [ "$ci_t0" = later ]; then
  t0_kind='T0 (CI)'
  t0_state='still running on GitHub'
  unit_state='still running on GitHub (T0)'
  say "test:pr: T0 is running on GitHub for this commit; its answer is read after the browser tests. --force runs it here."
else
  say "test:pr: T0 runs here ($ci_why)"
fi

say "test:pr: $t0_kind (format, lint, type-checks, build)"
if [ "$ci_t0" != false ]; then
  :
elif [ "$game_changed" = true ]; then
  sh "$root/tools/check.sh" --build-only || t0_state=FAILED
  export LEVI_CHECKED_BUILD=1
else
  printf 'test:pr: no file under game/ changed; skipping the game type-checks, build and unit tests\n'
  sh "$root/tools/check.sh" --no-game || t0_state=FAILED
fi
if [ "$t0_state" = FAILED ]; then
  summary 'test:pr: T0 FAILED (see above)'
  exit 1
fi
[ "$game_changed" = true ] || [ "$ci_t0" != false ] || unit_state='passed (tools tests, in T0)'

# The unit tests never compile a shader, so a changed one can break an art style unseen.
say 'test:pr: art style shaders'
if ! (cd "$root/game" && node tests/e2e/art-shaders.mjs --since "$base"); then
  summary 'test:pr: art style shaders FAILED (see above)'
  exit 1
fi

say 'test:pr: weight of the game (draw calls, triangles, new objects, memory, download)'
weight_rc=0
not_mine=$(mktemp)
(cd "$root/game" && node tests/e2e/weight.mjs --since "$base" --not-mine "$not_mine") || weight_rc=$?
overweight=$(paste -s -d'|' "$not_mine" | sed 's/|/ | /g')
rm -f "$not_mine"
if [ "$weight_rc" != 0 ]; then
  summary 'test:pr: weight of the game FAILED (see above)'
  exit 1
fi

# Neither T0 nor the browser tests open the build that goes live, and `Check main` does so only after the merge.
if [ -n "$start_why" ]; then
  say "test:pr: start check of the built game ($start_why changed)"
  start_state=passed
  if [ "${LEVI_CHECKED_BUILD:-}" != 1 ] && ! (cd "$root/game" && npx vite build); then
    start_state='FAILED: the build (see above)'
  else
    start_log=$(mktemp)
    { (cd "$root/game" && node tests/e2e/start-check.mjs) || echo 'start-check: FAILED'; } 2>&1 | tee "$start_log"
    if grep -q '^start-check: FAILED' "$start_log"; then
      start_state='FAILED: the built game does not start (see above)'
    elif first_try=$(sed -n 's/^start-check: first try: //p' "$start_log" | paste -s -d'|' - | sed 's/|/ | /g') && [ -n "$first_try" ]; then
      start_state="passed only on the second try; the first: $first_try"
      untested="${untested:+$untested | }start check, first try failed: $first_try"
    fi
    rm -f "$start_log"
  fi
  if [ "${start_state#FAILED}" != "$start_state" ]; then
    summary 'test:pr: start check FAILED (see above)'
    exit 1
  fi
fi

# The E2E run's output is kept to find the tests that failed in the pool and passed on their one rerun, alone.
e2e_log=$(mktemp)
e2e_rc=$(mktemp)
unit_log=$(mktemp)
unit_rc=$(mktemp)
record_err=$(mktemp)
trap "$note_exit"'; rm -f "$e2e_log" "$e2e_rc" "$unit_log" "$unit_rc" "$record_err"' EXIT
# On a roomy machine (8+ cores) the unit tests run beside the browser tests: one browser leaves about 40% of the CPU
# idle. On a smaller one (the cloud container has 4 cores) they run first, alone: beside them the browser starved for
# CPU and memory and a page died with "Target crashed". Beside the browser their output is printed after the browser run.
unit_pid=
if [ "$ci_t0" = true ]; then
  unit_state='passed (T0 check on GitHub)'
elif [ "$ci_t0" = false ] && [ "$game_changed" = true ]; then
  cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
  if [ "$cores" -ge 8 ]; then
    { rc=0; UNIT_JOBS=$((cores - 2)) sh "$root/tools/check.sh" --tests-only >"$unit_log" 2>&1 || rc=$?; echo "$rc" >"$unit_rc"; } &
    unit_pid=$!
  else
    say 'test:pr: unit tests first, alone (fewer than 8 cores)'
    rc=0
    sh "$root/tools/check.sh" --tests-only >"$unit_log" 2>&1 || rc=$?
    if [ "$rc" != 0 ]; then
      unit_state='FAILED (see the unit test output above)'
      cat "$unit_log"
      summary 'test:pr: unit tests FAILED'
      exit 1
    fi
    unit_state=passed
    grep -E '^(unit:|tools tests)' "$unit_log" || tail -n 3 "$unit_log"
  fi
fi
say "test:pr: E2E ($recorded_selection)$([ -z "$unit_pid" ] || echo ', with the unit tests beside it')"
{
  if [ "$fix" = true ]; then
    if [ -n "$full_selection" ]; then
      sh "$root/tools/run-e2e.sh" --affected --base "$reviewed_sha" --no-smoke --full-selection "$full_selection"
    else
      sh "$root/tools/run-e2e.sh" --affected --base "$reviewed_sha" --no-smoke
    fi
  elif [ -n "$full_selection" ]; then
    sh "$root/tools/run-e2e.sh" --affected --full-selection "$full_selection"
  else
    sh "$root/tools/run-e2e.sh" --affected
  fi
  echo $? > "$e2e_rc"
} 2>&1 | tee "$e2e_log"
e2e_ok=true
[ "$(cat "$e2e_rc")" = 0 ] || e2e_ok=false
# run.sh ends with "SUITE OK: ..." or "SUITE FAILED: ..." naming the failed, crashed and flaky tests.
e2e_state=$(sed -n -e 's/^SUITE OK: /OK: /p' -e 's/^SUITE FAILED: /FAILED: /p' "$e2e_log" | paste -s -d'|' - | sed 's/|/ | flag pass: /')
[ -n "$e2e_state" ] || e2e_state=$([ "$e2e_ok" = true ] && echo passed || echo 'FAILED before the suite ran')
retried=$(sed -n 's/^SUITE OK:.*; flaky: *\([^;]*\).*/\1/p' "$e2e_log" | paste -s -d' ' -)
skipped=$(sed -n -e 's/^skipped: //p' -e 's/^skipped part: //p' "$e2e_log" | awk '!seen[$0]++' | paste -s -d'|' - | sed 's/|/ | /g')
untested="$untested${untested:+${skipped:+ | }}$skipped"
if [ -n "$fixed_untested" ]; then
  untested="${untested:+$untested | }before the fix: $(printf '%s' "$fixed_untested" | sed 's/before the fix: //g')"
fi
if [ -n "$unit_pid" ]; then
  wait "$unit_pid" || true
  printf '\n--- unit tests and tools tests (ran beside the browser tests) ---\n'
  if [ "$(cat "$unit_rc")" = 0 ]; then
    unit_state=passed
    grep -E '^(unit:|tools tests)' "$unit_log" || tail -n 3 "$unit_log"
  else
    unit_state='FAILED (see the unit test output above)'
    cat "$unit_log"
    summary 'test:pr: unit tests FAILED'
    exit 1
  fi
fi
if [ "$e2e_ok" = false ]; then
  summary 'test:pr: E2E tests FAILED (see above)'
  exit 1
fi
if [ "$ci_t0" = later ]; then
  say 'test:pr: waiting for the T0 check on GitHub'
  t0_waits=${T0_WAITS:-45}
  while :; do
    ci_result=$(github_retry 'read the T0 check' t0_newest '{owner}/{repo}' "$ci_head") || ci_result=unreadable
    case "$ci_result" in
      'queued '*|'in_progress '*|'waiting '*|'requested '*|'pending '*) ;;
      *) break ;;
    esac
    [ "$t0_waits" -gt 0 ] || break
    t0_waits=$((t0_waits - 1))
    sleep "${T0_POLL_SECONDS:-20}"
  done
  t0_state=passed
  unit_state='passed (T0 check on GitHub)'
  case "$ci_result" in
    'success '*) ;;
    'failure '*|'timed_out '*)
      t0_state="FAILED on GitHub: ${ci_result##* }"
      unit_state='see the T0 check'
      summary 'test:pr: T0 FAILED on GitHub (see the link above)'
      exit 1
      ;;
    *)
      say "test:pr: GitHub gave no verdict (${ci_result%% *}); T0 runs here"
      t0_kind='T0 full'
      if ! sh "$root/tools/check.sh"; then
        t0_state=FAILED
        unit_state='see above'
        summary 'test:pr: T0 FAILED (see above)'
        exit 1
      fi
      unit_state=passed
      ;;
  esac
fi
if [ -n "$retried" ]; then
  # Passed on retry: counts as passed, but the pull request must say so (see docs/agent-testing-pr.md).
  printf 'test:pr: passed on retry: %s failed in the pool and passed or skipped on the one rerun, alone.\n' "$retried"
  printf 'test:pr: paste under Checks: "Passed on retry: %s (first run: <test>.try1.log; issue #N)"; for a test that skipped alone write "(skipped alone; issue #N)"\n' "$retried"
fi
if [ "$record" = true ]; then
  # A fix run's record carries the full run's selection with the delta's, so it stays apart from a full run's.
  [ "$fix" = false ] || recorded_selection="$fixed_selection, then fix since $(git -C "$root" rev-parse --short "$reviewed_sha"): $recorded_selection"
  if url=$(sh "$root/tools/test-record.sh" post "$tested_sha" "$recorded_selection" "$t0_kind" "$retried" "$untested" --confirm 2>"$record_err"); then
    record_note="posted $url"
  else
    record_note="not posted: $(record_errors "$record_err")"
  fi
fi
summary "test:pr: PASSED ($t0_kind, E2E: $recorded_selection)"
exit
}
