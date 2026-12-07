#!/bin/sh
set -eu

: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"

repo=$GITHUB_REPOSITORY
sha=$GITHUB_SHA
releases=$(gh api "repos/$repo/releases?per_page=100")

draft_tag=$(printf '%s\n' "$releases" |
  jq -r '[.[] | select(.draft == true) | select(.tag_name | test("^v[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+$"))] | sort_by(.created_at) | last | .tag_name // empty')
published_tag=$(printf '%s\n' "$releases" |
  jq -r '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name // empty')

if [ -n "$draft_tag" ]; then
  tag=$draft_tag
else
  today=$(date -u +%Y.%m.%d)
  number=1
  while git ls-remote --exit-code origin "refs/tags/v${today}.${number}" >/dev/null 2>&1; do
    number=$((number + 1))
  done
  tag="v${today}.${number}"
fi

if [ -n "$published_tag" ]; then
  notes=$(gh api --method POST "repos/$repo/releases/generate-notes" \
    -f "tag_name=$tag" \
    -f "target_commitish=$sha" \
    -f "previous_tag_name=$published_tag" \
    --jq .body)
else
  notes=$(gh api --method POST "repos/$repo/releases/generate-notes" \
    -f "tag_name=$tag" \
    -f "target_commitish=$sha" \
    --jq .body)
fi

notes_file=$(mktemp)
trap 'rm -f "$notes_file"' EXIT HUP INT TERM
printf '%s\n' "$notes" > "$notes_file"

if [ -n "$draft_tag" ]; then
  still_draft=$(gh api "repos/$repo/releases/tags/$tag" --jq .draft)
  if [ "$still_draft" != true ]; then
    echo "release: $tag was published while the draft was being updated" >&2
    exit 1
  fi
  current_tag_sha=$(git ls-remote origin "refs/tags/$tag" | cut -f1)
  if [ -z "$current_tag_sha" ]; then
    echo "release: draft tag $tag disappeared while it was being updated" >&2
    exit 1
  fi
  git push --force-with-lease="refs/tags/$tag:$current_tag_sha" origin "$sha:refs/tags/$tag"
  gh release edit "$tag" --repo "$repo" --draft --target "$sha" --title "$tag" --notes-file "$notes_file"
  echo "Updated draft release $tag for $sha"
else
  gh release create "$tag" --repo "$repo" --draft --target "$sha" --title "$tag" --notes-file "$notes_file"
  echo "Created draft release $tag for $sha"
fi
