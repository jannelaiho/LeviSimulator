#!/usr/bin/env bash
set -euo pipefail

# Under set -e a failing left side of && and a command that starts with ! never stop a script, so a check written so
# cannot fail. Such a line needs a || that exits, or one line for each check.
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

silent() {
  awk '
    { line = held $0; held = "" }
    line ~ /\\$/ { sub(/\\$/, "", line); held = line; next }
    {
      gsub(/\047[^\047]*\047/, "text", line)
      gsub(/\[\[ [^]]*\]\]/, "[[ ]]", line)
      gsub(/[0-9]*>&[0-9]/, "", line)
      sub(/^.*; (do|then) /, "", line)
    }
    line ~ /(\|\||&&|;|\{) *(exit|fail|die|return|break|continue)( |;|$)/ || line ~ /\|\|( \{| [a-z]+=.*)?$/ { next }
    line ~ /^[ \t]*! / || line ~ /^[ \t]*(\[\[?|test|grep|diff|cmp) .*(&& (! )?|\| )(\[\[?|test|grep|diff|cmp) [^&]*$/ && line ~ /&&/ { print FILENAME ":" FNR ": " $0 }
  ' "$@"
}

cat >"$tmp/bad.sh" <<'BAD'
! grep -q a "$out"
  ! tool --confirm \
    >"$out" 2>&1
grep -q a "$out" && grep -q b "$out"
[ -s "$out" ] && ! grep -q b "$out"
[[ -s $out ]] && tail -1 "$out" | grep -q b
! grep -q a "$out" || { cat "$out"; echo 'FAIL and no exit'; }
! grep -q a "$out" || true
! grep -Fq '|| exit 1' "$out"
grep -q a "$out" && grep -q b "$out" || echo FAIL
[ -s "$out" ] && grep -q b "$out" 2>&1
for f in a b; do [ -s "$f" ] && grep -q b "$f"; done
BAD
[[ $(silent "$tmp/bad.sh" | wc -l) -eq 11 ]] || { silent "$tmp/bad.sh" >&2; echo 'FAIL not every silent check was found' >&2; exit 1; }
cat >"$tmp/good.sh" <<'GOOD'
! grep -q a "$out" || exit 1
grep -q a "$out" && grep -q b "$out" || { cat "$out"; exit 1; }
grep -q a "$out" && fail 'a is there'
[ -s "$out" ] && break
[[ -s $out && -s $err ]]
[ -n "$DOWN" ] && echo down
! grep -q a "$out" || {
  exit 1
}
! out=$(tool) || out="passed: $out"
GOOD
[[ -z $(silent "$tmp/good.sh") ]] || { silent "$tmp/good.sh" >&2; echo 'FAIL a check that can fail was called silent' >&2; exit 1; }

cd "$root/tools/tests"
found=$(for test in *_test.sh; do [ "$test" = can_fail_test.sh ] || silent "$test"; done)
[[ -z $found ]] || { printf '%s\nFAIL these checks cannot stop their test: put each on its own line, or end it with || { ...; exit 1; }\n' "$found" >&2; exit 1; }
echo 'PASS no check in the tools tests is written so that it cannot fail'
