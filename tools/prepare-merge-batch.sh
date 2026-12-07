#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Restack one to three reviewed pull-request worktrees for one merge-batch test run.

Usage:
  tools/prepare-merge-batch.sh --repo OWNER/REPO --confirm [--same-account-agent-review] PR:WORKTREE [PR:WORKTREE ...]

The pull requests are restacked in argument order. The first branch is rebased
onto origin/main and every later branch is rebased onto the previous branch.
This changes local branches only; it does not push, merge, or review anything.
Each original head must already have an independent no-blocking-findings review.
Use --same-account-agent-review only for the documented, independently verified
agent-review attestation; it is passed through to the merge commands.
EOF
}

fail() {
  printf 'prepare-merge-batch: %s\n' "$*" >&2
  exit 2
}

repo=
confirm=false
same_account_agent_review=false
set -- "$@"
items=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --confirm)
      confirm=true
      shift
      ;;
    --same-account-agent-review)
      same_account_agent_review=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      fail "unknown option: $1"
      ;;
    *)
      items="${items}${items:+
}$1"
      shift
      ;;
  esac
done

[ "$confirm" = true ] || fail "rewriting local PR branches requires --confirm"
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
[ -n "$items" ] || fail "at least one PR:WORKTREE is required"

root=$(cd "$(git rev-parse --show-toplevel)" && pwd -P)
common_dir=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
manifest=$(mktemp "${TMPDIR:-/tmp}/levi-merge-batch.XXXXXX")
tmp=$(mktemp -d "${TMPDIR:-/tmp}/levi-merge-batch-worktree.XXXXXX")
candidate=$tmp/worktree
cleanup() {
  git -C "$root" worktree remove --force "$candidate" >/dev/null 2>&1 || true
  rm -rf "$tmp"
  rm -f "$manifest"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
count=0
records=
while IFS= read -r item; do
  [ -n "$item" ] || continue
  case "$item" in
    *:*) pr=${item%%:*}; worktree=${item#*:} ;;
    *) fail "expected PR:WORKTREE, got: $item" ;;
  esac
  case "$pr" in ''|*[!0-9]*) fail "pull request must be numeric: $pr" ;; esac
  [ -n "$worktree" ] || fail "worktree path is empty for PR #$pr"
  if [ "${worktree#/}" = "$worktree" ]; then
    worktree="$PWD/$worktree"
  fi
  [ -d "$worktree" ] || fail "worktree not found: $worktree"
  worktree=$(cd "$worktree" && pwd -P)
  worktree_root=$(cd "$(git -C "$worktree" rev-parse --show-toplevel)" && pwd -P)
  [ "$worktree" = "$worktree_root" ] || fail "--worktree must be a worktree root: $worktree"
  worktree_common_dir=$(cd "$worktree" && cd "$(git rev-parse --git-common-dir)" && pwd -P)
  [ "$worktree_common_dir" = "$common_dir" ] || fail "worktree does not belong to this repository: $worktree"
  [ "$worktree" != "$root" ] || fail "run outside a PR worktree; PR #$pr points at the current checkout"
  [ -z "$(git -C "$worktree" status --porcelain)" ] || fail "PR #$pr worktree is not clean: $worktree"
  count=$((count + 1))
  [ "$count" -le 3 ] || fail "a merge batch may contain at most three pull requests"
  records="${records}${records:+
}$pr	$worktree"
done <<EOF
$items
EOF

git -C "$root" fetch origin
validated=
top_worktree=
printf '%s\n' "Preparing $count-PR batch against $(git -C "$root" rev-parse origin/main)"
while IFS='	' read -r pr worktree; do
  [ -n "$pr" ] || continue
  pr_json=$(gh pr view "$pr" --repo "$repo" \
    --json number,state,isDraft,baseRefName,headRefName,headRefOid,author)
  [ "$(printf '%s\n' "$pr_json" | jq -r .state)" = OPEN ] || fail "PR #$pr is not open"
  [ "$(printf '%s\n' "$pr_json" | jq -r .isDraft)" = false ] || fail "PR #$pr is a draft"
  [ "$(printf '%s\n' "$pr_json" | jq -r .baseRefName)" = main ] || fail "PR #$pr does not target main"
  branch=$(printf '%s\n' "$pr_json" | jq -r .headRefName)
  old_head=$(printf '%s\n' "$pr_json" | jq -r .headRefOid)
  local_branch=$(git -C "$worktree" symbolic-ref --short -q HEAD || true)
  [ "$local_branch" = "$branch" ] || fail "PR #$pr worktree is on $local_branch, expected $branch"
  [ "$(git -C "$worktree" rev-parse HEAD)" = "$old_head" ] ||
    fail "PR #$pr worktree does not match its current head; fetch the branch before preparing the batch"
  contributors=$(gh api --paginate --slurp "repos/$repo/pulls/$pr/commits" |
    jq --arg author "$(printf '%s\n' "$pr_json" | jq -r '.author.login')" \
      '[ $author, (.[][] | .author.login // "") ] | map(ascii_downcase) | unique')
  reviews=$(gh api --paginate --slurp "repos/$repo/pulls/$pr/reviews")
  review_count=$(printf '%s\n' "$reviews" | jq --arg sha "$old_head" --argjson contributors "$contributors" \
    --argjson same_account "$same_account_agent_review" \
    '[.[][] | select(.commit_id == $sha and .state == "COMMENTED"
      and ((.body // "") | contains("Verdict: no blocking findings"))
      and (((.user.login // "" | ascii_downcase) as $login |
        ($login != "" and ($contributors | index("") == null) and ($contributors | index($login) == null)))
        or ($same_account and ((.body // "") | contains("Independent agent review:")))))] | length')
  [ "$review_count" -gt 0 ] ||
    fail "PR #$pr has no independent no-blocking-findings review for $old_head"
  validated="${validated}${validated:+
}$pr	$worktree	$branch	$old_head"
  top_worktree=$worktree
done <<EOF
$records
EOF

git -C "$root" worktree add -q --detach "$candidate" origin/main
previous_old=
while IFS='	' read -r pr worktree branch old_head; do
  [ -n "$pr" ] || continue
  if [ -n "$previous_old" ] &&
    git -C "$candidate" merge-base --is-ancestor "$previous_old" "$old_head"; then
    upstream=$previous_old
  else
    upstream=$(git -C "$candidate" merge-base origin/main "$old_head")
  fi
  printf '\n#%s  %s: testing %s as the next batch commit\n' "$pr" "$branch" "$old_head"
  if ! git -C "$candidate" rebase --onto HEAD "$upstream" "$old_head"; then
    git -C "$candidate" rebase --abort >/dev/null 2>&1 || true
    fail "PR #$pr conflicts in the batch stack; no PR branch was changed"
  fi
  new_head=$(git -C "$candidate" rev-parse HEAD)
  if [ "$new_head" = "$old_head" ]; then
    printf '#%s  already a patch in this stack\n' "$pr"
  else
    printf '#%s  reviewed head %s -> candidate head %s\n' "$pr" "$old_head" "$new_head"
  fi
  previous_old=$old_head
  printf '%s\t%s\t%s\t%s\t%s\n' "$pr" "$worktree" "$branch" "$old_head" "$new_head" >>"$manifest"
done <<EOF
$validated
EOF

previous=$(git -C "$candidate" rev-parse HEAD)
while IFS='	' read -r pr worktree branch old new; do
  [ -n "$pr" ] || continue
  [ -z "$(git -C "$worktree" status --porcelain)" ] ||
    fail "PR #$pr worktree changed while the batch was prepared"
  [ "$(git -C "$worktree" rev-parse HEAD)" = "$old" ] ||
    fail "PR #$pr worktree head moved while the batch was prepared"
  git -C "$worktree" reset --keep "$new"
done <"$manifest"

printf '\nBatch head: %s\n' "$previous"
printf '\nRun once on the combined head before pushing:\n'
printf '  (cd %s && tools/check.sh)\n' "$top_worktree"
printf '  (cd %s && tools/run-e2e.sh --affected)\n' "$top_worktree"
printf '\nThen push each branch in this order with --force-with-lease. After CI is green,\n'
printf 'merge each with tools/merge-pr.sh, passing its reviewed head and candidate head:\n'
while IFS='	' read -r pr path branch old new; do
  [ -n "$pr" ] || continue
  if [ "$old" = "$new" ]; then
    rebase_flag=
  else
    rebase_flag=' --rebased-after-review'
  fi
  if [ "$same_account_agent_review" = true ]; then
    rebase_flag="$rebase_flag --same-account-agent-review"
  fi
  printf '  git -C %s push --force-with-lease origin %s\n' "$path" "$branch"
  printf '  tools/merge-pr.sh %s --worktree %s --reviewed-sha %s%s --batch-e2e-passed --confirm\n' \
    "$pr" "$path" "$old" "$rebase_flag"
done <"$manifest"
