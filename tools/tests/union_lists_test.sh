#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$tmp/gitconfig"
: >"$GIT_CONFIG_GLOBAL"
export GIT_AUTHOR_NAME=Person GIT_AUTHOR_EMAIL=1+person@users.noreply.github.com
export GIT_COMMITTER_NAME=Person GIT_COMMITTER_EMAIL=1+person@users.noreply.github.com

lists=$(grep -v '^#' "$root/.gitattributes" | awk '$2 == "merge=union" { print $1 }')
[ -n "$lists" ] || { echo "FAIL: no merge=union lists in .gitattributes"; exit 1; }

git init -q -b main "$tmp/repo"
cd "$tmp/repo"
cp "$root/.gitattributes" .
for f in $lists; do
  mkdir -p "$(dirname "$f")"
  cp "$root/$f" "$f"
done
git add -A && git commit -q -m base

git checkout -q -b one main
for f in $lists; do printf '%s\n' "first-entry-one" >>"$f"; done
git commit -qam one
git checkout -q -b two main
for f in $lists; do printf '%s\n' "first-entry-two" >>"$f"; done
git commit -qam two
git rebase one >/dev/null 2>&1 || { echo "FAIL: rebase of two onto one conflicted in a merge=union list"; exit 1; }
for f in $lists; do
  grep -q first-entry-one "$f" && grep -q first-entry-two "$f" || { echo "FAIL: $f lost an entry"; exit 1; }
done
echo "ok: two branches appending to every merge=union list rebase without a conflict"
