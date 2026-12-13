#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
# The mock answers the checkout's repository lookup (a fork of up/stream when IS_FORK is set) and `gh api repos/...` with PERMS.
cat >"$tmp/bin/gh" <<'EOF2'
#!/bin/sh
case "$*" in
  "api repos/{owner}/{repo}"*) if [ "${IS_FORK:-}" = 1 ]; then echo up/stream; else echo me/repo; fi ;;
  "api repos/"*) printf '%s\n' "$*" >>"$GH_CALLS"; [ -n "${PERMS:-}" ] || exit 1; echo "$PERMS" ;;
  *) exit 99 ;;
esac
EOF2
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_CALLS="$tmp/calls"

check() { # expected perms [env...]
  local want=$1 got; shift
  got=$(env "$@" sh "$root/tools/role.sh")
  [[ "$got" == "$want" ]] || { echo "FAIL role is $got, expected $want ($*)" >&2; exit 1; }
}
check maintainer PERMS=true,true,true,true
check maintainer PERMS=false,true,true,false
check collaborator PERMS=false,false,true,false
check contributor PERMS=false,false,false,true
check contributor PERMS=false,false,false,false
check unknown PERMS=
check contributor PERMS=false,false,false,false IS_FORK=1
# GH_REPO for the session is written only for a hook that was given an env file.
PERMS=true,true,true,true CLAUDE_ENV_FILE="$tmp/env" sh "$root/tools/role.sh" --hint >/dev/null
grep -Fxq 'export GH_REPO=me/repo' "$tmp/env" || { echo 'FAIL GH_REPO was not exported' >&2; exit 1; }
# A checkout of a fork asks about the upstream, not the fork the account owns.
: >"$tmp/calls"
check maintainer PERMS=true,true,true,true IS_FORK=1 >/dev/null
grep -Fq 'api repos/up/stream' "$tmp/calls" || { echo 'FAIL a fork checkout did not check the upstream' >&2; exit 1; }
hint=$(PERMS=false,false,false,false sh "$root/tools/role.sh" --hint)
[[ "$hint" == 'role: contributor on me/repo.'* ]] || { echo "FAIL hint: $hint" >&2; exit 1; }
echo 'PASS role detects maintainer, collaborator and contributor, and asks about the upstream of a fork'
