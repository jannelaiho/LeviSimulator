#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Read or post the record that `npm run test:pr` passed, on the branch's open pull request. tools/pr.sh calls it.

Usage:
  tools/test-record.sh patch
  tools/test-record.sh find SELECTION
  tools/test-record.sh selection-of SHA
  tools/test-record.sh post SHA SELECTION T0 [RETRIED] --confirm

patch prints the verbatim patch id (whitespace counts) of HEAD against its merge base with origin/main, and fails when the work tree
has uncommitted or untracked files, since a run there tests something no commit holds.
find prints the link to a record on the pull request for HEAD's patch and the same E2E selection; it exits 1 when
there is none.
selection-of prints the selection of the newest record when that record is for SHA's patch, and exits 1 otherwise:
a test:fix run on top of it may then post its own record.
post comments the record for SHA, which must still be HEAD with a clean work tree. The merge gate
(tools/merge-ready-pr.sh) reads the newest record and merges only when its commit or its patch is the head's.
EOF
}

fail() {
  printf 'test-record: %s\n' "$*" >&2
  exit 2
}

marker='<!-- test:pr record -->'
root=$(git rev-parse --show-toplevel)

patch_of() {
  git -C "$root" patch-id --verbatim </dev/null >/dev/null 2>&1 || fail "git 2.40 or newer is needed (git patch-id --verbatim)"
  [ -z "$(git -C "$root" status --porcelain)" ] || fail "the work tree has uncommitted or untracked files"
  base=$(git -C "$root" merge-base origin/main "$1") || fail "no merge base with origin/main"
  id=$(git -C "$root" diff --binary "$base" "$1" | git -C "$root" patch-id --verbatim | cut -d' ' -f1)
  [ -n "$id" ] || fail "the branch has no change against origin/main"
  printf '%s\n' "$id"
}

# Sets repo and pr to the open pull request of the current branch, from a clone of the repository or of a fork.
# GH_REPO is cleared: a session in a fork points it at the upstream, but the head owner is the checkout's own.
find_pr() {
  branch=$(git -C "$root" symbolic-ref --short -q HEAD) || fail "HEAD is detached; check out the pull request's branch"
  repo_json=$(GH_REPO= gh api 'repos/{owner}/{repo}') || fail "cannot reach GitHub with gh"
  repo=$(printf '%s\n' "$repo_json" | jq -r '.parent.full_name // .full_name')
  head_owner=$(printf '%s\n' "$repo_json" | jq -r .owner.login)
  pr=$(gh api "repos/$repo/pulls?head=$head_owner:$branch&state=open" --jq '.[0].number // empty') ||
    fail "cannot list the pull requests of $repo"
  [ -n "$pr" ] || fail "branch $branch has no open pull request; open it with tools/open-pr.sh first"
}

case "${1:-}" in
  patch)
    [ "$#" = 1 ] || { usage >&2; exit 2; }
    patch_of HEAD
    ;;
  find)
    [ "$#" = 2 ] || { usage >&2; exit 2; }
    id=$(patch_of HEAD)
    find_pr
    # Only the newest record counts, as at the merge gate: an older one for this patch is stale once another followed.
    url=$(gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" |
      jq -r --arg m "$marker" --arg p "- Patch: \`$id\`" --arg s "- Selection: \`$2\`" \
        '[.[][] | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR")
          | select((.body // "") | startswith($m))][-1] // {}
          | select((.body // "") | split("\n") | map(rtrimstr("\r")) | index($p) != null and index($s) != null)
          | .html_url')
    [ -n "$url" ] || exit 1
    printf '%s\n' "$url"
    ;;
  selection-of)
    [ "$#" = 2 ] || { usage >&2; exit 2; }
    git -C "$root" cat-file -e "$2^{commit}" 2>/dev/null || fail "unknown commit $2"
    id=$(patch_of "$2")
    find_pr
    selection=$(gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" |
      jq -r --arg m "$marker" --arg p "- Patch: \`$id\`" \
        '[.[][] | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR")
          | select((.body // "") | startswith($m))][-1] // {}
          | (.body // "") | split("\n") | map(rtrimstr("\r"))
          | select(index($p) != null) | .[] | select(startswith("- Selection: `")) | ltrimstr("- Selection: `") | rtrimstr("`")')
    [ -n "$selection" ] || exit 1
    printf '%s\n' "$selection"
    ;;
  post)
    [ "$#" -ge 5 ] && [ "$#" -le 6 ] || { usage >&2; exit 2; }
    eval "last=\${$#}"
    [ "$last" = --confirm ] || fail "posting the record requires --confirm"
    sha=$2 selection=$3 t0=$4 retried=
    [ "$#" = 6 ] && retried=$5
    [ "$(git -C "$root" rev-parse HEAD)" = "$sha" ] || fail "HEAD moved during the run; run test:pr again on the new head"
    id=$(patch_of "$sha")
    find_pr
    body=$(printf '%s\n`npm run test:pr` passed on %s.\n\n- Tested: `%s`\n- Patch: `%s`\n- Selection: `%s`\n- T0: %s' \
      "$marker" "$sha" "$sha" "$id" "$selection" "$t0")
    [ -z "$retried" ] || body=$(printf '%s\n- Passed on retry: %s' "$body" "$retried")
    gh api "repos/$repo/issues/$pr/comments" -f body="$body" --jq .html_url ||
      fail "GitHub refused the record comment on pull request $pr"
    ;;
  -h|--help)
    usage
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac
