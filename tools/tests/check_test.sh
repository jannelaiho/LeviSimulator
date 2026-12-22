#!/bin/bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
repo=$tmp/repo
mkdir -p "$repo/tools/tests" "$repo/game" "$tmp/bin"
git init -q "$repo"
cp "$root/tools/check.sh" "$repo/tools/check.sh"
touch "$repo/tools/check-place-ids.mjs" "$repo/tools/ensure-game-deps.sh" "$repo/tools/tests/run.sh"

printf '#!/bin/sh\nexit 0\n' >"$tmp/bin/node"
printf '#!/bin/sh\ncase "$*" in *"$BREAK"*) exit 1 ;; esac\n' >"$tmp/bin/npx"
cp "$tmp/bin/npx" "$tmp/bin/npm"
chmod +x "$tmp/bin/node" "$tmp/bin/npm" "$tmp/bin/npx"

fails() {
  local broken=$1 named=$2 out
  if out=$(cd "$repo" && PATH="$tmp/bin:$PATH" BREAK="$broken" sh tools/check.sh 2>&1); then
    printf 'check_test: passed with %s broken\n' "$broken" >&2
    exit 1
  fi
  [ "$(printf '%s\n' "$out" | tail -n2 | head -n1)" = "check.sh: failed: $named" ] || {
    printf 'check_test: %s broken, expected "%s" named, got:\n%s\n' "$broken" "$named" "$out" >&2
    exit 1
  }
}

fails 'biome format' 'biome format'
fails 'tsc -p worker' 'worker type-check'
fails 'vite build' 'vite build'
fails 'test:unit' 'unit tests (the UNIT FAILED lines above)'
printf 'check_test: passed\n'
