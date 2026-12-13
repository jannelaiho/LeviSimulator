#!/usr/bin/env bash
# sync-main.sh must move a stale origin/main to the newest */main ref.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
git init -q -b main "$tmp/up"
git -C "$tmp/up" commit -q --allow-empty -m one
git clone -q "$tmp/up" "$tmp/work"
git -C "$tmp/work" remote rename origin github
git -C "$tmp/work" update-ref refs/remotes/origin/main "$(git -C "$tmp/work" rev-parse HEAD)"
git -C "$tmp/up" commit -q --allow-empty -m two
mkdir "$tmp/work/tools"
cp "$root/tools/sync-main.sh" "$tmp/work/tools/"
(cd "$tmp/work" && sh tools/sync-main.sh)
want=$(git -C "$tmp/up" rev-parse main)
got=$(git -C "$tmp/work" rev-parse origin/main)
[ "$want" = "$got" ] || { echo "origin/main is $got, expected $want" >&2; exit 1; }
echo ok
