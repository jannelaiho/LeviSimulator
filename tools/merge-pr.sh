#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Fast-forward merge a reviewed pull request and remove its branch and worktree.

Usage:
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --checks-passed --confirm
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --rebased-after-review --checks-passed --confirm
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --docs-only --confirm

--repo OWNER/REPO names the target repository; it defaults to the checkout's GitHub repository.

Use only after the pull request's local checks and an independent no-blocking-findings review.
--rebased-after-review permits a rebase after review when the old reviewed patch and the
current PR patch have the same stable patch id, or when the reviewed patch applies to the
new base without a conflict and gives exactly the head's files (main changed lines next to
the branch's own). A conflict resolved by hand, or any other change, still requires a
review of the current head.
If an independent agent posted under a contributor's account, pass --same-account-agent-review
only after verifying its independence and the review's "Independent agent review:" attestation.
--docs-only is limited to Markdown, .claude/skills/ and docs/ changes; it skips code review and local checks.
A branch that is only behind main is rebased onto it here, as its own committer, and pushed back
before the fast-forward, provided the rebase applies cleanly and leaves the patch unchanged; a base-only
rebase keeps the review and the recorded checks. A conflict or a changed patch is refused.
Run from the target repository checkout. Fork PRs are fetched through GitHub's pull ref;
their branches are left for the fork owner to clean up, and one that is behind main is refused.
EOF
}

fail() {
  printf 'merge-pr: %s\n' "$*" >&2
  exit 2
}

pr=
worktree=
reviewed_sha=
confirm=false
checks_passed=false
docs_only=false
rebased_after_review=false
same_account_agent_review=false
repo=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --worktree)
      [ "$#" -ge 2 ] || fail "--worktree requires a path"
      worktree=$2
      shift 2
      ;;
    --reviewed-sha)
      [ "$#" -ge 2 ] || fail "--reviewed-sha requires a commit hash"
      reviewed_sha=$2
      shift 2
      ;;
    --checks-passed)
      checks_passed=true
      shift
      ;;
    --docs-only)
      docs_only=true
      shift
      ;;
    --rebased-after-review)
      rebased_after_review=true
      shift
      ;;
    --same-account-agent-review)
      same_account_agent_review=true
      shift
      ;;
    --confirm)
      confirm=true
      shift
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
    -*)
      fail "unknown option: $1"
      ;;
    *)
      [ -z "$pr" ] || fail "only one pull request may be merged at a time"
      pr=$1
      shift
      ;;
  esac
done

[ "$confirm" = true ] || fail "merging and deleting branches requires --confirm"
[ -n "$pr" ] || fail "pull request number is required"
[ -n "$worktree" ] || fail "--worktree is required"
[ -n "$reviewed_sha" ] || fail "--reviewed-sha is required"
if [ "${worktree#/}" = "$worktree" ]; then
  worktree="$PWD/$worktree"
fi
[ -d "$worktree" ] || fail "worktree not found: $worktree"
worktree=$(cd "$worktree" && pwd -P)

root=$(cd "$(git rev-parse --show-toplevel)" && pwd -P)
[ "$root" != "$worktree" ] || fail "run this command outside the PR worktree"
worktree_root=$(cd "$(git -C "$worktree" rev-parse --show-toplevel)" && pwd -P)
[ "$worktree" = "$worktree_root" ] || fail "--worktree must be a worktree root"
common_dir=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
worktree_common_dir=$(cd "$worktree" && cd "$(git rev-parse --git-common-dir)" && pwd -P)
[ "$worktree_common_dir" = "$common_dir" ] || fail "worktree must belong to this repository"
[ -z "$(git -C "$worktree" status --porcelain)" ] || fail "PR worktree must be clean"

[ -n "$repo" ] || repo=$(gh api 'repos/{owner}/{repo}' --jq .full_name)
pr_json=$(gh api "repos/$repo/pulls/$pr")
state=$(printf '%s\n' "$pr_json" | jq -r .state)
base=$(printf '%s\n' "$pr_json" | jq -r .base.ref)
branch=$(printf '%s\n' "$pr_json" | jq -r .head.ref)
head_sha=$(printf '%s\n' "$pr_json" | jq -r .head.sha)
head_repo=$(printf '%s\n' "$pr_json" | jq -r '.head.repo.full_name // ""')
[ "$state" = open ] || fail "pull request is not open"
[ "$base" = main ] || fail "pull request base must be main"

pr_files=$(gh api --paginate --slurp "repos/$repo/pulls/$pr/files?per_page=100" | jq -r '.[][].filename')
if [ "$docs_only" = true ]; then
  printf '%s\n' "$pr_files" | while IFS= read -r file; do
    case "$file" in
      *.md|.claude/skills/*|docs/*) ;;
      *)
        printf 'merge-pr: --docs-only does not match changed file: %s\n' "$file" >&2
        exit 2
        ;;
    esac
  done
else
  [ "$checks_passed" = true ] || fail "run the pull request local checks first and pass --checks-passed"
fi

local_sha=$(git -C "$worktree" rev-parse HEAD)
[ "$local_sha" = "$head_sha" ] || fail "worktree HEAD does not match the PR head"
git -C "$worktree" fetch origin
main_sha=$(git -C "$worktree" rev-parse origin/main)
behind=false
git -C "$worktree" merge-base --is-ancestor "$main_sha" "$head_sha" || behind=true
[ "$behind" = false ] || [ "$head_repo" = "$repo" ] ||
  fail "PR branch is behind origin/main and is on a fork; its owner must rebase it"
if [ "$head_sha" != "$reviewed_sha" ]; then
  [ "$rebased_after_review" = true ] ||
    fail "reviewed SHA does not match the current PR head; review the new head"
  git -C "$worktree" cat-file -e "$reviewed_sha^{commit}" 2>/dev/null ||
    fail "reviewed commit is unavailable locally; fetch it before verifying the rebase"
  reviewed_base=$(git -C "$worktree" merge-base "$main_sha" "$reviewed_sha")
  NL='
'
  head_base=$(git -C "$worktree" merge-base "$main_sha" "$head_sha")
  reviewed_patch=$(git -C "$worktree" diff --binary "$reviewed_base" "$reviewed_sha" |
    git -C "$worktree" patch-id --stable | cut -d' ' -f1)
  current_patch=$(git -C "$worktree" diff --binary "$head_base" "$head_sha" |
    git -C "$worktree" patch-id --stable | cut -d' ' -f1)
  if [ -z "$reviewed_patch" ] || [ "$reviewed_patch" != "$current_patch" ]; then
    # Main changed lines near the branch's own: the review still holds if git, applying the reviewed patch to
    # the new base with no conflict, builds exactly the head's tree. A conflict resolved by hand can place or
    # change lines in ways a patch comparison does not see, so it needs a review of the resolution.
    replayed=$(git -C "$worktree" merge-tree --write-tree --merge-base="$reviewed_base" \
      "$head_base" "$reviewed_sha" 2>/dev/null) ||
      fail "the reviewed patch conflicts with the new base; review the conflict resolution in the rebased head"
    [ "${replayed%%"$NL"*}" = "$(git -C "$worktree" rev-parse "$head_sha^{tree}")" ] ||
      fail "current PR patch differs from the reviewed patch; review the rebased head"
  fi
fi
[ "$head_repo" = "$repo" ] && remote_ref="refs/heads/$branch" || remote_ref="refs/pull/$pr/head"
remote_sha=$(git -C "$worktree" ls-remote origin "$remote_ref" | cut -f1)
[ "$remote_sha" = "$head_sha" ] || fail "remote PR branch does not match the reviewed head"

if [ "$docs_only" != true ]; then
  contributors=$(gh api --paginate --slurp "repos/$repo/pulls/$pr/commits" |
    jq --arg author "$(printf '%s\n' "$pr_json" | jq -r '.user.login')" \
      '[ $author, (.[][] | .author.login // "") ] | map(ascii_downcase) | unique')
  reviews=$(gh api --paginate --slurp "repos/$repo/pulls/$pr/reviews")
  review_count=$(printf '%s\n' "$reviews" | jq --arg sha "$reviewed_sha" --argjson contributors "$contributors" \
    --argjson same_account "$same_account_agent_review" \
    '[.[][] | select(.commit_id == $sha and .state == "COMMENTED"
      and ((.body // "") | contains("Verdict: no blocking findings"))
      and (((.user.login // "" | ascii_downcase) as $login |
        ($login != "" and ($contributors | index("") == null) and ($contributors | index($login) == null)))
        or ($same_account and ((.body // "") | contains("Independent agent review:"))))
      and (.author_association == "OWNER" or .author_association == "MEMBER"
        or .author_association == "COLLABORATOR"))] | length')
  [ "$review_count" -gt 0 ] || fail "no independent no-blocking-findings review exists for $reviewed_sha"
fi

current_main=$(git -C "$worktree" ls-remote origin refs/heads/main | cut -f1)
[ "$current_main" = "$main_sha" ] || fail "origin/main moved during verification; fetch and rebase"
current_head=$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)
remote_sha=$(git -C "$worktree" ls-remote origin "$remote_ref" | cut -f1)
[ "$current_head" = "$head_sha" ] && [ "$remote_sha" = "$head_sha" ] ||
  fail "PR head moved during verification; review and rerun checks"

if [ "$behind" = true ]; then
  # Without context lines, a change main made next to the branch's lines does not count as a different patch;
  # the 3-way rebase already placed the lines, and the check is that they are the same lines.
  head_patch=$(git -C "$worktree" diff --binary -U0 "$(git -C "$worktree" merge-base "$main_sha" "$head_sha")" "$head_sha" |
    git -C "$worktree" patch-id --stable | cut -d' ' -f1)
  # The rebased commits keep their authors; the PR head's committer, already checked not to be an agent,
  # commits them, so the merge runner's own identity never appears in main's history.
  committer_name=$(git -C "$worktree" log -1 --format=%cn "$head_sha")
  committer_email=$(git -C "$worktree" log -1 --format=%ce "$head_sha")
  if ! GIT_COMMITTER_NAME=$committer_name GIT_COMMITTER_EMAIL=$committer_email \
    git -C "$worktree" rebase -q "$main_sha" >/dev/null 2>&1; then
    git -C "$worktree" rebase --abort >/dev/null 2>&1 || true
    fail "PR branch is behind origin/main and does not rebase onto it cleanly; rebase it by hand and push"
  fi
  rebased_sha=$(git -C "$worktree" rev-parse HEAD)
  rebased_patch=$(git -C "$worktree" diff --binary -U0 "$main_sha" "$rebased_sha" |
    git -C "$worktree" patch-id --stable | cut -d' ' -f1)
  [ -n "$head_patch" ] && [ "$head_patch" = "$rebased_patch" ] ||
    fail "rebasing onto origin/main changes the patch; rebase it by hand, and get the changed lines reviewed"
  # The lease refuses the push if anyone pushed to the branch since it was verified.
  git -C "$worktree" push --force-with-lease="refs/heads/$branch:$head_sha" origin "$rebased_sha:refs/heads/$branch" ||
    fail "could not push the rebased branch; the branch may have moved, so check it and add the label again"
  attempt=0
  until [ "$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)" = "$rebased_sha" ]; do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 30 ] ||
      fail "pushed the rebased branch, but GitHub did not show it as the PR head within 30 checks; add the label again"
    sleep 1
  done
  printf 'merge-pr: rebased %s onto origin/main with an unchanged patch\n' "$branch"
fi

git -C "$worktree" push origin "$branch:main"
attempt=0
while :; do
  merged_state=$(gh api "repos/$repo/pulls/$pr" --jq 'if .merged then "merged" else .state end')
  [ "$merged_state" = merged ] && break
  [ "$merged_state" = open ] || fail "the fast-forward push completed but the PR is $merged_state, not merged"
  attempt=$((attempt + 1))
  [ "$attempt" -lt 30 ] || fail "the fast-forward push completed but GitHub did not mark the PR merged within 30 checks; verify the merge before cleaning up"
  sleep 1
done

# GitHub closes the issues a pull request names only when a person's push merges it, not the Actions token's.
for issue in $(printf '%s\n' "$pr_json" | jq -r '.body // ""' |
  grep -Eio '(^|[^[:alnum:]_])(close[sd]?|fix(e[sd])?|resolve[sd]?):?[[:space:]]+#[0-9]+' | grep -Eo '[0-9]+$' | sort -u); do
  issue_state=$(gh api "repos/$repo/issues/$issue" --jq 'if .pull_request then "pr" else .state end') || issue_state=
  [ "$issue_state" = open ] || continue
  if gh api -X PATCH "repos/$repo/issues/$issue" -f state=closed -f state_reason=completed >/dev/null; then
    printf 'merge-pr: closed issue #%s\n' "$issue"
  else
    printf 'merge-pr: could not close issue #%s; close it by hand\n' "$issue" >&2
  fi
done

if [ "$head_repo" = "$repo" ]; then
  remote_branch=$(git -C "$worktree" ls-remote origin "refs/heads/$branch" | cut -f1)
  # The "Delete merged branch" workflow may remove the branch between the check and the delete.
  if [ -n "$remote_branch" ] && ! git -C "$worktree" push origin --delete "$branch"; then
    # --exit-code answers 2 only when the ref is really gone, not when the check itself fails.
    gone=0
    git -C "$worktree" ls-remote --exit-code origin "refs/heads/$branch" >/dev/null || gone=$?
    [ "$gone" = 2 ] || fail "merged, but could not delete the remote branch $branch"
    printf 'merge-pr: remote branch %s was already removed\n' "$branch"
  elif [ -z "$remote_branch" ]; then
    printf 'merge-pr: remote branch %s was already removed\n' "$branch"
  fi
else
  printf 'merge-pr: left fork branch %s/%s for its owner to clean up\n' "$head_repo" "$branch"
fi
git -C "$root" worktree remove "$worktree"
git -C "$root" branch -D "$branch"
printf 'Merged PR #%s by fast-forward and cleaned up %s\n' "$pr" "$branch"
