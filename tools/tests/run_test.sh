#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/tools/tests"
cp "$root/tools/tests/run.sh" "$tmp/tools/tests/"
fail() {
  printf 'FAIL run.sh, %s: %s. It printed:\n' "$step" "$1" >&2
  sed 's/^/  | /' "$tmp/output" >&2
  exit 1
}
run() {
  step=$1
  status=0
  sh "$tmp/tools/tests/run.sh" >"$tmp/output" 2>&1 || status=$?
}
exits() { [[ $status == "$1" ]] || fail "expected exit $1, got $status"; }
prints() { grep -Fxq -- "$1" "$tmp/output" || fail "no line \"$1\""; }

run 'no test files'
[[ $status != 0 ]] || fail 'expected a failure, got exit 0'

echo 'echo fine' >"$tmp/tools/tests/a_test.sh"
run 'one passing test'
exits 0
prints 'Running a_test.sh'

echo '[ "$(git config gc.auto)" = 0 ]' >"$tmp/tools/tests/a_test.sh"
unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0
run 'a test in which git may start its clean-up in the background'
exits 0
echo 'echo fine' >"$tmp/tools/tests/a_test.sh"

echo 'echo the reason; exit 3' >"$tmp/tools/tests/b_test.sh"
run 'one passing and one failing test'
exits 1
prints fine
prints 'the reason'
prints 'TOOLS TEST FAILED: b_test.sh'
count=$(grep -c 'TOOLS TEST FAILED' "$tmp/output" || true)
[[ $count == 1 ]] || fail "expected 1 failed test, got $count"

echo 'kill -9 $PPID' >"$tmp/tools/tests/b_test.sh"
run 'a test that kills its runner'
exits 1
prints 'TOOLS TEST FAILED: b_test.sh (did not finish)'
echo 'PASS the tools tests fail when one fails, does not finish or none is found'
