#!/bin/sh
set -eu

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
for test_file in "$root"/tools/tests/*_test.sh; do
  [ -f "$test_file" ] || continue
  printf 'Running %s\n' "${test_file##*/}"
  bash "$test_file" || { printf 'TOOLS TEST FAILED: %s\n' "${test_file##*/}"; exit 1; }
done
