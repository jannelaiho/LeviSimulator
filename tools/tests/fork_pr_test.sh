#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/up/stream/pulls/7')
    jq -n --arg sha "$HEAD_SHA" '{user:{login:"stranger"},head:{sha:$sha,repo:{full_name:"stranger/stream"}}}' ;;
  'api --paginate repos/up/stream/pulls/7/files?per_page=100 --jq .[].filename')
    printf '%s\n' game/src/a.ts tools/run-e2e.sh .github/workflows/x.yml ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" HEAD_SHA=1111111111111111111111111111111111111111

out=$(sh "$root/tools/fork-pr.sh" inspect 7 --repo up/stream)
grep -Fq 'from: stranger/stream at 1111' <<<"$out"
grep -Fq '    .github/workflows/x.yml' <<<"$(sed -n '/look hard/,$p' <<<"$out")"
grep -Fq '    tools/run-e2e.sh' <<<"$(sed -n '/look hard/,$p' <<<"$out")"
if sed -n '/look hard/,$p' <<<"$out" | grep -Fq 'game/src/a.ts'; then echo 'FAIL an ordinary source file was flagged' >&2; exit 1; fi

# The approval names a head; a moved head, a missing approval or a non-empty target is refused before anything is fetched.
if sh "$root/tools/fork-pr.sh" export 7 --repo up/stream --approved-head 2222222222222222222222222222222222222222 --dir "$tmp/x" 2>"$tmp/err"; then
  echo 'FAIL export accepted a head the owner did not approve' >&2; exit 1
fi
grep -Fq 'the owner approves the new head first' "$tmp/err"
if sh "$root/tools/fork-pr.sh" export 7 --repo up/stream --dir "$tmp/x" 2>"$tmp/err"; then
  echo 'FAIL export ran without an approved head' >&2; exit 1
fi

# The sandbox drops credentials, hides the home directory and cuts the network. Skipped where the kernel cannot do that.
mkdir "$tmp/tree"
if sh "$root/tools/fork-pr.sh" sandbox "$tmp/tree" -- true 2>/dev/null; then
  out=$(GH_TOKEN=secret CLOUDFLARE_API_TOKEN=secret sh "$root/tools/fork-pr.sh" sandbox "$tmp/tree" -- sh -c \
    'printf "%s|%s|%s" "${GH_TOKEN:-}${CLOUDFLARE_API_TOKEN:-}" "$(ls -A "$HOME" | wc -l | tr -d " ")" "$(pwd)"')
  [[ "$out" == "||$tmp/tree" || "$out" == "|0|$tmp/tree" ]] || { echo "FAIL sandbox leaked: $out" >&2; exit 1; }
  if sh "$root/tools/fork-pr.sh" sandbox "$tmp/tree" -- python3 -c 'import socket;socket.create_connection(("1.1.1.1",53),2)' 2>/dev/null; then
    echo 'FAIL the sandbox has network access' >&2; exit 1
  fi
fi
echo 'PASS fork-pr inspects read-only, exports only the approved head and sandboxes without credentials or network'
