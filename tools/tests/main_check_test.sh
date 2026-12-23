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
case "$*" in
  'vite build') echo built >>"$RAN"; [ -z "${BAD_BUILD:-}" ] ;;
  *) [ -z "${NO_BROWSER:-}" ] ;;
esac
MOCK
cat >"$tmp/bin/node" <<'MOCK'
#!/bin/sh
echo "${1##*/}" >>"$RAN"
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
export PATH="$tmp/bin:$PATH" TRIES="$tmp/tries" GITHUB_OUTPUT="$tmp/out" RAN="$tmp/ran" MAIN_CHECK_PAUSE=0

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
check 0 'result=pass' 1 '[ -z "$CHECK_PART" ]'
check 1 'result=fail' 1 "$many"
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

# The parts together do what one run does, and each writes its own output.
part() { # part, exit code, output, what ran
  local status=0
  : >"$TRIES"; : >"$GITHUB_OUTPUT"; : >"$RAN"
  printf '%s\n' 'echo "check $CHECK_PART" >>"$RAN"; exit "${CHECK_RC:-0}"' >"$tmp/tools/check.sh"
  "$tmp/tools/main-check.sh" "$1" >"$tmp/log" 2>&1 || status=$?
  [[ $status == "$2" && $(grep -v lines- "$GITHUB_OUTPUT" | paste -s -d' ' -) == "$3" && $(paste -s -d' ' - <"$RAN") == "$4" ]] || {
    cat "$tmp/log" "$GITHUB_OUTPUT" "$RAN" >&2; echo "FAIL main-check $1: exit $status, expected $2" >&2; exit 1; }
}
part 1/3 0 pass 'check 1/3'
grep -q '^part_1_3<<' "$GITHUB_OUTPUT"
part rest 0 pass 'check rest'
part shaders 0 pass art-shaders.mjs
part start 0 pass 'built start-check.mjs'
CHECK_RC=1 part rest 1 fail 'check rest'
BAD_BUILD=1 part start 1 'fail main-check: vite build failed' built
BAD_STYLE=kunta part shaders 1 'fail art-shaders: kunta: FAILED: undeclared identifier main-check: art style shaders failed' art-shaders.mjs
! "$tmp/tools/main-check.sh" units 2>/dev/null || { echo 'FAIL main-check: took an unknown part' >&2; exit 1; }

join() { # exit code, result, parts, result of their job
  local status=0
  : >"$GITHUB_OUTPUT"
  PARTS=$3 PARTS_RESULT=$4 "$tmp/tools/main-check.sh" join >"$tmp/log" 2>&1 || status=$?
  [[ $status == "$1" && $(sed -n 's/^result=//p' "$GITHUB_OUTPUT") == "$2" ]] || {
    cat "$tmp/log" "$GITHUB_OUTPUT" >&2; echo "FAIL main-check join $3 $4: exit $status, expected $1" >&2; exit 1; }
}
every='{"part_rest":"pass","part_1_3":"pass","part_2_3":"pass","part_3_3":"pass","part_shaders":"pass","part_start":"pass"}'
join 0 pass "$every" success
for one in rest 1_3 2_3 3_3 shaders start; do
  join 1 '' "$(jq -c "del(.part_$one)" <<<"$every")" success
  join 1 '' "$(jq -c ".part_$one = \"\"" <<<"$every")" success
  grep -Fq "no verdict from: part_$one" "$tmp/log"
done
join 1 fail '{"part_rest":"pass","part_1_3":"fail\nFAIL a detail\nUNIT FAILED: x-unit.mjs","part_start":"fail\nmain-check: the built game does not start"}' failure
[[ $(grep -v lines "$GITHUB_OUTPUT" | paste -s -d'|' -) == 'result=fail|UNIT FAILED: x-unit.mjs|main-check: the built game does not start|FAIL a detail' ]] || { cat "$GITHUB_OUTPUT" >&2; echo 'FAIL main-check join: the names do not come first' >&2; exit 1; }
join 1 fail '{"part_rest":"fail"}' failure
join 1 '' "$every" failure
join 1 '' '{}' success
join 1 '' "$every" cancelled
printf '%s\n' 'PASS main-check runs in parts, and joins them to a pass only when every part passed'
