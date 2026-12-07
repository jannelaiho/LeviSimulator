#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Prepare an independent-review handoff or post a review written by the reviewer.

Usage:
  tools/review-pr.sh handoff PR --repo OWNER/REPO
  tools/review-pr.sh post PR --repo OWNER/REPO --review-file PATH --confirm

Reviews are always posted as COMMENT events. This tool does not make review judgments.
EOF
}

fail() {
  printf 'review-pr: %s\n' "$*" >&2
  exit 2
}

mode=${1-}
[ -n "$mode" ] || {
  usage
  exit 2
}
shift

case "$mode" in
  handoff)
    [ "$#" -eq 3 ] && [ "$2" = "--repo" ] || fail "handoff requires PR --repo OWNER/REPO"
    pr=$1
    repo=$3
    case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
    gh pr view "$pr" --repo "$repo" --json title,url,state,baseRefName,headRefName,headRefOid,files
    printf '\nReview that exact head commit independently; do not modify it.\n'
    ;;
  post)
    [ "$#" -ge 1 ] || fail "post requires a pull request number"
    pr=$1
    shift
    confirm=false
    review_file=
    repo=
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --confirm)
          confirm=true
          shift
          ;;
        --review-file)
          [ "$#" -ge 2 ] || fail "--review-file requires a path"
          review_file=$2
          shift 2
          ;;
        --repo)
          [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
          repo=$2
          shift 2
          ;;
        -h|--help)
          usage
          exit 0
          ;;
        *)
          fail "unknown option: $1"
          ;;
      esac
    done
    [ "$confirm" = true ] || fail "posting a review requires --confirm"
    [ -n "$review_file" ] || fail "--review-file is required"
    case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
    if [ "${review_file#/}" = "$review_file" ]; then
      review_file="$PWD/$review_file"
    fi
    [ -f "$review_file" ] || fail "review file not found: $review_file"
    head_sha=$(gh pr view "$pr" --repo "$repo" --json headRefOid --jq .headRefOid)
    jq -e --arg sha "$head_sha" '.event == "COMMENT" and .commit_id == $sha' "$review_file" >/dev/null ||
      fail "review must be a COMMENT for the current PR head $head_sha"
    gh api "repos/$repo/pulls/$pr/reviews" --input "$review_file"
    ;;
  -h|--help)
    usage
    ;;
  *)
    fail "expected handoff or post"
    ;;
esac
