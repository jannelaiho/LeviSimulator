#!/bin/sh
set -eu

# The largest files start first, since they take longest. TOOLS_JOBS sets how many run at once.
# Each job prints with printf, not cat: cat can copy inside the kernel (copy_file_range, splice) without locking the
# shared file position, so two jobs printing at once into one log file overwrite each other.
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
jobs=${TOOLS_JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}
[ "$jobs" -le 8 ] || jobs=8
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
# As actions/checkout sets for the merge workflow: git 2.56 starts a clean-up in the background after a fetch or commit, and
# that deletes a worktree which "git worktree add" is still making.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=gc.auto GIT_CONFIG_VALUE_0=0
cd "$root/tools/tests"
tests=$(ls -S ./*_test.sh)
status=0
printf '%s\n' "$tests" | LOGS=$logs xargs -n 1 -P "$jobs" sh -c '
  name=${1#./}
  if bash "$1" >"$LOGS/$name" 2>&1; then failed=; else failed="TOOLS TEST FAILED: $name"; fi
  { printf "Running %s\n" "$name"; cat "$LOGS/$name"; [ -z "$failed" ] || printf "%s\n" "$failed"; } >"$LOGS/$name.out"
  printf "%s\n" "$(cat "$LOGS/$name.out")"
  [ -z "$failed" ]
' sh || status=1
for test in $tests; do
  [ -e "$logs/${test#./}.out" ] || { printf 'TOOLS TEST FAILED: %s (did not finish)\n' "${test#./}"; status=1; }
done
exit "$status"
