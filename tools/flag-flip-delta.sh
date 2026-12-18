#!/bin/sh
set -eu
# Exit 0 when REVIEWED is an ancestor of HEAD and the commits after it change only game/src/flags.ts, and only by
# turning flags from false to true. merge-pr.sh uses it to keep an independent review after the switch-on commit.
#
# Exactly one flag may flip, and the reviewed change (its merge base with MAIN_SHA, to REVIEWED) must mention it outside
# flags.ts: a branch flips only its own flag. A rebase after the review breaks the ancestry, so that needs a new review.
#
# Usage: sh tools/flag-flip-delta.sh REPO_DIR REVIEWED_SHA HEAD_SHA MAIN_SHA
dir=$1
reviewed=$2
head=$3
main=$4
g() { git -C "$dir" "$@"; }

g merge-base --is-ancestor "$reviewed" "$head" 2>/dev/null || exit 1
[ "$reviewed" != "$head" ] || exit 1
names=$(g diff --no-ext-diff --no-textconv --no-renames --name-only "$reviewed" "$head") || exit 1
[ "$names" = game/src/flags.ts ] || exit 1
[ "$(g diff --no-ext-diff --no-renames --raw "$reviewed" "$head" | cut -d' ' -f1,2)" = ":100644 100644" ] || exit 1

flag=$(g diff --no-ext-diff --no-textconv --no-renames -U0 "$reviewed" "$head" -- game/src/flags.ts | awk '
  !inhunk && !/^@@/ { next }
  /^@@/ { inhunk = 1; next }
  /^-export const [A-Z0-9_]+_ENABLED: boolean = false;$/ { sub(/^-export const /, ""); sub(/:.*/, ""); old[++n] = $0; next }
  /^\+export const [A-Z0-9_]+_ENABLED: boolean = true;$/ { sub(/^\+export const /, ""); sub(/:.*/, ""); new[++m] = $0; next }
  { bad = 1 }
  END {
    if (bad || n != 1 || m != 1 || old[1] != new[1]) exit 1
    print old[1]
  }') || exit 1
base=$(g merge-base "$main" "$reviewed") || exit 1
g diff --no-ext-diff --no-textconv --no-renames "$base" "$reviewed" -- . ':!game/src/flags.ts' | grep '^+' | grep -qwF "$flag"
