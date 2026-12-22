#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/tools/tests"
cp "$root/tools/tests/run.sh" "$tmp/tools/tests/"
run() {
  local expected=$1 status=0
  sh "$tmp/tools/tests/run.sh" >"$tmp/output" 2>&1 || status=$?
  [[ $status == "$expected" ]] || { cat "$tmp/output" >&2; echo "FAIL run.sh: expected $expected, got $status" >&2; exit 1; }
}
run_none() {
  local status=0
  sh "$tmp/tools/tests/run.sh" >"$tmp/output" 2>&1 || status=$?
  [[ $status != 0 ]] || { echo 'FAIL run.sh passed without a test' >&2; exit 1; }
}
run_none
echo 'echo fine' >"$tmp/tools/tests/a_test.sh"
run 0
grep -Fxq 'Running a_test.sh' "$tmp/output"
echo 'echo the reason; exit 3' >"$tmp/tools/tests/b_test.sh"
run 1
grep -Fxq fine "$tmp/output"
grep -Fxq 'the reason' "$tmp/output"
grep -Fxq 'TOOLS TEST FAILED: b_test.sh' "$tmp/output"
[[ $(grep -c 'TOOLS TEST FAILED' "$tmp/output") == 1 ]]
echo 'kill -9 $PPID' >"$tmp/tools/tests/b_test.sh"
run 1
grep -Fxq 'TOOLS TEST FAILED: b_test.sh (did not finish)' "$tmp/output"
echo 'PASS the tools tests fail when one fails, does not finish or none is found'
