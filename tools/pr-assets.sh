#!/bin/sh
# usage: tools/pr-assets.sh --confirm <branch> <file>...
# Puts screenshots on the pr-assets branch under pr/<branch>/ (a <branch> that already starts with pr/ is not
# nested twice) and pushes that branch (never the code branch).
# The stored name carries a hash of the content (shot.png -> shot-1a2b3c4d5e.png): a branch name is used again after a
# merge, and the pictures of the merged pull request must stay as they were.
# A look-pairs sheet (sheet-painted-of-<mark>.jpg) is stored without its mark, which stays in the link's text: a cloud
# session's way to GitHub breaks some image links whose address holds long hex strings.
# Standard output holds only a ready Markdown image link for each file, also for one that was already there.
set -e
usage() {
  echo "usage: $0 --confirm <branch> <file>..." >&2
  echo "files go under pr/<branch>/ with a hash of the content in the name; a <branch> that already starts with pr/ is not nested twice" >&2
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
# A repository of its own: a shallow or filtered fetch in this checkout would leave it shallow or partial for
# good. It sits inside the git directory, with a copy of its config, so identity and credentials still apply.
common=$(cd "$root" && cd "$(git rev-parse --git-common-dir)" && pwd)
tmp=$(mktemp -d "$common/pr-assets.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
git init -q --bare "$tmp/repo"
cp "$common/config" "$tmp/repo/config"
git config --file "$tmp/repo/config" core.bare true
assets() { GIT_INDEX_FILE="$tmp/index" git --git-dir="$tmp/repo" "$@"; }
# Only the newest commit and its folder listings: the pictures themselves are never downloaded.
latest() {
  assets fetch -q --no-tags --depth 1 --filter=blob:none origin refs/heads/pr-assets
  tip=$(assets rev-parse FETCH_HEAD)
}
stored() {
  hash=$(assets hash-object -w --no-filters --stdin <"$1")
  name=$(basename "$1" | sed -E 's/^(sheet-[a-z]+)-of-[0-9a-f]{12}(\.[a-z]+)$/\1\2/')
  short=$(printf %.10s "$hash")
  case $name in
    *.*) name=${name%.*}-$short.${name##*.} ;;
    *) name=$name-$short ;;
  esac
}
latest
attempt=1
while :; do
  assets read-tree "$tip"
  for f in "$@"; do
    stored "$f"
    assets update-index --add --cacheinfo 100644 "$hash" "pr/$branch/$name"
  done
  tree=$(assets write-tree --missing-ok)
  head=$tip
  if [ "$tree" = "$(assets rev-parse "$tip^{tree}")" ]; then
    echo "pr-assets: already on pr-assets, nothing to push" >&2
    break
  fi
  head=$(assets commit-tree "$tree" -p "$tip" -m "docs: add screenshots for $branch")
  assets push -q origin "$head:refs/heads/pr-assets" >&2 && break
  if [ "$attempt" -gt 3 ]; then
    echo "pr-assets: push failed $attempt times, giving up" >&2
    exit 1
  fi
  echo "pr-assets: push failed, retrying on the latest pr-assets ($attempt of 3)" >&2
  sleep "$attempt"
  attempt=$((attempt + 1))
  latest
done
assets log -1 --format='%h %ae %s' "$head" >&2
repo=$(git -C "$root" config remote.origin.url | sed -E 's#\.git/*$##; s#.*[/:]([^/:]+/[^/]+)$#\1#')
for f in "$@"; do
  stored "$f"
  shown=$(basename "$f")
  printf '![%s](https://github.com/%s/blob/pr-assets/pr/%s/%s?raw=true)\n' "${shown%.*}" "$repo" "$branch" "$(printf %s "$name" | sed 's/%/%25/g; s/ /%20/g; s/(/%28/g; s/)/%29/g; s/#/%23/g; s/?/%3F/g')"
done
