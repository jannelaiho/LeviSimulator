#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
repo=$tmp/repo
git init -q "$repo"
git -C "$repo" config user.name Tester
git -C "$repo" config user.email test@example.invalid
mkdir -p "$repo/game/src"
printf '%s\n' \
  'export const A_ENABLED: boolean = false;' '' \
  'export const B_ENABLED: boolean = true;' '' \
  'export const C_ENABLED: boolean = false;' >"$repo/game/src/flags.ts"
echo one >"$repo/other.ts"
git -C "$repo" add -A
git -C "$repo" commit -q -m initial
reviewed=$(git -C "$repo" rev-parse HEAD)

delta() { sh "$root/tools/flag-flip-delta.sh" "$repo" "$reviewed" "$(git -C "$repo" rev-parse HEAD)"; }
accepts() { delta || { echo "expected accepted: $1" >&2; exit 1; }; }
refuses() { ! delta || { echo "expected refused: $1" >&2; exit 1; }; }
commit() { git -C "$repo" add -A; git -C "$repo" commit -q -m "$1"; }
reset() { git -C "$repo" reset -q --hard "$reviewed"; }

refuses "same commit"
sed -i.bak 's/A_ENABLED: boolean = false/A_ENABLED: boolean = true/' "$repo/game/src/flags.ts" && rm "$repo/game/src/flags.ts.bak"
commit flip
accepts "one flag flipped on"
sed -i.bak 's/C_ENABLED: boolean = false/C_ENABLED: boolean = true/' "$repo/game/src/flags.ts" && rm "$repo/game/src/flags.ts.bak"
commit "second flip"
accepts "two flips over two commits"
echo two >>"$repo/other.ts"
commit "other file"
refuses "another file changed"
reset
sed -i.bak 's/B_ENABLED: boolean = true/B_ENABLED: boolean = false/' "$repo/game/src/flags.ts" && rm "$repo/game/src/flags.ts.bak"
commit "flip off"
refuses "flag turned off"
reset
printf '%s\n' '' 'export const D_ENABLED: boolean = true;' >>"$repo/game/src/flags.ts"
commit "new flag"
refuses "added flag"
reset
echo '// note' >>"$repo/game/src/flags.ts"
commit "comment"
refuses "comment added"
reset
git -C "$repo" checkout -q -b side
sed -i.bak 's/A_ENABLED: boolean = false/A_ENABLED: boolean = true/' "$repo/game/src/flags.ts" && rm "$repo/game/src/flags.ts.bak"
commit flip
git -C "$repo" checkout -q "$reviewed"
echo three >>"$repo/other.ts"
commit unrelated
refuses "reviewed commit not an ancestor"

printf '%s\n' 'PASS flag-flip-delta accepts only commits that turn flags on in game/src/flags.ts'
