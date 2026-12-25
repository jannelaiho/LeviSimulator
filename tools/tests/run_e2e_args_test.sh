#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL $*" >&2
  exit 1
}

# Refused before anything is built, also for a path relative to where the command was given.
: >"$tmp/step.mjs"
status=0
out=$(cd "$tmp" && bash "$root/tools/run-e2e.sh" --players 1 --steps step.mjs 2>&1) || status=$?
[ "$status" = 2 ] || fail "a file as --steps ended with $status: $out"
[ "$out" = "e2e: --steps takes a folder, not a file: $tmp/step.mjs" ] || fail "a file as --steps said: $out"
