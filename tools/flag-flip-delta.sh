#!/bin/sh
set -eu
# Exit 0 when REVIEWED is an ancestor of HEAD and the commits after it change only game/src/flags.ts, and only by
# turning flags from false to true. merge-pr.sh uses it to keep an independent review after the switch-on commit.
#
# Usage: sh tools/flag-flip-delta.sh REPO_DIR REVIEWED_SHA HEAD_SHA
dir=$1
reviewed=$2
head=$3
g() { git -C "$dir" "$@"; }

g merge-base --is-ancestor "$reviewed" "$head" || exit 1
[ "$reviewed" != "$head" ] || exit 1
names=$(g diff --no-ext-diff --no-textconv --no-renames --name-only "$reviewed" "$head") || exit 1
[ "$names" = game/src/flags.ts ] || exit 1
[ "$(g diff --no-ext-diff --no-renames --raw "$reviewed" "$head" | cut -d' ' -f1,2)" = ":100644 100644" ] || exit 1

g diff --no-ext-diff --no-textconv --no-renames -U0 "$reviewed" "$head" -- game/src/flags.ts | awk '
  /^(diff|index|---|\+\+\+|@@)/ { next }
  /^-export const [A-Z0-9_]+_ENABLED: boolean = false;$/ { sub(/^-/, ""); sub(/false/, "true"); old[++n] = $0; next }
  /^\+export const [A-Z0-9_]+_ENABLED: boolean = true;$/ { sub(/^\+/, ""); new[++m] = $0; next }
  { bad = 1 }
  END {
    if (bad || n == 0 || n != m) exit 1
    for (i = 1; i <= n; i++) if (old[i] != new[i]) exit 1
  }'
