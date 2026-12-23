#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'EOF2'
#!/bin/sh
case "$*" in
  *'issues?state=all'*) [ "${MOCK_LIST:-ok}" = ok ] || { echo 'gh: Bad credentials (HTTP 401)' >&2; exit 1; }; echo 7 ;;
  *'-X POST'*) cat >/dev/null; echo High ;;
  *issue-field-values*) [ "${MOCK_FIELDS:-ok}" != fail ] || { echo 'gh: Bad credentials (HTTP 401)' >&2; exit 1; }
    [ "${MOCK_FIELDS:-ok}" = none ] || echo 99 ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF2
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH"
run() { "$root/tools/set_priority.sh" --confirm 5 high >"$tmp/out" 2>&1 || status=$?; }

status=0; run
test "$status" = 0
grep -Fq 'Set issue 5 Priority to High' "$tmp/out"

status=0; MOCK_FIELDS=fail run
test "$status" = 2
grep -Fq 'Bad credentials' "$tmp/out"
grep -Fq 'could not read the field values' "$tmp/out"
! grep -Fq 'no issue in this repository has a Priority' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL a refused read was called a missing field' >&2; exit 1; }

status=0; MOCK_LIST=fail run
test "$status" = 2
grep -Fq 'Bad credentials' "$tmp/out"
grep -Fq 'could not list issues' "$tmp/out"

status=0; MOCK_FIELDS=none run
test "$status" = 2
grep -Fq 'set PRIORITY_FIELD_ID' "$tmp/out"

printf '%s\n' 'PASS set_priority reports gh failures apart from a missing Priority field'
