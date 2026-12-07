#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >>"$GH_CALLS"
case "$*" in
  'pr view 42 --repo upstream/project --json headRefOid --jq .headRefOid') echo abc ;;
  'pr view 42 --repo upstream/project --json title,url,state,baseRefName,headRefName,headRefOid,files')
    printf '%s\n' '{"headRefOid":"abc"}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    echo '[[{"state":"COMMENTED","commit_id":"old","body":"Verdict: blocking findings"}]]' ;;
  'api repos/upstream/project/pulls/42/reviews --input '*) echo '{}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_CALLS="$tmp/calls"
printf '%s\n' '{"commit_id":"abc","event":"COMMENT"}' >"$tmp/review.json"
handoff=$("$root/tools/review-pr.sh" handoff 42 --repo upstream/project)
grep -Fq 'Follow-up review after old' <<<"$handoff"
grep -Fq 'git diff old abc' <<<"$handoff"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.json" --confirm >/dev/null
grep -Fq 'pr view 42 --repo upstream/project' "$GH_CALLS"
grep -Fq 'api repos/upstream/project/pulls/42/reviews' "$GH_CALLS"
printf '%s\n' 'PASS review handoff and submission target upstream explicitly'
