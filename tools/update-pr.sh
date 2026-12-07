#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Update the current branch's open pull request.

Usage:
  tools/update-pr.sh PR --confirm --repo OWNER/REPO [--push] [--title TITLE]
    [--body-file PATH --issue NUMBER [--relation closes|related]]

--push sends committed branch changes with a normal fast-forward push.
EOF
}

fail() {
  printf 'update-pr: %s\n' "$*" >&2
  exit 2
}

pr=
repo=
confirm=false
push_branch=false
title=
body_file=
issue=
relation=closes
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm)
      confirm=true
      shift
      ;;
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --push)
      push_branch=true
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
    -*)
      fail "unknown option: $1"
      ;;
    *)
      [ -z "$pr" ] || fail "only one pull request may be updated at a time"
      pr=$1
      shift
      ;;
  esac
done

[ "$confirm" = true ] || fail "updating a pull request requires --confirm"
[ -n "$pr" ] || fail "pull request number is required"
[ -n "$repo" ] || fail "--repo is required; specify the canonical target repository"
case "$repo" in
  */*) ;;
  *) fail "--repo must be OWNER/REPO" ;;
esac
[ "$push_branch" = true ] || [ -n "$title" ] || [ -n "$body_file" ] ||
  fail "request --push, --title or --body-file"
case "$relation" in
  closes|related) ;;
  *) fail "--relation must be closes or related" ;;
esac
if [ -n "$body_file" ]; then
  [ -n "$issue" ] || fail "updating a PR body requires --issue"
  case "$issue" in
    ''|*[!0-9]*) fail "--issue must be a positive issue number" ;;
  esac
  [ "$issue" -gt 0 ] || fail "--issue must be a positive issue number"
  if [ "${body_file#/}" = "$body_file" ]; then
    body_file="$PWD/$body_file"
  fi
  [ -f "$body_file" ] || fail "body file not found: $body_file"
  if grep -Eiq '(closes|fixes|resolves|related to|refs)[[:space:]]+#[0-9]+' "$body_file"; then
    fail "remove the issue reference from the body; use --issue and --relation"
  fi
fi

root=$(git rev-parse --show-toplevel)
branch=$(git -C "$root" branch --show-current)
[ -n "$branch" ] && [ "$branch" != main ] || fail "run from the pull request branch"
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean"
gh auth status >/dev/null
git -C "$root" fetch origin
base_url=$(gh repo view "$repo" --json url --jq .url)
git -C "$root" fetch "$base_url" main

pr_json=$(gh pr view "$pr" --repo "$repo" --json state,baseRefName,headRefName,headRefOid)
state=$(printf '%s\n' "$pr_json" | jq -r .state)
base=$(printf '%s\n' "$pr_json" | jq -r .baseRefName)
head_branch=$(printf '%s\n' "$pr_json" | jq -r .headRefName)
head_sha=$(printf '%s\n' "$pr_json" | jq -r .headRefOid)
pr_body=$(gh pr view "$pr" --repo "$repo" --json body --jq .body)
[ "$state" = OPEN ] || fail "pull request is not open"
[ "$base" = main ] || fail "pull request base must be main"
[ "$branch" = "$head_branch" ] || fail "current branch $branch does not match PR branch $head_branch"

body_with_issue=
if [ -n "$body_file" ]; then
  gh issue view "$issue" --repo "$repo" >/dev/null
  body_with_issue=$(mktemp "${TMPDIR:-/tmp}/levi-pr-body.XXXXXX")
  trap 'rm -f "$body_with_issue"' EXIT HUP INT TERM
  if [ "$relation" = closes ]; then
    printf 'Closes #%s\n\n' "$issue" >"$body_with_issue"
  else
    printf 'Related to #%s\n\n' "$issue" >"$body_with_issue"
  fi
  cat "$body_file" >>"$body_with_issue"
elif ! printf '%s\n' "$pr_body" | grep -Eiq '(closes|fixes|resolves|related to|refs)[[:space:]]+#[0-9]+'; then
  fail "the pull request has no issue reference; use --body-file and --issue to add one"
fi

if [ "$push_branch" = true ]; then
  remote_sha=$(git -C "$root" rev-parse "origin/$branch")
  [ "$remote_sha" = "$head_sha" ] || fail "remote branch does not match the current PR head"
  git -C "$root" merge-base --is-ancestor "origin/$branch" HEAD ||
    fail "local branch is not a fast-forward of the PR head"
  git -C "$root" merge-base --is-ancestor FETCH_HEAD HEAD ||
    fail "rebase onto $repo/main before pushing"
  git -C "$root" push origin "$branch"
fi

if [ -n "$title" ] && [ -n "$body_file" ]; then
  cd "$root"
  gh pr edit "$pr" --repo "$repo" --title "$title" --body-file "$body_with_issue"
elif [ -n "$title" ]; then
  cd "$root"
  gh pr edit "$pr" --repo "$repo" --title "$title"
elif [ -n "$body_file" ]; then
  cd "$root"
  gh pr edit "$pr" --repo "$repo" --body-file "$body_with_issue"
fi
