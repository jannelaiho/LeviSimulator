#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == --help || "${1:-}" == -h ]]; then
  cat <<'USAGE'
Install the game's dependencies, run tools/check.sh and write the verdict to $GITHUB_OUTPUT, for the "Check main" workflow.

Usage:
  tools/main-check.sh

Outputs: result (pass or fail) and lines (the failing checks, for tools/main-check-report.sh). When the dependencies cannot be
downloaded there is no result: that says nothing about main. Exits non-zero unless everything passed.
USAGE
  exit 0
fi

: "${GITHUB_OUTPUT:?run by the Check main workflow}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
log=$(mktemp)
trap 'rm -f "$log"' EXIT

verdict() {
  local end="lines-$RANDOM$RANDOM$RANDOM"
  {
    printf 'result=%s\nlines<<%s\n' "$1" "$end"
    [[ $1 == pass ]] || {
      # What failed comes first: with many failures the details are cut, never the names.
      grep -E '^(UNIT FAILED|TOOLS TEST FAILED|check\.sh: failed|main-check: )' "$log" | cut -c1-300 | head -n 20 || true
      grep -E '^FAIL|error TS[0-9]+|^npm (error|ERR!)' "$log" | cut -c1-300 | head -n 30 || true
    }
    printf '%s\n' "$end"
  } >>"$GITHUB_OUTPUT"
}

for try in 1 2 3; do
  rc=0
  (cd game && timeout -s KILL 300 npm ci) 2>&1 | tee "$log" || rc=$?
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
# KILL reaches the whole process group: a child that ignored a gentler signal would hold the pipe to tee open for ever.
timeout -s KILL "${MAIN_CHECK_LIMIT:-900}" sh tools/check.sh 2>&1 | tee "$log" || rc=$?
[[ $rc != 0 ]] || { verdict pass; exit 0; }
# timeout usually dies with the group it kills (137), but now and then lives to answer 124.
[[ $rc != 124 ]] || rc=137
[[ $rc != 137 ]] || echo 'main-check: the checks did not finish in time' | tee -a "$log"
verdict fail
exit "$rc"
