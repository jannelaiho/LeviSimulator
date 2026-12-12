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
  jq -c '
    [.[] |
      select(.draft == true) |
      select(
        .tag_name |
        test("^v((0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)|[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+)$")
      )
    ] |
    sort_by(.created_at) |
    last // empty
  ')
draft_release_id=$(printf '%s\n' "$draft_release" | jq -r '.id // empty')
draft_tag=$(printf '%s\n' "$draft_release" | jq -r '.tag_name // empty')
published_release=$(printf '%s\n' "$releases" |
  jq -c '
    [.[] |
      select(.draft == false and .prerelease == false) |
      select(.tag_name | test("^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"))
    ] |
    max_by([.tag_name[1:] | split(".")[] | tonumber]) // {}
  ')
published_semver=$(printf '%s\n' "$published_release" | jq -r '.tag_name[1:] // empty')
latest_published=$(printf '%s\n' "$releases" |
  jq -c '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last // {}')
published_tag=$(printf '%s\n' "$latest_published" | jq -r '.tag_name // empty')
published_at=$(printf '%s\n' "$latest_published" | jq -r '.published_at // empty')

# The semver releases before v0.1.55 were deleted when the history was rewritten, so the newest release left is an
# older date-named one. Until a semver release is published again, take the notes' starting point from the file.
baseline_file=tools/release-baseline
if [ -z "$published_semver" ] && [ -f "$baseline_file" ]; then
  read -r published_tag published_at < "$baseline_file"
fi

package_version=$(
  node -e '
    const version = require(process.argv[1]).version
    if (!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version)) process.exit(1)
    console.log(version)
  ' ./game/package.json
) || {
  echo "release: game/package.json has an invalid semantic version" >&2
  exit 1
}
version=$(
  node -e '
    const parse = (value) => value.split(".").map(Number)
    const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
    const packageVersion = parse(process.argv[1])
    const published = process.argv[2]
    if (!published) {
      console.log(process.argv[1])
      process.exit()
    }
    const current = parse(published)
    if (compare(packageVersion, current) > 0) {
      console.log(process.argv[1])
    } else {
      current[2]++
      console.log(current.join("."))
    }
  ' "$package_version" "$published_semver"
)
if printf '%s\n' "$draft_tag" |
  grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
then
  draft_version=${draft_tag#v}
  version=$(
    node -e '
      const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
      const draft = process.argv[1].split(".").map(Number)
      const calculated = process.argv[2].split(".").map(Number)
      console.log(compare(draft, calculated) >= 0 ? process.argv[1] : process.argv[2])
    ' "$draft_version" "$version"
  )
fi
tag="v$version"
while git ls-remote --exit-code origin "refs/tags/$tag" >/dev/null 2>&1; do
  if [ "$tag" = "$draft_tag" ]; then
    break
  fi
  version=$(
    node -e '
      const parts = process.argv[1].split(".").map(Number)
      parts[2]++
      console.log(parts.join("."))
    ' "$version"
  )
  tag="v$version"
done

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
    --json body,title,closingIssuesReferences,mergeCommit,number > "$pull_requests_file"
else
  git rev-list --reverse "$sha" > "$commits_file"
  gh pr list --repo "$repo" --base main --state merged --limit 1000 \
    --json body,title,closingIssuesReferences,mergeCommit,number > "$pull_requests_file"
fi
node tools/release-notes.mjs "$commits_file" "$pull_requests_file" "$repo" > "$notes_file"

if [ -n "$draft_tag" ]; then
  still_draft=$(gh api "repos/$repo/releases/$draft_release_id" --jq .draft)
  if [ "$still_draft" != true ]; then
    echo "release: $tag was published while the draft was being updated" >&2
    exit 1
  fi
  draft_tag_sha=$(git ls-remote origin "refs/tags/$draft_tag" | cut -f1)
  current_tag_sha=$(git ls-remote origin "refs/tags/$tag" | cut -f1)
  if [ "$draft_tag" = "$tag" ] && [ -n "$current_tag_sha" ]; then
    git push --force-with-lease="refs/tags/$tag:$current_tag_sha" origin "$sha:refs/tags/$tag"
  else
    git push origin "$sha:refs/tags/$tag"
  fi
  still_draft=$(gh api "repos/$repo/releases/$draft_release_id" --jq .draft)
  if [ "$still_draft" != true ]; then
    echo "release: $tag was published while its tag was being updated" >&2
    exit 1
  fi
  if [ "$draft_tag" != "$tag" ]; then
    gh release edit "$draft_tag" --repo "$repo" --tag "$tag" --target "$sha" --title "$tag" --notes-file "$notes_file"
    if [ -n "$draft_tag_sha" ]; then
      git push --force-with-lease="refs/tags/$draft_tag:$draft_tag_sha" origin ":refs/tags/$draft_tag"
    fi
  else
    gh release edit "$tag" --repo "$repo" --target "$sha" --title "$tag" --notes-file "$notes_file"
  fi
  echo "Updated draft release $tag for $sha"
else
  gh release create "$tag" --repo "$repo" --draft --target "$sha" --title "$tag" --notes-file "$notes_file"
  echo "Created draft release $tag for $sha"
fi
