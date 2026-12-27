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

printf '#!/bin/sh\ncase "$*" in *"$BREAK"*) exit 1 ;; esac\n' >"$tmp/bin/node"
printf '#!/bin/sh\ncase "$*" in *"$BREAK"*) printf "%%b" "${BROKEN_OUTPUT:-}"; exit 1 ;; esac\n' >"$tmp/bin/npx"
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

commit() { git -C "$repo" add -A && git -C "$repo" -c user.name=t -c user.email=t@example.com commit -qm "$1"; }
printf 'left so by main\n' >"$repo/game/old.ts"
printf 'fine\n' >"$repo/game/mine.ts"
commit main
git -C "$repo" update-ref refs/remotes/origin/main HEAD
printf 'changed\n' >"$repo/game/mine.ts"
commit branch
printf 'new\n' >"$repo/game/new.ts"
top=$(git -C "$repo" rev-parse --show-toplevel)
listed() {
  local out=
  ! out=$(cd "$repo" && PATH="$tmp/bin:$PATH" BREAK='biome format' BROKEN_OUTPUT="$1" sh tools/check.sh 2>&1) || out="passed: $out"
  [ "$(printf '%s\n' "$out" | grep -vE '^check\.sh: .* (starts|took [0-9]+ s)$' | head -n "$2")" = "$3" ] || {
    printf 'check_test: expected the format step to print\n%s\ngot:\n%s\n' "$3" "$out" >&2
    exit 1
  }
}
annotation() { printf '::error title=format,file=%s/game/%s,line=1,endLine=1,col=2,endColumn=2::Formatter would have printed\\n' "$top" "$1"; }
all="$(annotation old.ts)$(annotation mine.ts)$(annotation new.ts)"
listed "$all" 3 'check.sh: not formatted: game/mine.ts
check.sh: not formatted: game/new.ts
check.sh: not formatted: game/old.ts (the same on main, so this branch did not change it)'
parse='::error title=parse,file=a.ts,line=1::Expected an identifier'
listed 'biome.json is broken\n' 1 'biome.json is broken'
listed "$parse\n" 2 "$parse
check.sh: the format check could not read every file (see above)"
listed "$parse\n$(annotation mine.ts)" 2 "$parse
check.sh: not formatted: game/mine.ts"
git -C "$repo" update-ref -d refs/remotes/origin/main
listed "$(annotation old.ts)" 1 'check.sh: not formatted: game/old.ts'
git -C "$repo" branch -q main-copy HEAD~1
git -C "$repo" remote add origin "$tmp/upstream.git"
git clone -q --bare "$repo" "$tmp/upstream.git"
git -C "$tmp/upstream.git" update-ref refs/heads/main "$(git -C "$repo" rev-parse main-copy)"
git -C "$repo" update-ref -d refs/remotes/origin/main
listed "$(annotation old.ts)" 1 'check.sh: not formatted: game/old.ts (the same on main, so this branch did not change it)'

fails 'tsc -p worker' 'worker type-check'
fails 'vite build' 'vite build, vite build of places/test'
fails '--outDir' 'vite build of places/test'
fails 'builtPage' 'the built page'
fails 'test:unit' 'unit tests (the UNIT FAILED lines above)'

# The parts together run everything once, and a part that is not known runs nothing.
printf '#!/bin/sh\necho "$* UNIT_PART=${UNIT_PART-unset}" >>"$RAN"\n' >"$tmp/bin/npm"
printf 'echo "tools tests${CHECK_PART+ of a part}" >>"$RAN"\n' >"$repo/tools/tests/run.sh"
export RAN="$tmp/ran"
ran() {
  : >"$RAN"
  (cd "$repo" && PATH="$tmp/bin:$PATH" BREAK=nothing CHECK_PART="$1" UNIT_PART=9/9 sh tools/check.sh >"$tmp/part" 2>&1) || { cat "$tmp/part" >&2; exit 1; }
  grep -oE 'run check |test:unit UNIT_PART=.*|tools tests.*' "$RAN" | sort | paste -s -d, -
}
expect() { [ "$1" = "$2" ] || { printf 'check_test: expected "%s", got "%s"\n' "$2" "$1" >&2; exit 1; }; }
expect "$(ran '')" 'run check ,test:unit UNIT_PART=,tools tests'
expect "$(ran rest)" 'run check ,tools tests'
expect "$(ran 2/3)" 'test:unit UNIT_PART=2/3'
expect "$(tail -n 1 "$tmp/part")" 'check.sh: PASS (part 2/3)'

# Each stage says when it starts and how long it took, and the jobs that run side by side each say their own time.
stages() { grep -E '^check\.sh: .* (starts|took [0-9]+ s)$' "$tmp/part" | sed -E 's/ took [0-9]+ s$/ took N s/' | paste -s -d'|' -; }
ran 2/3 >/dev/null
expect "$(stages)" 'check.sh: place ids starts|check.sh: place ids took N s|check.sh: packages starts|check.sh: packages took N s|check.sh: unit tests starts|check.sh: unit tests took N s|check.sh: all of it took N s'
ran '' >/dev/null
expect "$(stages | tr '|' '\n' | grep -c ' starts$')" 8
for job in lint 'client type check' 'worker type check' build 'build of places/test' format 'the built page' 'unused code report' 'unit tests' 'tools tests'; do
  grep -qE "^check\.sh: $job took [0-9]+ s\$" "$tmp/part" || { printf 'check_test: no time for %s in:\n' "$job" >&2; cat "$tmp/part" >&2; exit 1; }
done
expect "$(tail -n 2 "$tmp/part" | sed -E 's/[0-9]+ s$/N s/' | paste -s -d'|' -)" 'check.sh: all of it took N s|check.sh: PASS'
if out=$(cd "$repo" && PATH="$tmp/bin:$PATH" BREAK='vite build' sh tools/check.sh 2>&1); then exit 1; fi
printf '%s\n' "$out" | grep -qE '^check\.sh: build failed after [0-9]+ s$' || { printf 'check_test: a failed job did not say so:\n%s\n' "$out" >&2; exit 1; }
: >"$RAN"
for wrong in 'CHECK_PART=units' 'CHECK_PART=rest --no-game'; do
  status=0
  (cd "$repo" && PATH="$tmp/bin:$PATH" BREAK=nothing env "${wrong%% *}" sh tools/check.sh $(printf %s "$wrong" | cut -s -d' ' -f2)) >/dev/null 2>&1 || status=$?
  expect "$status" 2
done
expect "$(cat "$RAN")" ''
printf 'check_test: passed\n'
