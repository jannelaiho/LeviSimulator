#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == --help || "${1:-}" == -h ]]; then
  cat <<'USAGE'
Install the game's dependencies, run tools/check.sh, compile every art style's shaders, start the built game in a browser and write the verdict to $GITHUB_OUTPUT, for the "Check main" workflow.

Usage:
  tools/main-check.sh           everything, one after another
  tools/main-check.sh PART      one part: 1/3, 2/3, 3/3 (thirds of the unit tests), rest (the rest of tools/check.sh), shaders or start
  tools/main-check.sh join      one verdict from the parts: PARTS holds their outputs as JSON, PARTS_RESULT the result of their job

Outputs: result (pass or fail) and lines (the failing checks, for tools/main-check-report.sh). A part writes one output instead, part_1_3,
part_rest and so on, whose first line is pass or fail. When the dependencies or the browser cannot be downloaded there is no output: that
says nothing about main. Exits non-zero unless everything passed.
USAGE
  exit 0
fi

part=${1:-all}
case "$part" in
  all | rest | [1-9]/[1-9] | shaders | start | join) ;;
  *) echo "main-check: unknown part: $part" >&2; exit 2 ;;
esac
: "${GITHUB_OUTPUT:?run by the Check main workflow}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
log=$(mktemp)
trap 'rm -f "$log"' EXIT

# What failed comes first: with many failures the details are cut, never the names.
failures() {
  grep -E '^(UNIT FAILED|TOOLS TEST FAILED|check\.sh: failed|main-check: |art-shaders: .*FAILED|start-check: (FAILED|first try):)' "$log" | cut -c1-300 | head -n 20 || true
  grep -E '^FAIL|error TS[0-9]+|^npm (error|ERR!)' "$log" | cut -c1-300 | head -n 30 || true
}

verdict() {
  local end="lines-$RANDOM$RANDOM$RANDOM"
  {
    if [[ $part == all || $part == join ]]; then
      printf 'result=%s\nlines<<%s\n' "$1" "$end"
    else
      printf 'part_%s<<%s\n%s\n' "${part/\//_}" "$end" "$1"
    fi
    [[ $1 == pass ]] || failures
    printf '%s\n' "$end"
  } >>"$GITHUB_OUTPUT"
}

if [[ $part == join ]]; then
  jq -r '.[] | select(startswith("fail")) | sub("^fail\n?"; "")' <<<"${PARTS:?}" >"$log"
  if jq -e 'any(.[]; startswith("fail"))' <<<"$PARTS" >/dev/null; then
    cat "$log"
    verdict fail
    exit 1
  fi
  silent=$(jq -r '. as $said | "part_rest part_1_3 part_2_3 part_3_3 part_shaders part_start" | split(" ")[] | select($said[.] != "pass")' <<<"$PARTS")
  if [[ ${PARTS_RESULT:?} == success && -z $silent ]]; then
    verdict pass
    exit 0
  fi
  echo "main-check: no verdict from: ${silent:-the job of the parts} (it ended as $PARTS_RESULT); main was not checked" >&2
  exit 1
fi

# Runs a command for at most $1 seconds, then kills it and everything it started: a child that ignores the stop signal would hold
# the pipe to tee open for ever. Not every timeout(1) kills the whole group (Ubuntu 26.04's does not). Answers 124 when time ran out.
limited() {
  local limit=$1 pid end rc=0
  shift
  set -m
  "$@" &
  pid=$!
  set +m
  end=$((SECONDS + limit))
  while kill -0 "$pid" 2>/dev/null; do
    if ((SECONDS >= end)); then
      kill -KILL -- "-$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 0.2
  done
  wait "$pid" || rc=$?
  kill -KILL -- "-$pid" 2>/dev/null || true
  return "$rc"
}

for try in 1 2 3; do
  rc=0
  (cd game && limited 300 npm ci) 2>&1 | tee "$log" || rc=$?
  [[ $rc != 0 ]] || break
  # package.json and the lockfile disagree: two merges can cause that, and no retry helps.
  if grep -Eq '^npm (error|ERR!) code (EUSAGE|ERESOLVE|EINTEGRITY|EJSONPARSE|ETARGET|E404)' "$log"; then
    echo 'main-check: npm ci cannot install what package.json and the lockfile ask for' | tee -a "$log"
    verdict fail
    exit 1
  fi
  [[ $try != 3 ]] || { echo 'main-check: the dependencies could not be downloaded; main was not checked' >&2; exit 1; }
  sleep "$((${MAIN_CHECK_PAUSE:-15} * try))"
done

rc=0
: >"$log"
if [[ $part != shaders && $part != start ]]; then
  check_part=$part
  [[ $part != all ]] || check_part=
  CHECK_PART=$check_part limited "${MAIN_CHECK_LIMIT:-900}" sh tools/check.sh 2>&1 | tee "$log" || rc=$?
fi
# No unit test compiles a shader, so two merges can break an art style together unseen.
if [[ $rc == 0 && $part =~ ^(all|shaders|start)$ ]]; then
  cd game
  for try in 1 2 3; do
    browser=0
    limited 120 npx playwright install chromium-headless-shell || browser=$?
    [[ $browser != 0 ]] || break
    [[ $try != 3 ]] || { echo 'main-check: the browser could not be downloaded; main was not checked' >&2; exit 1; }
    sleep "$((${MAIN_CHECK_PAUSE:-15} * try))"
  done
  if [[ $part != start ]]; then
    limited "${MAIN_CHECK_LIMIT:-600}" node tests/e2e/art-shaders.mjs 2>&1 | tee "$log" || rc=$?
    [[ $rc == 0 ]] || echo 'main-check: art style shaders failed' | tee -a "$log"
  fi
  if [[ $rc == 0 && $part == start ]]; then
    limited "${MAIN_CHECK_LIMIT:-600}" npx vite build 2>&1 | tee "$log" || rc=$?
    [[ $rc == 0 ]] || echo 'main-check: vite build failed' | tee -a "$log"
  fi
  # A pass here is what puts the build live, and nothing later on the way opens the game.
  if [[ $rc == 0 && $part != shaders ]]; then
    limited "${MAIN_CHECK_LIMIT:-600}" node tests/e2e/start-check.mjs 2>&1 | tee "$log" || rc=$?
    [[ $rc == 0 ]] || echo 'main-check: the built game does not start' | tee -a "$log"
  fi
fi
[[ $rc != 0 ]] || { verdict pass; exit 0; }
[[ $rc != 124 ]] || echo 'main-check: the checks did not finish in time' | tee -a "$log"
verdict fail
exit "$rc"
