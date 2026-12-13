#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/repo/tools" "$tmp/bin"
cp "$root/tools/set-git-identity.sh" "$tmp/repo/tools/"
git -C "$tmp/repo" init -q
cat >"$tmp/bin/gh" <<'EOF2'
#!/bin/sh
[ "${FAIL_GH:-false}" = false ] || exit 1
printf 'person\t123\t%s\n' "$TEST_NAME"
EOF2
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" TEST_NAME="Pat Person"
# The cloud container's own global identity is an agent's; the checkout's config must win over it.
export GIT_CONFIG_GLOBAL="$tmp/global"
git config --file "$GIT_CONFIG_GLOBAL" user.name Claude
git config --file "$GIT_CONFIG_GLOBAL" user.email noreply@anthropic.com

identity() { printf '%s <%s>' "$(git -C "$tmp/repo" config user.name)" "$(git -C "$tmp/repo" config user.email)"; }

CLAUDE_CODE_REMOTE= sh "$tmp/repo/tools/set-git-identity.sh"
[[ $(identity) == 'Claude <noreply@anthropic.com>' ]] || { echo 'FAIL identity changed outside a cloud session' >&2; exit 1; }

CLAUDE_CODE_REMOTE=true sh "$tmp/repo/tools/set-git-identity.sh" >/dev/null
[[ $(identity) == 'Pat Person <123+person@users.noreply.github.com>' ]] || {
  echo "FAIL cloud session identity is $(identity)" >&2
  exit 1
}

# A rebase rewrites the committer with the configured identity, which is what the merge workflow checks.
git -C "$tmp/repo" commit -q --allow-empty -m base
git -C "$tmp/repo" checkout -q -b feature
git -C "$tmp/repo" commit -q --allow-empty -m feature
git -C "$tmp/repo" checkout -q -
git -C "$tmp/repo" commit -q --allow-empty -m main
git -C "$tmp/repo" checkout -q feature
git -C "$tmp/repo" rebase -q --force-rebase "@{-1}"
[[ $(git -C "$tmp/repo" log -1 --format=%ce) == 123+person@users.noreply.github.com ]] || {
  echo 'FAIL a rebase did not keep the person as committer' >&2
  exit 1
}

TEST_NAME= sh "$tmp/repo/tools/set-git-identity.sh" --force >/dev/null
[[ $(git -C "$tmp/repo" config user.name) == person ]] || { echo 'FAIL an account with no name did not fall back to its login' >&2; exit 1; }

# An identity that is not an agent's is somebody's own and is kept, even in a cloud session; --force replaces it.
git -C "$tmp/repo" config user.name 'Own Name'
git -C "$tmp/repo" config user.email own@example.com
CLAUDE_CODE_REMOTE=true sh "$tmp/repo/tools/set-git-identity.sh" >/dev/null
[[ $(identity) == 'Own Name <own@example.com>' ]] || { echo "FAIL an existing identity was overwritten: $(identity)" >&2; exit 1; }
FAIL_GH=true CLAUDE_CODE_REMOTE=true sh "$tmp/repo/tools/set-git-identity.sh" >/dev/null
sh "$tmp/repo/tools/set-git-identity.sh" --force >/dev/null
[[ $(git -C "$tmp/repo" config user.name) == 'Pat Person' ]] || { echo 'FAIL --force did not replace the identity' >&2; exit 1; }

git -C "$tmp/repo" config user.name Claude
git -C "$tmp/repo" config user.email noreply@anthropic.com
if FAIL_GH=true CLAUDE_CODE_REMOTE=true sh "$tmp/repo/tools/set-git-identity.sh" >"$tmp/out"; then
  echo 'FAIL a GitHub lookup error was ignored' >&2
  exit 1
fi
grep -Fq 'git config user.name' "$tmp/out"
printf '%s\n' 'PASS a cloud session commits and rebases as the GitHub account it works for'
