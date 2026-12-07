#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Push the current clean branch and open a pull request using a prepared body.

Usage:
  tools/open-pr.sh --confirm --repo OWNER/REPO --issue NUMBER
    [--head-owner OWNER] [--relation closes|related] --title TITLE
    --body-file PATH [--base main]

The selected issue reference is added to the pull request body. Keep the prepared body
file outside the repository so the worktree remains clean. For a fork, --repo is the
upstream repository and --head-owner is the fork owner (defaults to your GitHub login).
EOF
}

fail() {
  printf 'open-pr: %s\n' "$*" >&2
  exit 2
}

confirm=false
title=
body_file=
base=main
repo=
head_owner=
issue=
relation=closes
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm)
      confirm=true
      shift
      ;;
    --title)
      [ "$#" -ge 2 ] || fail "--title requires a value"
      title=$2
      shift 2
      ;;
    --body-file)
      [ "$#" -ge 2 ] || fail "--body-file requires a path"
      body_file=$2
      shift 2
      ;;
    --base)
      [ "$#" -ge 2 ] || fail "--base requires a branch"
      base=$2
      shift 2
      ;;
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --head-owner)
      [ "$#" -ge 2 ] || fail "--head-owner requires an owner"
      head_owner=$2
      shift 2
      ;;
    --issue)
      [ "$#" -ge 2 ] || fail "--issue requires a number"
      issue=$2
      shift 2
      ;;
    --relation)
      [ "$#" -ge 2 ] || fail "--relation requires closes or related"
      relation=$2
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

[ "$confirm" = true ] || fail "pushing and opening a pull request requires --confirm"
[ -n "$title" ] || fail "--title is required"
[ -n "$body_file" ] || fail "--body-file is required"
[ -n "$repo" ] || fail "--repo is required; specify the canonical target repository"
[ -n "$issue" ] || fail "--issue is required; every pull request must reference an issue"
case "$repo" in
  */*) ;;
  *) fail "--repo must be OWNER/REPO" ;;
esac
case "$issue" in
  ''|*[!0-9]*) fail "--issue must be a positive issue number" ;;
esac
[ "$issue" -gt 0 ] || fail "--issue must be a positive issue number"
case "$relation" in
  closes|related) ;;
  *) fail "--relation must be closes or related" ;;
esac
if [ "${body_file#/}" = "$body_file" ]; then
  body_file="$PWD/$body_file"
fi
[ -f "$body_file" ] || fail "body file not found: $body_file"
if grep -Eiq '(closes|fixes|resolves|related to|refs)[[:space:]]+#[0-9]+' "$body_file"; then
  fail "remove the issue reference from the body; use --issue and --relation"
fi

root=$(git rev-parse --show-toplevel)
branch=$(git -C "$root" branch --show-current)
[ -n "$branch" ] || fail "detached HEAD is not supported"
[ "$branch" != "$base" ] || fail "cannot open a pull request from the base branch"
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean"
gh auth status >/dev/null
if [ -z "$head_owner" ]; then
  head_owner=$(gh api user --jq .login)
fi
base_url=$(gh repo view "$repo" --json url --jq .url)
git -C "$root" fetch "$base_url" "$base"
git -C "$root" merge-base --is-ancestor FETCH_HEAD HEAD ||
  fail "rebase onto $repo/$base before opening the pull request"
gh issue view "$issue" --repo "$repo" >/dev/null

body_with_issue=$(mktemp "${TMPDIR:-/tmp}/levi-pr-body.XXXXXX")
trap 'rm -f "$body_with_issue"' EXIT HUP INT TERM
if [ "$relation" = closes ]; then
  printf 'Closes #%s\n\n' "$issue" >"$body_with_issue"
else
  printf 'Related to #%s\n\n' "$issue" >"$body_with_issue"
fi
cat "$body_file" >>"$body_with_issue"

git -C "$root" push --set-upstream origin "$branch"
cd "$root"
gh pr create --repo "$repo" --base "$base" --head "$head_owner:$branch" \
  --title "$title" --body-file "$body_with_issue"
