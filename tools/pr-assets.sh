#!/bin/sh
# usage: tools/pr-assets.sh <branch> <file>...
# Puts screenshots on the pr-assets branch under pr/<branch>/ and pushes that branch (never the code branch).
# Link them as https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<file>?raw=true
set -e
if [ "$#" -lt 2 ]; then
  echo "usage: $0 <branch> <file>..." >&2
  exit 2
fi
branch=$1
shift
for f in "$@"; do
  [ -f "$f" ] || {
    echo "pr-assets: no such file: $f" >&2
    exit 1
  }
done
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
cleanup() { git -C "$root" worktree remove --force "$tmp/wt" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" fetch -q origin pr-assets
git -C "$root" worktree add -q --detach "$tmp/wt" origin/pr-assets
mkdir -p "$tmp/wt/pr/$branch"
for f in "$@"; do
  cp "$f" "$tmp/wt/pr/$branch/"
done
git -C "$tmp/wt" add pr
git -C "$tmp/wt" commit -q -m "docs: add screenshots for $branch"
git -C "$tmp/wt" push -q origin HEAD:pr-assets
git -C "$tmp/wt" log -1 --format='%h %ae %s'
