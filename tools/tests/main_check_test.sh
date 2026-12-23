#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/tools" "$tmp/game"
cp "$root/tools/main-check.sh" "$tmp/tools/"
cat >"$tmp/bin/npm" <<'MOCK'
#!/bin/sh
echo try >>"$TRIES"
[ -z "${NPM_CODE:-}" ] || [ "$(wc -l <"$TRIES")" -gt "${NPM_FAILS:-99}" ] || { echo "npm error code $NPM_CODE" >&2; exit 1; }
MOCK
cat >"$tmp/bin/npx" <<'MOCK'
#!/bin/sh
[ -z "${NO_BROWSER:-}" ]
MOCK
cat >"$tmp/bin/node" <<'MOCK'
#!/bin/sh
case "${PWD##*/} $1" in
  'game tests/e2e/art-shaders.mjs')
    [ -z "${SLOW_STYLE:-}" ] || sleep 30
    [ -z "${BAD_STYLE:-}" ] || { echo "art-shaders: $BAD_STYLE: FAILED: undeclared identifier"; exit 1; } ;;
  'game tests/e2e/start-check.mjs')
    [ -z "${SLOW_START:-}" ] || sleep 30
    [ -z "${BAD_START:-}" ] || { echo "start-check: FAILED: $BAD_START"; exit 1; } ;;
  *) exit 9 ;;
esac
MOCK
chmod +x "$tmp/bin/npm" "$tmp/bin/npx" "$tmp/bin/node"
export PATH="$tmp/bin:$PATH" TRIES="$tmp/tries" GITHUB_OUTPUT="$tmp/out" MAIN_CHECK_PAUSE=0

check() { # exit code, text in the outputs, tries, body of check.sh
  local status=0
  : >"$TRIES"; : >"$GITHUB_OUTPUT"
  printf '%s\n' "$4" >"$tmp/tools/check.sh"
  "$tmp/tools/main-check.sh" >"$tmp/log" 2>&1 || status=$?
  [[ $status -eq $1 && $(wc -l <"$TRIES") -eq $3 ]] && grep -Fq -- "$2" "$GITHUB_OUTPUT" || {
    cat "$tmp/log" "$GITHUB_OUTPUT" >&2; echo "FAIL main-check: exit $status, expected $1 with \"$2\"" >&2; exit 1; }
}
check 0 'result=pass' 1 'echo "FAIL is only a word here"'
! grep -Fq 'only a word' "$GITHUB_OUTPUT" || { echo 'FAIL main-check: a passing run reported a failure line' >&2; exit 1; }
many='i=0; while [ $i -lt 60 ]; do echo "FAIL detail $i"; i=$((i + 1)); done; echo "UNIT FAILED: x-unit.mjs"; echo "TOOLS TEST FAILED: y_test.sh"; echo "check.sh: failed: unit tests" >&2; exit 1'
check 1 'result=fail' 1 "$many"
[[ $(sed -n 3p "$GITHUB_OUTPUT") == 'UNIT FAILED: x-unit.mjs' ]]
grep -Fxq 'TOOLS TEST FAILED: y_test.sh' "$GITHUB_OUTPUT"
[[ $(grep -c '^FAIL' "$GITHUB_OUTPUT") == 30 ]]
MAIN_CHECK_LIMIT=1 check 124 'main-check: the checks did not finish in time' 1 'sleep 5'
began=$SECONDS
MAIN_CHECK_LIMIT=1 check 124 'main-check: the checks did not finish in time' 1 '(trap "" TERM; sleep 30) & wait'
((SECONDS - began < 15)) || { echo 'FAIL main-check: a child that ignores the stop signal held the check up' >&2; exit 1; }
BAD_STYLE=kunta check 1 'art-shaders: kunta: FAILED: undeclared identifier' 1 ':'
grep -Fxq 'main-check: art style shaders failed' "$GITHUB_OUTPUT"
BAD_START='starting a trip: x is not a function' check 1 'start-check: FAILED: starting a trip: x is not a function' 1 ':'
grep -Fxq 'main-check: the built game does not start' "$GITHUB_OUTPUT"
SLOW_START=1 MAIN_CHECK_LIMIT=1 check 124 'main-check: the built game does not start' 1 ':'
SLOW_STYLE=1 MAIN_CHECK_LIMIT=1 check 124 'main-check: art style shaders failed' 1 ':'
: >"$TRIES"; : >"$GITHUB_OUTPUT"
NO_BROWSER=1 "$tmp/tools/main-check.sh" >/dev/null 2>&1 && exit 1
[[ ! -s $GITHUB_OUTPUT ]]
# A download that fails is tried again and says nothing about main; a lockfile that does not fit does.
began=$SECONDS
check 0 'result=pass' 1 'sleep 30 & echo done'
((SECONDS - began < 15)) || { echo 'FAIL main-check: a program left running held the check up' >&2; exit 1; }
NPM_CODE=ECONNRESET NPM_FAILS=2 check 0 'result=pass' 3 ':'
: >"$TRIES"; : >"$GITHUB_OUTPUT"
NPM_CODE=ECONNRESET "$tmp/tools/main-check.sh" >/dev/null 2>&1 && exit 1
[[ ! -s $GITHUB_OUTPUT ]]
NPM_CODE=EUSAGE check 1 'main-check: npm ci cannot install' 1 ':'
grep -Fxq 'result=fail' "$GITHUB_OUTPUT"
printf '%s\n' 'PASS main-check names what failed first, reports a hang or a broken lockfile and stays quiet about a failed download'
