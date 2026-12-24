#!/bin/sh
set -eu

usage() {
  cat <<'EOT'
Name the open pull requests that change a source file the checked-out branch changes too.

Usage:
  tools/shared-files.sh [--repo OWNER/REPO]

One line for each open pull request on main in the repository: its number, title and the shared files. Documents and the lists that
.gitattributes marks merge=union are left out. tools/open-pr.sh runs this after a push. It only informs: agree with the other
author when both change the same function. Exit codes: 0 done, any other: could not tell.
EOT
}

fail() {
  printf 'shared-files: %s\n' "$*" >&2
  exit 2
}
GH_LIST_WHO=shared-files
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
cd "$(git rev-parse --show-toplevel)"
branch=$(git branch --show-current)

pulls=$(gh_list "repos/$repo/pulls?state=open&base=main&per_page=100") || exit $?
others=$(printf '%s\n' "$pulls" | jq -r --arg b "$branch" --arg r "$repo" \
  "$SAME_REPO_JQ"'.[][] | select(from_repo($r) and .head.ref != $b) | .number')
others=$(pulls_with_head "$repo" $others) || exit $?
[ -n "$others" ] || exit 0

refs=refs/shared-files/$$
mine=$(mktemp "${TMPDIR:-/tmp}/shared-files.XXXXXX")
trap 'status=$?; rm -f "$mine"; git for-each-ref --format="delete %(refname)" "$refs" | git update-ref --stdin || :; exit "$status"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
set -- "+refs/heads/main:$refs/main"
for n in $others; do set -- "$@" "+refs/pull/$n/head:$refs/$n"; done
github_retry 'fetch the open pull requests' git fetch -q "https://github.com/$repo.git" "$@" || exit $?

sources() {
  git -c core.quotePath=false diff --name-only --no-renames "$refs/main...$1"
}
own=$(sources HEAD) || fail "git could not list the files this branch changes"
printf '%s\n' "$own" | git check-attr --stdin merge | sed -n '/: merge: union$/d; s/: merge: [^:]*$//p' | grep -v '\.md$' >"$mine" || exit 0
for n in $others; do
  theirs=$(sources "$refs/$n") || { printf 'shared-files: could not list the files of pull request %s\n' "$n" >&2; continue; }
  shared=$(printf '%s\n' "$theirs" | grep -Fx -f "$mine" || :)
  [ -n "$shared" ] || continue
  title=$(printf '%s\n' "$pulls" | jq -r --argjson n "$n" '.[][] | select(.number == $n) | .title')
  printf 'pull request %s (%s) also changes: %s\n' "$n" "$title" \
    "$(printf '%s\n' "$shared" | awk 'NR <= 5 { printf "%s%s", (NR > 1 ? ", " : ""), $0 } END { if (NR > 5) printf " and %d more", NR - 5 }')"
done
