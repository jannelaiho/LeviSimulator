#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Push the current clean branch and open a pull request using a prepared body.

Usage:
  tools/open-pr.sh --confirm --repo OWNER/REPO --issue NUMBER
    [--head-owner OWNER] [--relation closes|related] --title TITLE
    --body-file PATH [--base main] [--branch NAME] [--draft]

The selected issue reference is added to the pull request body, below any leading attribution lines
(an HTML comment or "_Requested by" line), which must stay first. If the branch is behind the base it is
rebased onto it first (stopping with the conflict if that fails). --branch names the branch when HEAD is
detached (a worktree checked out at a commit). It pushes to the remote holding your fork of --repo, else the one
holding --repo, whatever it is called (origin, github, upstream). Keep the prepared body
file outside the repository so the worktree remains clean. For a fork, --repo is the
upstream repository and --head-owner is the fork owner (defaults to your GitHub login).
--draft opens it as a draft. Only REST calls are used, so it also works where GraphQL is unavailable.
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
draft=false
branch_arg=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm)
      confirm=true
      shift
      ;;
    --draft)
      draft=true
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
    --branch)
      [ "$#" -ge 2 ] || fail "--branch requires a name"
      branch_arg=$2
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
branch=${branch_arg:-$(git -C "$root" branch --show-current)}
[ -n "$branch" ] || fail "detached HEAD: pass --branch NAME to publish HEAD as that branch"
[ "$branch" != "$base" ] || fail "cannot open a pull request from the base branch"
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean"
login=$(gh api user --jq .login)
if [ -z "$head_owner" ]; then
  head_owner=$login
fi
base_url=$(gh api "repos/$repo" --jq .clone_url)
git -C "$root" fetch "$base_url" "$base"
rebased=false
if ! git -C "$root" merge-base --is-ancestor FETCH_HEAD HEAD; then
  printf 'open-pr: rebasing onto %s/%s\n' "$repo" "$base" >&2
  git -C "$root" rebase FETCH_HEAD || {
    git -C "$root" rebase --abort || true
    fail "rebase onto $repo/$base failed; resolve it by hand: git fetch $base_url $base && git rebase FETCH_HEAD"
  }
  rebased=true
fi
# The remote the branch is pushed to: the one that holds head_owner's copy of the repository (a fork's own
# remote when contributing from a fork), else the one that holds the target repository, whatever it is named.
remote=
for want in "$head_owner/${repo#*/}" "$repo"; do
  for r in $(git -C "$root" remote); do
    case $(git -C "$root" remote get-url --push "$r") in
      *"$want"|*"$want".git) remote=$r; break ;;
    esac
  done
  [ -z "$remote" ] || break
done
[ -n "$remote" ] || remote=$(git -C "$root" remote | head -n 1)
[ -n "$remote" ] || fail "no git remote to push to"
gh api "repos/$repo/issues/$issue" --jq .number >/dev/null
# An agent is never a commit's author or committer: a cloud session starts as Claude <noreply@anthropic.com>
# until tools/set-git-identity.sh has run, and a rebase or amend recommits under whatever is configured.
agent_commits=$(git -C "$root" log --format='%h %ae %ce' FETCH_HEAD..HEAD | grep -E ' noreply@anthropic\.com( |$)' || true)
if [ -n "$agent_commits" ]; then
  printf '%s\n' "$agent_commits" >&2
  fail "these commits are authored or committed by an agent; run tools/set-git-identity.sh --force, then rewrite them (git rebase --exec 'git commit --amend --no-edit --reset-author' FETCH_HEAD)"
fi

body_with_issue=$(mktemp "${TMPDIR:-/tmp}/levi-pr-body.XXXXXX")
trap 'rm -f "$body_with_issue"' EXIT HUP INT TERM
if [ "$relation" = closes ]; then
  ref="Closes #$issue"
else
  ref="Related to #$issue"
fi
# Leading attribution lines (and blanks between them) stay first; the issue reference follows them.
awk -v ref="$ref" '
  !done && ($0 ~ /^<!--.*attribution/ || $0 ~ /^_Requested by/ || $0 ~ /^[[:space:]]*$/) { head = head $0 "\n"; next }
  !done { done = 1; printf "%s%s\n\n", head, ref }
  { print }
  END { if (!done) printf "%s%s\n", head, ref }
' "$body_file" >"$body_with_issue"

if [ "$rebased" = true ]; then
  git -C "$root" push --force-with-lease --set-upstream "$remote" "HEAD:refs/heads/$branch"
else
  git -C "$root" push --set-upstream "$remote" "HEAD:refs/heads/$branch"
fi
cd "$root"
gh api "repos/$repo/pulls" -f title="$title" -f head="$head_owner:$branch" -f base="$base" \
  -F body=@"$body_with_issue" -F draft="$draft" --jq .html_url
