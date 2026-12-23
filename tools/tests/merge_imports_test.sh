#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Tester
git config user.email test@example.invalid
mkdir game

commit() {
  printf '%b' "$2" >"${file:-a.ts}"
  git add -A && git commit -q -m "$1"
  git rev-parse HEAD
}
# join STATUS BASE MAIN BRANCH [WANTED]: the three versions of a file, and what must come out of a merge that git cannot make.
join() {
  local expected=$1 status=0
  git checkout -q --orphan "case$((++cases))"
  base=$(commit base "$2")
  main=$(commit main "$3")
  git checkout -q --detach "$base"
  branch=$(commit branch "$4")
  if git merge-tree --write-tree "$main" "$branch" >/dev/null; then echo "FAIL git merges case $cases by itself" >&2; exit 1; fi
  node "$root/tools/merge-imports.mjs" . "$base" "$main" "$branch" --write "${file:-a.ts}" 2>"$tmp/err" || status=$?
  [ "$status" = "$expected" ] || { cat "$tmp/err" >&2; echo "FAIL case $cases: expected $expected, got $status" >&2; exit 1; }
  if [ "$expected" = 0 ]; then printf '%b' "$5"; else printf '%b' "$4"; fi | diff - "${file:-a.ts}" >&2 || { echo "FAIL case $cases gave the text above" >&2; exit 1; }
}
cases=0
code='\nexport const a = 1;\n'
i='import { x } from "./x";\n'

join 0 "$i$code" "$i"'import { m } from "./m";\n'"$code" "$i"'import { b } from "./b";\n'"$code" "$i"'import { m } from "./m";\nimport { b } from "./b";\n'"$code"
git checkout -q -- a.ts
same() {
  local expected=$1 status=0
  tree=$(commit same "$2")
  node "$root/tools/merge-imports.mjs" "$PWD" "$base" "$main" "$branch" --same-as "$tree" a.ts || status=$?
  [ "$status" = "$expected" ] || { echo "FAIL --same-as answered $status, not $expected, for: $2" >&2; exit 1; }
}
same 0 "$i"'import { m } from "./m";\nimport { b } from "./b";\n'"$code"
same 0 "$i"'import { b } from "./b";\nimport { m } from "./m";\n'"$code"
same 1 "$i"'import { b } from "./b";\n'"$code"
same 1 "$i"'import { m } from "./m";\nimport { b } from "./b";\nimport "./evil";\n'"$code"
same 1 "$i"'import { m } from "./m";\nimport { b } from "./b";\n\nexport const a = 2;\n'

# Names of one module: both additions stay, a name that one side removed goes.
join 0 'import { x, y } from "./x";\n'"$code" 'import { x, y, m } from "./x";\n'"$code" 'import { x, type B } from "./x";\n'"$code" 'import { x, m, type B } from "./x";\n'"$code"
join 0 'import d, { x } from "./x";\n'"$code" 'import { x } from "./x";\n'"$code" 'import d, { x, b as c } from "./x";\n'"$code" 'import { x, b as c } from "./x";\n'"$code"
join 0 'import * as x from "./x";\nimport "./y";\n'"$code" 'import "./y";\nimport type { M } from "./m";\n'"$code" 'import * as x from "./x";\nimport "./b";\n'"$code" 'import type { M } from "./m";\nimport "./b";\n'"$code"

# A list grows over 160 characters, or shrinks under them.
long=$(printf 'aVeryLongNameThatFillsTheLine%s, ' 1 2 3 4)
rows=$(printf '  aVeryLongNameThatFillsTheLine%s,\\n' 1 2 3 4)
join 0 'import { '"${long%, }"' } from "./x";\n'"$code" 'import { '"$long"'mainName } from "./x";\n'"$code" 'import {\n'"$rows"'  branchNameThatIsLong,\n} from "./x";\n'"$code" \
  'import {\n'"$rows"'  mainName,\n  branchNameThatIsLong,\n} from "./x";\n'"$code"

# The rest of the file merges as git does it, also when both sides changed it.
join 0 "$i"'\nconst a = 1;\nconst b = 1;\nconst c = 1;\nconst d = 1;\n' "$i"'import { m } from "./m";\n\nconst a = 2;\nconst b = 1;\nconst c = 1;\nconst d = 1;\n' \
  "$i"'import { b } from "./b";\n\nconst a = 1;\nconst b = 1;\nconst c = 1;\nconst d = 2;\n' \
  "$i"'import { m } from "./m";\nimport { b } from "./b";\n\nconst a = 2;\nconst b = 1;\nconst c = 1;\nconst d = 2;\n'

# Any other line, one name from two modules, a comment, an import below the top or in a text, and another kind of file are refused.
join 1 "$i"'\nconst a = 1;\n' "$i"'\nconst a = 2;\n' "$i"'\nconst a = 3;\n'
join 1 "$i"'\nconst a = 1;\n' "$i"'import { m } from "./m";\n\nconst a = 2;\n' "$i"'import { b } from "./b";\n\nconst a = 3;\n'
join 1 "$i$code" "$i"'import { n } from "./m";\n'"$code" "$i"'import { n } from "./b";\n'"$code"
join 1 "$i$code" "$i"'import { m } from "./m";\n'"$code" "$i"'const b = 1;\n'"$code"
join 1 "$i$code" "$i"'import { m } from "./m";\n'"$code" "$i"'// why\nimport { b } from "./b";\n'"$code"
join 1 'const a = 1;\n'"$i$code" 'const a = 1;\n'"$i"'import { m } from "./m";\n'"$code" 'const a = 1;\n'"$i"'import { b } from "./b";\n'"$code"
join 1 "$i"'const t = `\n`;\n' "$i"'const t = `\nimport { m } from "./m";\n`;\n' "$i"'const t = `\nimport { b } from "./b";\n`;\n'
join 1 "$i"'/*\n*/\n' "$i"'/*\nimport { m } from "./m";\n*/\n' "$i"'/*\nimport { b } from "./b";\n*/\n'
join 1 'import d from "./x";\n' 'import m from "./x";\n' 'import b from "./x";\n'
file=a.txt join 1 "$i$code" "$i"'import { m } from "./m";\n'"$code" "$i"'import { b } from "./b";\n'"$code"

join 1 "$i$code" "$i"'import { m } from "./m";\nimport { n } from "./m";\n'"$code" "$i"'import { b } from "./b";\n'"$code"
join 1 "$i"'\nconst s = "\344";\n' "$i"'import { m } from "./m";\n\nconst s = "\344";\n' "$i"'import { b } from "./b";\n\nconst s = "\344";\n'

# Every file is judged before one is written, and an executable is left to a person.
git checkout -q --orphan several
printf '%b' "$i$code" | tee a.ts >b.ts
base=$(commit base "$i$code")
printf '%b' "$i"'\nexport const a = 2;\n' >b.ts
main=$(commit main "$i"'import { m } from "./m";\n'"$code")
git checkout -q --detach "$base"
printf '%b' "$i"'\nexport const a = 3;\n' >b.ts
branch=$(commit branch "$i"'import { b } from "./b";\n'"$code")
status=0
node "$root/tools/merge-imports.mjs" . "$base" "$main" "$branch" --write a.ts b.ts || status=$?
[ "$status" = 1 ]
[ -z "$(git status --porcelain)" ]
node "$root/tools/merge-imports.mjs" . "$base" "$main" "$branch" a.ts
chmod +x a.ts
branch=$(commit executable "$i"'import { b } from "./b";\n'"$code")
status=0
node "$root/tools/merge-imports.mjs" . "$base" "$main" "$branch" a.ts || status=$?
[ "$status" = 1 ]

# A file that one side lacks, and a commit that does not exist.
base=$(git rev-parse HEAD)
main=$(commit one 'import { m } from "./m";\n')
git rm -q a.ts && git commit -q -m gone
status=0
node "$root/tools/merge-imports.mjs" . "$base" "$main" HEAD a.ts || status=$?
[ "$status" = 1 ]
status=0
node "$root/tools/merge-imports.mjs" . "$base" "$main" nowhere a.ts 2>"$tmp/err" || status=$?
[ "$status" = 2 ]
grep -Fq 'merge-imports: ' "$tmp/err"

echo 'PASS merge-imports joins the names both sides import and refuses every other clash'
