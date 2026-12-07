#!/bin/sh
set -eu

: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"

repo=$GITHUB_REPOSITORY
sha=$GITHUB_SHA
main_ref=$(git ls-remote origin refs/heads/main)
if [ -z "$main_ref" ]; then
  echo "release: could not read the current main ref" >&2
  exit 1
fi
main_sha=$(printf '%s\n' "$main_ref" | cut -f1)
if [ "$main_sha" != "$sha" ]; then
  echo "release: skipping stale main push $sha; current main is $main_sha"
  exit 0
fi
releases=$(gh api "repos/$repo/releases?per_page=100")

draft_release=$(printf '%s\n' "$releases" |
  jq -c '[.[] | select(.draft == true) | select(.tag_name | test("^v[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+$"))] | sort_by(.created_at) | last // empty')
draft_release_id=$(printf '%s\n' "$draft_release" | jq -r '.id // empty')
draft_tag=$(printf '%s\n' "$draft_release" | jq -r '.tag_name // empty')
published_tag=$(printf '%s\n' "$releases" |
  jq -r '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name // empty')
published_at=$(printf '%s\n' "$releases" |
  jq -r '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .published_at // empty')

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

commits_file=$(mktemp)
pull_requests_file=$(mktemp)
notes_file=$(mktemp)
trap 'rm -f "$commits_file" "$pull_requests_file" "$notes_file"' EXIT HUP INT TERM
if [ -n "$published_tag" ]; then
  if [ -z "$published_at" ]; then
    echo "release: published release $published_tag has no publish time" >&2
    exit 1
  fi
  git rev-list --reverse "$published_tag..$sha" > "$commits_file"
  gh pr list --repo "$repo" --base main --state merged \
    --search "merged:>=${published_at%%T*}" --limit 1000 \
    --json body,closingIssuesReferences,mergeCommit,number > "$pull_requests_file"
else
  git rev-list --reverse "$sha" > "$commits_file"
  gh pr list --repo "$repo" --base main --state merged --limit 1000 \
    --json body,closingIssuesReferences,mergeCommit,number > "$pull_requests_file"
fi
node tools/release-notes.mjs "$commits_file" "$pull_requests_file" "$repo" > "$notes_file"

if [ -n "$draft_tag" ]; then
  still_draft=$(gh api "repos/$repo/releases/$draft_release_id" --jq .draft)
  if [ "$still_draft" != true ]; then
    echo "release: $tag was published while the draft was being updated" >&2
    exit 1
  fi
  current_tag_sha=$(git ls-remote origin "refs/tags/$tag" | cut -f1)
  if [ -n "$current_tag_sha" ]; then
    git push --force-with-lease="refs/tags/$tag:$current_tag_sha" origin "$sha:refs/tags/$tag"
  else
    git push origin "$sha:refs/tags/$tag"
  fi
  still_draft=$(gh api "repos/$repo/releases/$draft_release_id" --jq .draft)
  if [ "$still_draft" != true ]; then
    echo "release: $tag was published while its tag was being updated" >&2
    exit 1
  fi
  gh release edit "$tag" --repo "$repo" --target "$sha" --title "$tag" --notes-file "$notes_file"
  echo "Updated draft release $tag for $sha"
else
  gh release create "$tag" --repo "$repo" --draft --target "$sha" --title "$tag" --notes-file "$notes_file"
  echo "Created draft release $tag for $sha"
fi
