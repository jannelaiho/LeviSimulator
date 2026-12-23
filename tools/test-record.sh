#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Read or post the record that `npm run test:pr` passed, on the branch's open pull request. tools/pr.sh calls it.

Usage:
  tools/test-record.sh patch
  tools/test-record.sh linked
  tools/test-record.sh find SELECTION
  tools/test-record.sh selection-of SHA
  tools/test-record.sh post SHA SELECTION T0 [RETRIED [UNTESTED]] --confirm

patch prints the verbatim patch id (whitespace counts) of HEAD against its merge base with origin/main, and fails when the work tree
has uncommitted or untracked files, since a run there tests something no commit holds.
linked exits 3 when the description of the pull request links no issue, which the merge refuses.
find prints the link to a record on the pull request for HEAD's patch and the same E2E selection; it exits 1 when
there is none.
selection-of prints the selection of the newest record when that record is for SHA's patch, and exits 1 otherwise:
a test:fix run on top of it may then post its own record.
Both print on a second line what that record says was not tested, if anything.
post comments the record for SHA, which must still be HEAD with a clean work tree. The merge gate
(tools/merge-ready-pr.sh) reads the newest record and merges only when its commit or its patch is the head's.
RETRIED names the tests that passed on their second run and UNTESTED what the browser tests skipped; the record says both.
A short GitHub outage is retried for about 2.5 minutes; after that the command exits 75, and post prints the command that posts the record later.
EOF
}

fail() {
  printf 'test-record: %s\n' "$*" >&2
  [ -z "$later" ] || printf 'test-record: the run still counts; do not repeat it, post its record later with: %s\n' "$later" >&2
  exit "$code"
}
# gh_failed STATUS TEXT: like fail, but exits 75 when GitHub was down.
gh_failed() {
  [ "$1" != 75 ] || code=75
  shift
  fail "$@"
}

quote() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"
}
code=2
later=
GH_LIST_WHO=test-record
. "$(dirname "$0")/gh-list.sh"

marker='<!-- test:pr record -->'
UNTESTED_JQ='split("\n")[] | select(startswith("- Not tested: ")) | ltrimstr("- Not tested: ")'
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
  repo_json=$(export GH_REPO=; github_retry 'read the repository' gh api 'repos/{owner}/{repo}') || gh_failed $? "cannot reach GitHub with gh"
  repo=$(printf '%s\n' "$repo_json" | jq -r '.parent.full_name // .full_name')
  head_owner=$(printf '%s\n' "$repo_json" | jq -r .owner.login)
  pr=$(github_retry 'look up the pull request' gh api "repos/$repo/pulls?head=$head_owner:$branch&state=open" --jq '.[0].number // empty') ||
    gh_failed $? "cannot list the pull requests of $repo"
  [ -n "$pr" ] || fail "branch $branch has no open pull request; open it with tools/open-pr.sh first"
}

# Prints the newest record of the comment list on standard input, as {body, html_url}, or {}.
newest_record() {
  jq -c --arg m "$marker" \
    '[.[][] | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR")
      | select((.body // "") | startswith($m))][-1] // {} | {html_url, body: ((.body // "") | gsub("\r"; ""))}'
}

# One attempt, for github_retry. An attempt whose answer was lost, in this run or an earlier one, may have posted the record already.
post_record() {
  [ "$(git -C "$root" rev-parse HEAD)" = "$sha" ] || { echo 'HEAD moved' >&2; return 1; }
  posted=$(gh_list_once "repos/$repo/issues/$pr/comments?per_page=100") || return 1
  posted=$(printf '%s\n' "$posted" | newest_record |
    jq -r --arg b "$body" 'def notes: split("\n") | map(select(startswith("- Passed on retry: ") or startswith("- Not tested: ")));
      select((.body + "\n" | startswith($b + "\n")) and (.body | notes) == ($b | notes)) | .html_url') || return 1
  [ -z "$posted" ] || { printf '%s\n' "$posted"; return 0; }
  gh api "repos/$repo/issues/$pr/comments" -f body="$body" --jq .html_url
}

case "${1:-}" in
  patch)
    [ "$#" = 1 ] || { usage >&2; exit 2; }
    patch_of HEAD
    ;;
  linked)
    [ "$#" = 1 ] || { usage >&2; exit 2; }
    find_pr
    pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed $? "cannot read pull request $pr"
    links_issue "$pr_json" || {
      printf 'test-record: the description of pull request %s links no issue, so it could not be merged; add a `Closes #N` (or `Related to #N`) line for its issue (tools/open-pr.sh --confirm --body-file PATH)\n' "$pr" >&2
      exit 3
    }
    ;;
  find)
    [ "$#" = 2 ] || { usage >&2; exit 2; }
    id=$(patch_of HEAD)
    find_pr
    # Only the newest record counts, as at the merge gate: an older one for this patch is stale once another followed.
    comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || gh_failed $? "cannot read the records on pull request $pr"
    found=$(printf '%s\n' "$comments" | newest_record |
      jq -r --arg p "- Patch: \`$id\`" --arg s "- Selection: \`$2\`" \
        'select(.body | split("\n") | index($p) != null and index($s) != null) | .html_url, (.body | '"$UNTESTED_JQ"')')
    [ -n "$found" ] || exit 1
    printf '%s\n' "$found"
    ;;
  selection-of)
    [ "$#" = 2 ] || { usage >&2; exit 2; }
    git -C "$root" cat-file -e "$2^{commit}" 2>/dev/null || fail "unknown commit $2"
    id=$(patch_of "$2")
    find_pr
    comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || gh_failed $? "cannot read the records on pull request $pr"
    selection=$(printf '%s\n' "$comments" | newest_record |
      jq -r --arg p "- Patch: \`$id\`" \
        '.body | split("\n")
          | select(index($p) != null) | (.[] | select(startswith("- Selection: `")) | ltrimstr("- Selection: `") | rtrimstr("`")), (join("\n") | '"$UNTESTED_JQ"')')
    [ -n "$selection" ] || exit 1
    printf '%s\n' "$selection"
    ;;
  post)
    [ "$#" -ge 5 ] && [ "$#" -le 7 ] || { usage >&2; exit 2; }
    eval "last=\${$#}"
    [ "$last" = --confirm ] || fail "posting the record requires --confirm"
    sha=$2 selection=$3 t0=$4 retried= untested=
    [ "$#" -lt 6 ] || retried=$5
    [ "$#" -lt 7 ] || untested=$6
    [ "$(git -C "$root" rev-parse HEAD)" = "$sha" ] || fail "HEAD moved during the run; run test:pr again on the new head"
    id=$(patch_of "$sha")
    later="sh $(quote "$root/tools/test-record.sh") post $sha $(quote "$selection") $(quote "$t0") $(quote "$retried") $(quote "$untested") --confirm"
    find_pr
    body=$(printf '%s\n`npm run test:pr` passed on %s.\n\n- Tested: `%s`\n- Patch: `%s`\n- Selection: `%s`\n- T0: %s' \
      "$marker" "$sha" "$sha" "$id" "$selection" "$t0")
    [ -z "$retried" ] || body=$(printf '%s\n- Passed on retry: %s' "$body" "$retried")
    [ -z "$untested" ] || body=$(printf '%s\n- Not tested: %s' "$body" "$untested")
    github_retry "post the record on pull request $pr" post_record || {
      status=$?
      [ "$(git -C "$root" rev-parse HEAD)" = "$sha" ] || { later=; fail "HEAD moved during the run; run test:pr again on the new head"; }
      gh_failed "$status" "the record may not be on pull request $pr"
    }
    ;;
  -h|--help)
    usage
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac
