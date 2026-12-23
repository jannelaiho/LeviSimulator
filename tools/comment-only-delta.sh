#!/bin/sh
set -eu
# Exit 0 when tree B differs from tree A only by blank lines and whole-line comments, // or a one-line /* */, in .ts/.mjs/.js files, or by Markdown files (not new, deleted or mode-changed) other than CLAUDE.md, AGENTS.md and .claude/ (docs/agent-*.md count as ordinary Markdown). merge-pr.sh uses it to keep an independent review after a comment-only fix.
#
# Exit 3 when esbuild could not be installed, so nothing was judged; every other doubt is 1.
#
# Usage: sh tools/comment-only-delta.sh REPO_DIR TREE_A TREE_B
#
# It is deliberately narrow, and it fails closed: any doubt (a git error, an empty diff, another file type, a new,
# deleted or mode-changed file, a binary, a /* */ comment over several lines, a directive comment such as @ts-ignore or
# ///, a trailing comment on a code line) answers 1. A changed line that sits inside a template literal is string content,
# not a comment or blank, so in a file with a backtick, /* */ or a backslash-continued line the code must also be proved
# the same by tools/comment-only-check.mjs, which reads both versions with esbuild.
dir=$1
a=$2
b=$3
g() { git -C "$dir" "$@"; }

tmp=$(mktemp -d "${TMPDIR:-/tmp}/comment-delta.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM

g diff --no-ext-diff --no-textconv --no-renames --name-only -z "$a" "$b" >"$tmp/names" || exit 1
[ -s "$tmp/names" ] || exit 1

# "unsafe" when a file version has any construct a line-based check cannot judge: a backtick (template literal), a block
# comment marker, or a line ending in a backslash (a continued string), outside whole-line // comments. A // line or
# blank line inside any of them is not a comment.
unsafe() {
  awk '{
    t = $0; sub(/\r$/, "", t)
    if (index(t, "\r")) bad = 1
    sub(/^[ \t]+/, "", t)
    if (t ~ /^\/\//) next
    if (index(t, "`") || index(t, "/*") || index(t, "*/") || t ~ /\\[ \t\r]*$/) bad = 1
  } END { print bad ? "unsafe" : "ok" }'
}

game=$(dirname "$0")/../game
# same_code FILE: the merge workflow's checkout has no dependencies until something needs them.
same_code() {
  [ -e "$game/node_modules/esbuild/package.json" ] ||
    npm ci --prefix "$game" --ignore-scripts --no-audit --no-fund >&2 || {
      printf 'comment-only-delta: could not install esbuild, so the change was not judged\n' >&2
      return 3
    }
  node "$(dirname "$0")/comment-only-check.mjs" "$dir" "$a" "$b" "$1" >&2
}

# The file names are NUL-separated; none may contain a newline or tab, which the line-based steps below assume.
tr '\0' '\n' <"$tmp/names" >"$tmp/list"
[ "$(tr -cd '\n' <"$tmp/names" | wc -c)" -eq 0 ] || exit 1
while IFS= read -r file; do
  case "$file" in
    CLAUDE.md|AGENTS.md|*/CLAUDE.md|*/AGENTS.md|.claude/*) exit 1 ;;
    *.md|*.ts|*.mjs|*.js) ;;
    *) exit 1 ;;
  esac
  g cat-file -e "$a:$file" 2>/dev/null && g cat-file -e "$b:$file" 2>/dev/null || exit 1
  g --literal-pathspecs diff --no-ext-diff --no-textconv --no-renames -U0 "$a" "$b" -- "$file" >"$tmp/diff" || exit 1
  hdr_status=0
  grep -Eq '^(new file|deleted file|old mode|new mode|similarity|rename|Binary files|GIT binary)' "$tmp/diff" || hdr_status=$?
  [ "$hdr_status" -eq 1 ] || exit 1
  case "$file" in *.md) continue ;; esac
  g show "$a:$file" >"$tmp/old" || exit 1
  g show "$b:$file" >"$tmp/new" || exit 1
  # U+2028 and U+2029 end a JavaScript line comment, but git and awk do not see a line break there.
  ls_re=$(printf '\342\200[\250\251]')
  # grep answers 1 for no match; a match (0) or an error (2) both refuse.
  ls_status=0
  LC_ALL=C grep -q "$ls_re" "$tmp/old" "$tmp/new" || ls_status=$?
  [ "$ls_status" -eq 1 ] || exit 1
  awk '
    /^@@ / { next }
    !seen && /^\+\+\+ / { seen = 1; next }
    !seen { next }
    /^-/ || /^\+/ {
      line = substr($0, 2); sub(/^[ \t]+/, "", line); sub(/[ \t\r]+$/, "", line)
      if (line == "") next
      block = line ~ /^\/\*\*? / && index(substr(line, 3), "*/") == length(line) - 3
      if (line !~ /^\/\/( |$)/ && !block) { bad = 1; next }
      line = tolower(line)
      if (line ~ /@ts-|biome-ignore|eslint|istanbul|c8 |@vite|__pure__|sourcemapping|@license|@preserve|@jsx|@vitest|@flow|webpackchunk|__no_side_effects__/) bad = 1
    }
    END { exit (bad || !seen) ? 1 : 0 }' "$tmp/diff" || exit 1
  if [ "$(unsafe <"$tmp/old")" != ok ] || [ "$(unsafe <"$tmp/new")" != ok ]; then
    same_code "$file" </dev/null || exit $?
  fi
done <"$tmp/list"
exit 0
