#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp/temp"
mkdir "$TMPDIR"

repo=$tmp/repo
mkdir -p "$repo"/game/{src,worker,tests/helpers} "$repo/tools/tests"
cd "$repo"
git init -q -b main
git config user.name Tester
git config user.email test@example.invalid
cp "$root/game/tests/unit.mjs" game/tests/
cp "$root/game/tests/helpers/shortStacks.mjs" game/tests/helpers/
printf 'node_modules\n' >.gitignore
printf '#!/bin/sh\n' >tools/ensure-game-deps.sh
touch tools/check-place-ids.mjs game/worker/empty.ts
printf '{"scripts":{"check":"node -e 0"},"type":"module"}\n' >game/package.json
printf '{}\n' >game/package-lock.json
options='"noEmit":true,"allowImportingTsExtensions":true,"module":"esnext","moduleResolution":"bundler","types":[]'
printf '{"compilerOptions":{%s},"include":["src"]}\n' "$options" >game/tsconfig.json
printf '{"compilerOptions":{%s},"include":["."]}\n' "$options" >game/worker/tsconfig.json
mkdir game/node_modules
ln -s "$root/game/node_modules/.bin" game/node_modules/.bin
printf 'export const speed = 1;\nexport const old = 1;\n' >game/src/a.ts
printf 'import { speed } from "./a.ts";\nexport const twice = speed * 2;\n' >game/src/b.ts
printf 'export const c = 1;\n' >game/src/c.ts
printf 'import { twice } from "../src/b.ts";\nif (twice > 5) { console.log(`FAIL twice is ${twice}`); process.exit(1); }\n' >game/tests/b-unit.mjs
printf 'console.log("FAIL always"); process.exit(1);\n' >game/tests/unrelated-unit.mjs
printf 'limit=2\n' >tools/limit.sh
printf 'used=1\n' >tools/used.sh
printf 'root=$(cd "$(dirname "$0")/../.." && pwd)\n. "$root/tools/limit.sh"\n. "$root/tools/used.sh"\n[ "$used" -le "$limit" ] || { echo "FAIL over the limit"; exit 1; }\n' >tools/tests/limit_test.sh
printf 'exit 1\n' >tools/tests/unrelated_test.sh
git add -A
git commit -qm base
base=$(git rev-parse HEAD)

# change NAME FROM COMMAND commits what COMMAND does to FROM's files and puts the commit in $NAME.
change() {
  git checkout -q --detach "$2"
  eval "$3"
  git add -A
  git commit -qm "$1"
  printf -v "$1" %s "$(git rev-parse HEAD)"
  git checkout -q main
}

check() {
  local expected=$1 message=$2 status=0
  shift 2
  node "$root/tools/merge-check.mjs" "$@" >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-check: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
  [ -z "$(find "$TMPDIR" -name 'merge-check-*')" ] && [ "$(git worktree list | wc -l)" = 1 ] && [ -e game/node_modules/.bin/tsc ] && [ -z "$(git status --porcelain)" ] || {
    echo 'FAIL merge-check left something behind' >&2
    exit 1
  }
}

change removes "$base" "sed -i.bak '/old/d' game/src/a.ts; rm game/src/a.ts.bak"
change uses "$base" "printf 'import { old } from \"./a.ts\";\nexport const again = old;\n' >game/src/d.ts"
check 3 'game/src/d.ts: error TS' "$removes" "$uses"
check 0 'already holds the newest main' "$base" "$uses"

change faster "$base" "printf 'export const speed = 2;\nexport const old = 1;\n' >game/src/a.ts"
change triple "$base" "printf 'import { speed } from \"./a.ts\";\nexport const twice = speed + speed + speed;\n' >game/src/b.ts"
check 3 'game/tests/b-unit.mjs' "$faster" "$triple"
grep -Fq 'FAIL twice is 6' "$tmp/output"
! grep -Fq unrelated "$tmp/output"
change other "$base" "printf 'export const c = 2;\n' >game/src/c.ts"
check 0 'types, lint, 0 unit and 0 tools tests' "$other" "$triple"
change later "$faster" "printf 'export const c = 3;\n' >game/src/c.ts"
check 0 'types, lint, 0 unit' "$later" "$triple" --since "$faster"

change tighter "$base" "echo limit=1 >tools/limit.sh"
change grow "$base" "echo used=2 >tools/used.sh"
check 3 'tools/tests/limit_test.sh' "$tighter" "$grow"
grep -Fq 'FAIL over the limit' "$tmp/output"
! grep -Fq unrelated "$tmp/output"
change looser "$base" "echo limit=3 >tools/limit.sh"
check 3 'conflicts with the newest main in' "$tighter" "$looser"
grep -Fq '  tools/limit.sh' "$tmp/output"

change broken "$base" "printf 'export const c: string = 1;\n' >game/src/c.ts"
check 0 'warning: main fails these without the branch' "$broken" "$triple"
change both "$broken" "sed -i.bak '/old/d' game/src/a.ts; rm game/src/a.ts.bak"
check 3 'game/src/d.ts: error TS' "$both" "$uses"
change words "$base" "echo hello >README.md"
check 0 'only documents' "$words" "$triple"
check 2 'could not check the merge' "$base" 0123456789012345678901234567890123456789

echo 'PASS merge-check refuses a merge that conflicts, does not type-check or fails a test both sides touch, and leaves nothing behind'
