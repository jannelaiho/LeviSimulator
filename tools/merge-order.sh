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
A conflict in documents alone (Markdown that is not an agent rule) only gives a warning: resolving it keeps the review and the
test:pr record. One that conflicts with main loses its place until it has merged main in. A branch without a pull request of its own in the
repository that is based on main (a fork's, a stacked one) waits for nobody.
Exit codes: 0 nothing goes first, 3 another one does, or this branch itself conflicts with main (the output says what to do),
any other: could not tell (75 when a call after the first found GitHub down).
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
[ -n "$mine" ] || { printf 'merge-order: %s has no open pull request on main in %s, so it waits for nobody\n' "$branch" "$repo"; exit 0; }
others=$(printf '%s\n' "$pulls" | jq -r --arg b "$branch" --arg r "$repo" --argjson idle "${MERGE_ORDER_IDLE_SECONDS:-7200}" \
  '.[][] | select(.head.repo.full_name == $r and .head.ref != $b and (now - (.updated_at | fromdateiso8601)) < $idle) | .number')

refs=refs/merge-order/$$
trap 'status=$?; git for-each-ref --format="delete %(refname)" "$refs" | git update-ref --stdin || :; exit "$status"' EXIT
trap '' PIPE
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
set -- "+refs/heads/main:$refs/main"
for n in $others; do set -- "$@" "+refs/pull/$n/head:$refs/$n"; done
github_retry 'fetch the open pull requests' git fetch -q "https://github.com/$repo.git" "$@" || exit $?

# conflicts A B prints the files in which A and B conflict, and answers 1 when there are none, 2 when git could not try.
conflicts() {
  conflict_status=0
  tried=$(git merge-tree --write-tree --name-only --no-messages "$1" "$2") || conflict_status=$?
  case "$conflict_status" in
    0) return 1 ;;
    1) printf '%s\n' "$tried" | sed 1d | sort -u ;;
    *) printf 'merge-order: git could not try the merge of %s and %s\n' "$1" "$2" >&2; return 2 ;;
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

# only_documents FILES: resolving a conflict in these files keeps the review and the test:pr record.
only_documents() {
  printf '%s\n' "$1" | while IFS= read -r file; do doc_path "$file" || exit 1; done
}

indented() { printf '%s\n' "$1" | sed 's/^/  /'; }

status=0
files=$(conflicts HEAD "$refs/main") || status=$?
if [ "$status" = 0 ] && only_documents "$files"; then
  printf 'merge-order: warning: this branch conflicts with main in documents, which stops no test run; merge main in before the merge:\n%s\n' "$(indented "$files")"
elif [ "$status" = 0 ]; then
  printf 'merge-order: this branch conflicts with main in:\n%s\nmerge main in (tools/open-pr.sh --confirm --merge-main names the files too), have the conflict reviewed, then run again\n' "$(indented "$files")"
  exit 3
fi
[ "$status" -le 1 ] || exit "$status"

my_time=$(clean_since "$mine") || exit $?
first=0
unknown=0
# goes_first PR: whether it goes before this one. One that cannot be judged must not hide another that goes first.
goes_first() {
  files=$(conflicts HEAD "$refs/$1") || return $?
  status=0
  conflicts "$refs/main" "$refs/$1" >/dev/null || status=$?
  [ "$status" != 0 ] || return 1
  [ "$status" = 1 ] || return "$status"
  time=$(clean_since "$1") || { status=$?; [ "$status" != 1 ] || status=2; return "$status"; }
  [ -n "$time" ] || return 1
  [ -n "$my_time" ] || return 0
  [ "$(printf '%s %09d\n' "$time" "$1" "$my_time" "$mine" | LC_ALL=C sort | head -n 1)" = "$(printf '%s %09d' "$time" "$1")" ]
}
for n in $others; do
  answer=0
  goes_first "$n" || answer=$?
  case "$answer" in
    0)
      if only_documents "$files"; then
        printf 'merge-order: warning: pull request %s was reviewed first and conflicts with this one in documents, which stops no test run:\n%s\n' \
          "https://github.com/$repo/pull/$n" "$(indented "$files")"
        continue
      fi
      first=3
      printf 'merge-order: pull request %s goes first (reviewed clean at %s); this one conflicts with it in:\n%s\n' \
        "https://github.com/$repo/pull/$n" "$time" "$(indented "$files")"
      ;;
    1) ;;
    *) unknown=$answer ;;
  esac
done
if [ "$first" = 3 ]; then
  echo 'wait until it has merged, merge main in (tools/open-pr.sh --confirm --merge-main), have the conflict reviewed, then run again'
  exit 3
fi
exit "$unknown"
