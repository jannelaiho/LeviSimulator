#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
e2e=$tmp/e2e
mkdir -p "$e2e/tests"
cp "$root/game/tests/e2e/run.sh" "$root/game/tests/e2e/known.mjs" "$e2e/"
: >"$e2e/preload.mjs"
: >"$e2e/known-failures.txt"
# run.sh only asks curl whether the server answers
mkdir "$tmp/bin"
printf '#!/bin/sh\n' >"$tmp/bin/curl"
chmod +x "$tmp/bin/curl"
fail() {
  printf 'FAIL e2e run.sh, %s: %s. It printed:\n' "$step" "$1" >&2
  sed 's/^/  | /' "$tmp/output" >&2
  exit 1
}
suite() {
  step=$1
  printf 'console.log(%s);\n' "${@:2}" >"$tmp/script.mjs"
  PATH=$tmp/bin:$PATH E2E_ONEOFF=$tmp/script.mjs E2E_OUT=$tmp/out sh "$e2e/run.sh" http://server.invalid 1 >"$tmp/output" 2>&1 ||
    fail 'expected exit 0'
}
prints() { grep -Fxq -- "$1" "$tmp/output" || fail "no line \"$1\""; }

suite 'a whole test' '"PASS one"' '"ALL OK"'
prints 'SUITE OK: tests: 1 passed, 0 failed, 0 skipped'

suite 'a test with skipped parts' '"PASS one"' '"SKIPPED PART no lock here: lock checks"' '"SKIPPED PART no deer"' '"ALL OK"'
prints 'SUITE OK: tests: 1 passed, 0 failed, 0 skipped; skipped parts: oneoff(2)'
prints 'skipped part: oneoff: no lock here: lock checks'
prints 'skipped part: oneoff: no deer'
echo 'PASS the e2e suite line counts the parts a test skipped'

suite 'a skipped test' '"PASS one"' '"SKIP no relay"'
prints 'SUITE OK: tests: 0 passed, 0 failed, 1 skipped'
prints 'skipped: oneoff: no relay'

needs() {
  step="--needs relay for $1"
  ONLY=$1 sh "$root/game/tests/e2e/run.sh" --needs relay >"$tmp/output" 2>&1 || fail 'expected exit 0'
  [[ $(cat "$tmp/output") == "$2" ]] || fail "expected \"$2\""
}
needs '^voice$' voice
needs 'sanity|voice' voice
needs 'sanity|touch' ''
echo 'PASS the runner knows that the voice test needs a relay'
