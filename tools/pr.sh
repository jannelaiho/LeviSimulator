#!/bin/sh
set -eu
# The whole script is one block, so sh reads all of it before running any: editing it during a run cannot make the
# running copy continue from the wrong byte.
{

usage() {
  cat <<'EOF'
Run the browser-test gate for a pull request.

Usage:
  tools/pr.sh
  tools/pr.sh [--full-selection REGEX]
  tools/pr.sh --fix REVIEWED_SHA [--full-selection REGEX]

The default runs T0 and the affected E2E tests plus smoke once for the pull request.
A change with no file under game/ runs only formatting, lint and the tools tests, and no E2E test.
--fix reruns T0 and only E2E tests mapped to changes since REVIEWED_SHA, without smoke.
--full-selection names the tests for changed files when test:affected returns FULL.
EOF
}

fix=false
reviewed_sha=
full_selection=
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

root=$(git rev-parse --show-toplevel)
if [ "$fix" = true ]; then
  git -C "$root" cat-file -e "$reviewed_sha^{commit}"
  base=$reviewed_sha
else
  base=origin/main
fi

# Settle the E2E selection before T0, so a FULL answer without --full-selection stops in seconds, not after the build.
sh "$root/tools/ensure-game-deps.sh"
selection=$(cd "$root/game" && sh tests/e2e/affected.sh "$base" | tail -n 1)
if [ "$selection" = FULL ] && [ -z "$full_selection" ]; then
  printf 'test:pr: test:affected answered FULL; pass --full-selection with the tests for the changed files\n' >&2
  exit 2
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
if [ "$game_changed" = true ]; then
  sh "$root/tools/check.sh" --build-only
  export LEVI_CHECKED_BUILD=1
else
  printf 'test:pr: no file under game/ changed; skipping the game type-checks, build and unit tests\n'
  sh "$root/tools/check.sh" --no-game
fi
# The E2E run's output is kept to find the tests that failed in the pool and passed on their one rerun, alone.
e2e_log=$(mktemp)
e2e_rc=$(mktemp)
unit_log=$(mktemp)
unit_rc=$(mktemp)
trap 'rm -f "$e2e_log" "$e2e_rc" "$unit_log" "$unit_rc"' EXIT
# The unit tests run beside the browser tests: one browser leaves about 40% of the CPU idle, so this saves most of
# the unit tests' 40 s. Their output is printed after the browser run.
unit_pid=
if [ "$game_changed" = true ]; then
  # two unit workers on a 4-core box: the browser tests beside them time out when they are starved of CPU
  cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
  unit_jobs=$((cores > 4 ? cores - 2 : 2))
  { rc=0; UNIT_JOBS=$unit_jobs sh "$root/tools/check.sh" --tests-only >"$unit_log" 2>&1 || rc=$?; echo "$rc" >"$unit_rc"; } &
  unit_pid=$!
fi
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
if [ -n "$unit_pid" ]; then
  wait "$unit_pid" || true
  printf '\n--- unit tests and tools tests (ran beside the browser tests) ---\n'
  if [ "$(cat "$unit_rc")" = 0 ]; then grep -E '^(unit:|tools tests)' "$unit_log" || tail -n 3 "$unit_log"; else cat "$unit_log"; printf 'test:pr: unit tests FAILED\n'; exit 1; fi
fi
[ "$e2e_ok" = true ] || { printf 'test:pr: E2E tests FAILED (see above)\n'; exit 1; }
retried=$(sed -n 's/^SUITE OK:.*; flaky: *\([^;]*\).*/\1/p' "$e2e_log" | tail -n 1)
if [ -n "$retried" ]; then
  # Passed on retry: counts as passed, but the pull request must say so (see "Passed on retry" in CLAUDE.md).
  printf 'test:pr: PASSED ON RETRY: %s failed in the pool and passed on the one rerun, alone.\n' "$retried"
  printf 'test:pr: paste under Checks: "Passed on retry: %s (first run: <test>.try1.log; issue #N)"\n' "$retried"
fi
printf 'test:pr: PASSED (%s, E2E: %s)\n' "$([ "$game_changed" = true ] && echo 'T0 full' || echo 'T0 no-game')" "${selection:-none}"
exit
}
