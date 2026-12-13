#!/usr/bin/env bash
# workflow-notes.sh must list pull requests with workflow notes and skip empty or "Nothing" ones.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/prs.json" <<'JSON'
[{"number":1,"title":"feat: sleds","url":"u1","body":"## Workflow notes\n\n<!-- hint -->\n- look.mjs has no --date option\n\n## Not verified\n- x\n"},
{"number":2,"title":"fix: tidy","url":"u2","body":"## Workflow notes\n\nNothing.\n"},
{"number":3,"title":"fix: old","url":"u3","body":"## What changed\nx\n"},
{"number":4,"title":"fix: hidden","url":"u4","body":"## Workflow notes\n\n<!-- a\nsecond -->\n"}]
JSON
out=$(bash "$root/tools/workflow-notes.sh" --json "$tmp/prs.json")
grep -q 'feat: sleds' <<<"$out" || { echo "missing sleds: $out" >&2; exit 1; }
grep -q 'look.mjs has no --date' <<<"$out" || { echo "missing note: $out" >&2; exit 1; }
if grep -Eq 'fix: (tidy|old|hidden)|second|Not verified' <<<"$out"; then echo "leaked: $out" >&2; exit 1; fi
echo ok
