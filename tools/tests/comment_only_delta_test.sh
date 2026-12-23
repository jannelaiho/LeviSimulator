#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
r="$tmp/r"
git init -q "$r"
git -C "$r" config user.name Tester
git -C "$r" config user.email test@example.invalid
printf 'const a = 1;\nconst s = "x";\n// old note\nrun(a);\nconst m = 2\n  * 3;\n' >"$r/a.ts"
printf 'const re = /`/;\nconst t = `\nline one\n`;\n// note\n' >"$r/t.ts"
printf '/*\n * docs\n */\nexport const a = 1;\n// note\n' >"$r/c.ts"
printf '/** one line */\nconst a = `t`;\nconst b = `\n/* in a string */\n`;\n' >"$r/b.ts"
printf '/* open\n/* x */\nevil();\n/* y */\n' >"$r/o.ts"
printf 'let = `;\n// note\n' >"$r/p.ts"
printf 'const s = "abc\\\nde";\n// note\n' >"$r/k.ts"
printf '#!/bin/sh\necho hi\n' >"$r/s.sh"
printf 'docs\n' >"$r/d.md"
printf 'rules\n' >"$r/CLAUDE.md"
git -C "$r" add -A && git -C "$r" commit -q -m base
base=$(git -C "$r" rev-parse HEAD)

# check NAME EXPECTED_STATUS COMMAND...: applies the edit to a.ts etc. on a fresh commit and asks the script.
check() {
  local name=$1 want=$2 status=0
  shift 2
  git -C "$r" reset -q --hard "$base"
  (cd "$r" && "$@")
  git -C "$r" add -A && git -C "$r" commit -q --allow-empty -m edit
  sh "$root/tools/comment-only-delta.sh" "$r" "$base^{tree}" "HEAD^{tree}" || status=$?
  [[ $status -eq $want ]] || { echo "FAIL comment-only-delta: $name: expected $want, got $status" >&2; exit 1; }
}
sed_i() { sed -i.bak "$1" "$2" && rm "$2.bak"; }

check 'new comment line and blank line' 0 sed_i '3a\
\
// why this runs' a.ts
check 'reworded comment' 0 sed_i 's/old note/new note/' a.ts
check 'removed comment' 0 sed_i '/old note/d' a.ts
check 'markdown edit' 0 sed_i 's/docs/more docs/' d.md
check 'code change' 1 sed_i 's/run(a)/run(b)/' a.ts
check 'block comment opened around code' 1 sed_i '4i\
/*' a.ts
check 'new block comment line' 0 sed_i '3a\
/* note */' a.ts
check 'removed doc comment line' 0 sed_i '/one line/d' b.ts
check 'reworded doc comment line' 0 sed_i 's/one line/a line/' b.ts
check 'doc comment line and code' 1 sed_i '/one line/d; s/`t`/`u`/' b.ts
check 'block comment inside a template literal' 1 sed_i '/in a string/d' b.ts
check 'code after a block comment' 1 sed_i 's/one line \*\//one line *\/ evil();/' b.ts
check 'code between two block comments' 1 sed_i 's/one line \*\//one line *\/ evil(); \/* x *\//' b.ts
check 'block comment over several lines' 1 sed_i 's/ \* docs/ * other docs/' c.ts
check 'block comment that closes an open one' 1 sed_i '/x \*\//d' o.ts
check 'directive in a block comment' 1 sed_i '3a\
/* @ts-ignore */' a.ts
check 'pure mark' 1 sed_i '3a\
/* @__PURE__ */' a.ts
check 'kept licence comment' 1 sed_i '3a\
/*! note */' a.ts
check 'triple-slash directive' 1 sed_i '3a\
/// <reference types="node" />' a.ts
check 'ts-ignore' 1 sed_i '3a\
// @ts-ignore' a.ts
check 'no space after slashes' 1 sed_i '3a\
//#region x' a.ts
check 'trailing comment on code' 1 sed_i 's/run(a);/run(a); \/\/ now/' a.ts
check 'comment line in a file with a template literal' 0 sed_i 's/\/\/ note/\/\/ other note/' t.ts
check 'comment-like line inside a template literal' 1 sed_i 's/^line one/\/\/ line one/' t.ts
check 'blank line inside a template literal' 1 sed_i '/^line one/a\
\
' t.ts
check 'file that does not parse' 1 sed_i 's/note/other note/' p.ts
check 'comment closing an open block comment' 1 sed_i '/docs/a\
// x */ evil(); /*' c.ts
check 'comment after a backslash-continued string' 0 sed_i 's/\/\/ note/\/\/ other/' k.ts
check 'lone CR hides code' 1 sh -c 'printf "// note\\rconsole.log(1);\\n" >>a.ts'
check 'U+2028 hides code' 1 sh -c 'printf "// note\\342\\200\\250console.log(1);\\n" >>a.ts'
check 'uppercase ts directive' 1 sed_i '3a\
// @TS-NOCHECK' a.ts
check 'operator continuation line' 1 sed_i 's/\* 3/* 4/' a.ts
check 'shell comment' 1 sed_i '2a\
# note' s.sh
check 'new markdown file' 1 sh -c 'printf "more\n" >new.md'
check 'deleted markdown file' 1 git rm -q d.md
check 'no-side-effects directive' 1 sed_i '3a\
// __NO_SIDE_EFFECTS__' a.ts
check 'agent rules' 1 sed_i 's/rules/other rules/' CLAUDE.md
check 'new file' 1 sh -c 'printf "// c\n" >new.ts'
check 'deleted file' 1 git rm -q a.ts
check 'mode change' 1 chmod +x a.ts
check 'markdown mode change' 1 chmod +x d.md
check 'markdown symlink swap' 1 sh -c 'rm d.md && ln -s a.ts d.md'
check 'no-side-effects directive' 1 sed_i '3a\
// __NO_SIDE_EFFECTS__' a.ts
check 'no change at all' 1 true
status=0
sh "$root/tools/comment-only-delta.sh" "$r" "$base^{tree}" 0123456789abcdef0123456789abcdef01234567 || status=$?
[[ $status -eq 1 ]] || { echo 'FAIL comment-only-delta: a git error must fail closed' >&2; exit 1; }

# Without esbuild a file that needs it is refused.
mkdir -p "$tmp/bare/tools" && cp "$root"/tools/comment-only-{delta.sh,check.mjs} "$tmp/bare/tools"
mkdir "$tmp/bin" && printf '#!/bin/sh\nexit 1\n' >"$tmp/bin/npm" && chmod +x "$tmp/bin/npm"
bare() { PATH="$tmp/bin:$PATH" sh "$tmp/bare/tools/comment-only-delta.sh" "$r" "$base" HEAD >/dev/null 2>&1; }
check 'reworded comment' 0 sed_i 's/old note/new note/' a.ts
bare || { echo 'FAIL comment-only-delta: a plain // change needs no esbuild' >&2; exit 1; }
check 'removed doc comment line' 0 sed_i '/one line/d' b.ts
status=0
bare || status=$?
[[ $status -eq 3 ]] || { echo "FAIL comment-only-delta: expected 3 without esbuild, got $status" >&2; exit 1; }

printf '%s\n' 'PASS comment-only delta accepts whole-line comments, blank lines and Markdown, and nothing else'
