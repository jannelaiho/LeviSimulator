#!/usr/bin/env bash
# playtest-list.sh must list pull requests with untested items and skip those that say "Nothing".
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/prs.json" <<'JSON'
[{"number":1,"title":"feat: sleds","url":"u1","body":"## What changed\n\n<!-- hint -->\nTow friends on a sled.\n\n## Not verified\n\n<!-- x -->\n- Real phone touch\n\n## Release notes\n"},
{"number":3,"title":"fix: bullets","url":"u3","body":"## What changed\nx\n\n## Not verified\n\n<!-- a -> b\nsecond -->\n- Nothing\n"},
{"number":2,"title":"fix: tidy","url":"u2","body":"## What changed\nx\n\n## Not verified\n\nNothing.\n"}]
JSON
out=$(bash "$root/tools/playtest-list.sh" --json "$tmp/prs.json")
grep -q 'feat: sleds' <<<"$out" || { echo "missing sleds: $out" >&2; exit 1; }
grep -q 'Check: Real phone touch' <<<"$out" || { echo "missing check: $out" >&2; exit 1; }
grep -q 'Try: Tow friends on a sled.' <<<"$out" || { echo "missing try: $out" >&2; exit 1; }
if grep -q 'fix: bullets' <<<"$out" || grep -q 'second' <<<"$out"; then echo "leaked: $out" >&2; exit 1; fi
if grep -q 'fix: tidy' <<<"$out"; then echo "listed a verified PR: $out" >&2; exit 1; fi
sh "$root/tools/playtest-list.sh" --help | grep -q '^Usage:' || { echo 'sh could not run it' >&2; exit 1; }
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/bin/sh
printf '%s\n' "$@" >>"$GH_LOG"
SH
chmod +x "$tmp/bin/gh"
asked() {
  : >"$tmp/gh.log"
  GH_LOG="$tmp/gh.log" PATH="$tmp/bin:$PATH" bash "$root/tools/playtest-list.sh" --repo o/r --since "$1" >/dev/null
  grep '^q=' "$tmp/gh.log"
}
got=$(asked 2026-12-23)
[[ $got == *' merged:>=2026-12-23' ]] || { echo "a date skipped its own day: $got" >&2; exit 1; }
got=$(asked 2026-12-23T14:30:00Z)
[[ $got == *' merged:>2026-12-23T14:30:00Z' ]] || { echo "a time changed: $got" >&2; exit 1; }
for bad in '2026-12-23 14:30' 2026-12-23T14:30 2026-12-23T14:30:00+02:00 yesterday; do
  code=0
  err=$(bash "$root/tools/playtest-list.sh" --json "$tmp/prs.json" --since "$bad" 2>&1 >/dev/null) || code=$?
  [[ $code == 2 && $err == *"$bad"* ]] || { echo "took '$bad' (exit $code): $err" >&2; exit 1; }
done
echo ok
