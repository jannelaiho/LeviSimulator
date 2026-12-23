#!/bin/sh
# usage: tools/pr-assets.sh --confirm <branch> <file>...
# Puts screenshots on the pr-assets branch under pr/<branch>/ (a <branch> that already starts with pr/ is not
# nested twice) and pushes that branch (never the code branch).
# Prints a ready Markdown image link for each file at the end, also for one that was already there.
set -e
usage() {
  echo "usage: $0 --confirm <branch> <file>..." >&2
  echo "files go under pr/<branch>/; a <branch> that already starts with pr/ is not nested twice" >&2
}
if [ "${1-}" = "-h" ] || [ "${1-}" = "--help" ]; then
  usage
  exit 0
fi
if [ "${1-}" != "--confirm" ]; then
  echo "pr-assets: pushing screenshots requires --confirm" >&2
  usage
  exit 2
fi
shift
if [ "$#" -lt 2 ]; then
  usage
  exit 2
fi
branch=${1#pr/}
shift
for f in "$@"; do
  [ -f "$f" ] || {
    echo "pr-assets: no such file: $f" >&2
    exit 1
  }
done
root=$(git rev-parse --show-toplevel)
git -C "$root" check-ref-format --branch "$branch" >/dev/null || {
  echo "pr-assets: invalid branch name: $branch" >&2
  exit 2
}
tmp=$(mktemp -d)
cleanup() { git -C "$root" worktree remove --force "$tmp/wt" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" fetch -q origin pr-assets
git -C "$root" worktree add -q --detach "$tmp/wt" origin/pr-assets
attempt=1
while :; do
  mkdir -p "$tmp/wt/pr/$branch"
  for f in "$@"; do
    cp "$f" "$tmp/wt/pr/$branch/"
  done
  git -C "$tmp/wt" add pr
  if git -C "$tmp/wt" diff --cached --quiet; then
    echo "pr-assets: already on pr-assets, nothing to push" >&2
    break
  fi
  git -C "$tmp/wt" commit -q -m "docs: add screenshots for $branch"
  git -C "$tmp/wt" push -q origin HEAD:pr-assets && break
  if [ "$attempt" -gt 3 ]; then
    echo "pr-assets: push failed $attempt times, giving up" >&2
    exit 1
  fi
  echo "pr-assets: push failed, retrying on the latest pr-assets ($attempt of 3)" >&2
  sleep "$attempt"
  attempt=$((attempt + 1))
  git -C "$root" fetch -q origin pr-assets
  git -C "$tmp/wt" reset -q --hard origin/pr-assets
done
git -C "$tmp/wt" log -1 --format='%h %ae %s'
repo=$(git -C "$root" config remote.origin.url | sed -E 's#\.git/*$##; s#.*[/:]([^/:]+/[^/]+)$#\1#')
for f in "$@"; do
  name=$(basename "$f")
  printf '![%s](https://github.com/%s/blob/pr-assets/pr/%s/%s?raw=true)\n' "${name%.*}" "$repo" "$branch" "$(printf %s "$name" | sed 's/%/%25/g; s/ /%20/g; s/(/%28/g; s/)/%29/g; s/#/%23/g; s/?/%3F/g')"
done
