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

# The tools tests are skipped only when no file that they read differs from origin/main, and never on GitHub.
printf 'game/src/list.ts merge=union\n' >"$repo/.gitattributes"
cp "$root/tools/tests/file_names_test.sh" "$repo/tools/tests/"
mkdir -p "$repo/game/src" && touch "$repo/game/src/list.ts"
git -C "$repo" add -A && git -C "$repo" -c user.name=t -c user.email=t@example.com commit -qm tools
git -C "$repo" update-ref refs/remotes/origin/main HEAD
tools_ran() {
  : >"$RAN"
  (cd "$repo" && PATH="$tmp/bin:$PATH" BREAK=nothing env -u GITHUB_ACTIONS -u TOOLS_TESTS "$@" sh tools/check.sh >"$tmp/part" 2>&1) || { cat "$tmp/part" >&2; exit 1; }
  grep -c 'tools tests' "$RAN" || true
}
skipped='check.sh: tools tests skipped: no file that they read differs from origin/main (TOOLS_TESTS=always runs them; GitHub always does)'
expect "$(tools_ran A=1)" 0
expect "$(tail -n 3 "$tmp/part" | head -n 1)" "$skipped"
expect "$(tail -n 1 "$tmp/part")" 'check.sh: PASS'
mkdir -p "$repo/game/tests/e2e/helpers" "$repo/game/tests/helpers" "$repo/game/src" "$repo/docs"
touch "$repo/game/src/a.ts" "$repo/game/tests/a-unit.mjs" "$repo/game/tests/e2e/look.mjs" "$repo/game/tests/e2e/helpers/a.mjs" \
  "$repo/game/tests/helpers/a.mjs" "$repo/docs/a.md" "$repo/README.md"
expect "$(tools_ran A=1)" 0
commit 'not read by the tools tests'
expect "$(tools_ran A=1)" 0
expect "$(tools_ran GITHUB_ACTIONS=true)" 1
grep -qxF 'check.sh: tools tests run: this is GitHub' "$tmp/part" || { cat "$tmp/part" >&2; exit 1; }
expect "$(tools_ran TOOLS_TESTS=always)" 1
git -C "$repo" update-ref -d refs/remotes/origin/main
expect "$(tools_ran A=1)" 1
grep -qxF 'check.sh: tools tests run: origin/main is not known here' "$tmp/part" || { cat "$tmp/part" >&2; exit 1; }
git -C "$repo" update-ref refs/remotes/origin/main HEAD
mkdir -p "$repo/.github/workflows" "$repo/places/levi" "$repo/game/tests/e2e/tests"
for read in tools/new.sh tools/tests/new_test.sh .github/workflows/t0.yml .gitattributes places/levi/place.json game/package.json \
  game/package-lock.json game/tests/unit.mjs game/tests/e2e/run.sh game/tests/e2e/tests/flow.mjs game/tests/helpers/unitPart.mjs \
  game/src/list.ts places/levi/tästä.json; do
  printf '\n' >>"$repo/$read"
  expect "$(tools_ran A=1)" 1
  grep -qxF "check.sh: tools tests run: $read changed" "$tmp/part" || { printf 'check_test: %s did not start the tools tests\n' "$read" >&2; cat "$tmp/part" >&2; exit 1; }
  git -C "$repo" add -A
  expect "$(tools_ran A=1)" 1
  commit read
  expect "$(tools_ran A=1)" 1
  git -C "$repo" update-ref refs/remotes/origin/main HEAD
  expect "$(tools_ran A=1)" 0
done

git -C "$repo" mv game/tests/helpers/unitPart.mjs game/tests/helpers/moved.mjs
expect "$(tools_ran A=1)" 1
commit moved
expect "$(tools_ran A=1)" 1
grep -qxF 'check.sh: tools tests run: game/tests/helpers/unitPart.mjs changed' "$tmp/part" || { cat "$tmp/part" >&2; exit 1; }
git -C "$repo" update-ref refs/remotes/origin/main HEAD
blob=$(git -C "$repo" hash-object -w "$repo/game/src/a.ts")
git -C "$repo" update-index --add --cacheinfo "100644,$blob,game/src/A.ts"
if out=$(cd "$repo" && PATH="$tmp/bin:$PATH" BREAK=nothing env -u GITHUB_ACTIONS -u TOOLS_TESTS sh tools/check.sh 2>&1); then
  printf 'check_test: passed with two names that differ only in case\n' >&2; exit 1
fi
printf '%s\n' "$out" | grep -qxF 'check.sh: failed: file names' || { printf '%s\n' "$out" >&2; exit 1; }

# Every file outside tools/ that a tools test names by its path from $root is on the list of what they read.
tools_read=$(sed -n "s/^tools_read='\(.*\)'$/\1/p" "$root/tools/check.sh")
[ -n "$tools_read" ] || { printf 'check_test: no tools_read list in tools/check.sh\n' >&2; exit 1; }
named=$(grep -ohE '"?\$\{?(root|repo_root)\}?"?/(game|places|docs|\.git)[A-Za-z0-9._/{},-]*' "$root"/tools/tests/*_test.sh |
  sed -E 's/^"?\$\{?[a-z_]+\}?"?\///' | grep -vE '^game(/node_modules/.*)?$' | sort -u)
# only letters, digits and . _ / { } , - are left, so this expands the braces and nothing else
named=$(eval "printf '%s\n' $(printf '%s' "$named" | tr '\n' ' ')")
[ "$(printf '%s\n' "$named" | wc -l)" -ge 10 ] || { printf 'check_test: found too few files named by the tools tests:\n%s\n' "$named" >&2; exit 1; }
unlisted=$(printf '%s\n' "$named" | grep -vE "$tools_read" || true)
[ -z "$unlisted" ] || { printf 'check_test: a tools test reads these, so add them to tools_read in tools/check.sh:\n%s\n' "$unlisted" >&2; exit 1; }
printf 'check_test: passed\n'
