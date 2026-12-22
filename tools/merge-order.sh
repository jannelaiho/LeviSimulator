#!/bin/sh
set -eu

usage() {
  cat <<'EOT'
Say whether another pull request should merge before the one of the checked-out branch.

Usage:
  tools/merge-order.sh [--repo OWNER/REPO]

Of two pull requests whose changes conflict with each other, the one whose first clean review is older merges first, so that its
test:pr run is not thrown away. npm run test:pr asks this before its browser tests. Another pull request counts only while its
latest review is clean, it merges with main without a conflict itself and something happened on it within the last 2 hours
(MERGE_ORDER_IDLE_SECONDS), so an abandoned one holds nobody up.
Exit codes: 0 nothing goes first, 3 another one does (the output names it and the files), 75 GitHub was down, 2 any other error.
EOT
}

fail() {
  printf 'merge-order: %s\n' "$*" >&2
  exit 2
}
GH_LIST_WHO=merge-order
. "$(dirname "$0")/gh-list.sh"

repo=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option: $1" ;;
  esac
done
[ -n "$repo" ] || repo=$(sh "$(dirname "$0")/role.sh" --print-repo) || exit $?
branch=$(git branch --show-current)
[ -n "$branch" ] || fail "no branch is checked out"

pulls=$(gh_list "repos/$repo/pulls?state=open&base=main&per_page=100") || exit $?
mine=$(printf '%s\n' "$pulls" | jq -r --arg b "$branch" --arg r "$repo" \
  '[.[][] | select(.head.ref == $b and .head.repo.full_name == $r)][0].number // ""')
others=$(printf '%s\n' "$pulls" | jq -r --arg b "$branch" --arg r "$repo" --argjson idle "${MERGE_ORDER_IDLE_SECONDS:-7200}" \
  '.[][] | select(.head.repo.full_name == $r and .head.ref != $b and (now - (.updated_at | fromdateiso8601)) < $idle) | .number')
[ -n "$others" ] || exit 0

refs=refs/merge-order/$$
trap 'git for-each-ref --format="delete %(refname)" "$refs" | git update-ref --stdin' EXIT
set -- "+refs/heads/main:$refs/main"
for n in $others; do set -- "$@" "+refs/pull/$n/head:$refs/$n"; done
github_retry 'fetch the open pull requests' git fetch -q "https://github.com/$repo.git" "$@" || exit $?

# conflicts A B prints the files in which A and B conflict, and answers 1 when there are none.
conflicts() {
  conflict_status=0
  tried=$(git merge-tree --write-tree --name-only --no-messages "$1" "$2") || conflict_status=$?
  case "$conflict_status" in
    0) return 1 ;;
    1) printf '%s\n' "$tried" | sed 1d | sort -u ;;
    *) fail "git could not try the merge of $1 and $2" ;;
  esac
}
# clean_since PR prints when its first clean review was posted, or nothing when its latest review is not clean.
clean_since() {
  reviews=$(gh_list "repos/$repo/pulls/$1/reviews?per_page=100") || return $?
  printf '%s\n' "$reviews" | jq -r '[.[][] | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR")
      | {at: .submitted_at, text: ((.body // "") | gsub("[*_]"; ""))} | select(.text | contains("Verdict:"))
      | .clean = (.text | contains("Verdict: no blocking findings"))]
    | if length > 0 and .[-1].clean then [.[] | select(.clean)][0].at else "" end'
}

my_time=
[ -z "$mine" ] || my_time=$(clean_since "$mine") || exit $?
first=0
for n in $others; do
  files=$(conflicts HEAD "$refs/$n") || { [ $? = 1 ] && continue || exit 2; }
  status=0
  conflicts "$refs/main" "$refs/$n" >/dev/null || status=$?
  [ "$status" != 0 ] || continue
  [ "$status" = 1 ] || exit 2
  time=$(clean_since "$n") || exit $?
  [ -n "$time" ] || continue
  if [ -n "$my_time" ]; then
    [ "$(printf '%s %09d\n' "$time" "$n" "$my_time" "$mine" | LC_ALL=C sort | head -n 1)" = "$(printf '%s %09d' "$time" "$n")" ] || continue
  fi
  first=3
  printf 'merge-order: pull request %s goes first (reviewed clean at %s); this one conflicts with it in:\n%s\n' \
    "https://github.com/$repo/pull/$n" "$time" "$(printf '%s\n' "$files" | sed 's/^/  /')"
done
exit "$first"
