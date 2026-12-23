#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Squash-merge a reviewed pull request and remove its branch and worktree.

Usage:
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --checks-passed --confirm
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --rebased-after-review --checks-passed --confirm
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --tested-sha SHA [--tested-patch ID] --confirm
  tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --docs-only --confirm

--repo OWNER/REPO names the target repository; it defaults to the checkout's GitHub repository.

Use only after the pull request's local checks and an independent no-blocking-findings review.
--rebased-after-review permits a rebase after review when the reviewed patch applies to the
new base without a conflict and gives exactly the head's files (equal patch ids are not enough: they ignore where in a file a
line sits). A list that .gitattributes on main marks merge=union may hold the lines of both sides in either order. A conflict resolved by hand in Markdown (not CLAUDE.md, AGENTS.md or .claude/) or in a shared e2e test list
(covers.json, known-failures.txt) that is exactly git's union of both sides, or a Markdown-only difference, keeps the review
too. So does a conflict in the import lines at the top of a script when the head holds exactly what tools/merge-imports.mjs makes of it
(tools/open-pr.sh --merge-main does that by itself) and the T0 check passed on the head; any other hand-resolved conflict or change still requires a review of the current head.
A review posted while the pull request was based on another branch records the commit it was compared with. After the
parent is squash-merged and the pull request's own commits are moved to main, the reviewed patch is taken from there, so
the same rule compares exactly the change the reviewer saw. That does not hold when main was merged into it after that commit;
then, and when only the base moved to main, the merge must land nothing but the reviewed change, or it is refused.
--tested-sha (with the stable patch id from the same record as --tested-patch) stands in for --checks-passed:
the commit on which `npm run test:pr` passed must be the head, or carry the same patch by the rule above (by its patch id when
that commit was never pushed)
(a Markdown-only difference or conflict resolution and joined import lines also count; test list changes do not).
If an independent agent posted under a contributor's account, pass --same-account-agent-review
only after verifying its independence and the review's "Independent agent review:" attestation.
A head that adds only the switch-on commit (one flag, which the reviewed change mentions) after the reviewed commit (game/src/flags.ts, flags turned from false to
true, nothing else) keeps the review without --rebased-after-review, unless a rebase came after the review; test:pr must still pass on that head.
Open pull requests based on the merged branch are moved to main before it is deleted, or deleting it would close them.
--comment-only skips review and local checks for a change of comments and blank lines in .ts, .mjs, .js and .py files
only, proved by tools/comment-only-check.mjs (code tokens identical to the merge base); the T0 check still runs.
--docs-only is limited to Markdown, .claude/skills/ and docs/ changes; it skips code review and local checks.
Every merge waits for the T0 check on GitHub (tools/t0-gate.sh): one that did not pass refuses the merge, whatever ran locally. When
GitHub starts none within 3 minutes, or leaves it unfinished for 30, the merge goes on without it.
main gets one commit per pull request: the pull request title plus " (#N)", with no body and no trailers.
GitHub makes it, so a branch that is only behind main needs no rebase; one that conflicts with main is refused.
--labelled-at SECONDS (Unix time at which the "ready to merge" label was added) refuses the merge when main has since changed one of
the same files, documents aside: the branch was checked with an older main then.
When GitHub refuses because main moved at that moment, the merge is asked for again, up to 3 times, unless what main gained changed
one of the same files.
Run from the target repository checkout. Fork PRs are fetched through GitHub's pull ref;
their branches are left for the fork owner to clean up.
Exit codes: 0 merged, 3 refused (a requirement is unmet or the pull request moved), 2 any other error.
EOF
}

fail() {
  printf 'merge-pr: %s\n' "$*" >&2
  exit 2
}

refuse() {
  printf 'merge-pr: %s\n' "$*" >&2
  exit 3
}

GH_LIST_WHO=merge-pr
. "$(dirname "$0")/gh-list.sh"
. "$(dirname "$0")/t0-gate.sh"

pr=
worktree=
reviewed_sha=
confirm=false
checks_passed=false
tested_sha=
tested_patch=
docs_only=false
comment_only=false
rebased_after_review=false
same_account_agent_review=false
labelled_at=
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
    --tested-sha)
      [ "$#" -ge 2 ] || fail "--tested-sha requires a commit hash"
      tested_sha=$2
      shift 2
      ;;
    --tested-patch)
      [ "$#" -ge 2 ] || fail "--tested-patch requires a patch id"
      tested_patch=$2
      shift 2
      ;;
    --comment-only)
      docs_only=true
      comment_only=true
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
    --labelled-at)
      [ "$#" -ge 2 ] || fail "--labelled-at requires a Unix time in seconds"
      labelled_at=$2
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
case "$labelled_at" in *[!0-9]*) fail "--labelled-at must be a Unix time in seconds" ;; esac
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

[ -n "$repo" ] || repo=$(github_retry 'read the repository' gh api 'repos/{owner}/{repo}' --jq .full_name) || exit 2
pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || exit 2
state=$(printf '%s\n' "$pr_json" | jq -r .state)
base=$(printf '%s\n' "$pr_json" | jq -r .base.ref)
branch=$(printf '%s\n' "$pr_json" | jq -r .head.ref)
head_sha=$(printf '%s\n' "$pr_json" | jq -r .head.sha)
head_repo=$(printf '%s\n' "$pr_json" | jq -r '.head.repo.full_name // ""')
keep_branch=false
[ "$state" = open ] || refuse "pull request is not open"
[ "$base" = main ] || refuse "pull request base must be main"

pr_files=$(gh_list "repos/$repo/pulls/$pr/files?per_page=100") || exit 2
pr_files=$(printf '%s\n' "$pr_files" | jq -r '.[][].filename')
if [ "$comment_only" = true ]; then
  :
elif [ "$docs_only" = true ]; then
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
  [ "$checks_passed" = true ] || [ -n "$tested_sha" ] ||
    refuse "run the pull request local checks first and pass --checks-passed"
fi

local_sha=$(git -C "$worktree" rev-parse HEAD)
[ "$local_sha" = "$head_sha" ] || refuse "worktree HEAD does not match the PR head"
# Before main is fetched, so that the checks below still compare with the newest main after a wait.
t0_status=0
t0_gate "$repo" "$pr" "$head_sha" || t0_status=$?
[ "$t0_status" != 3 ] || exit 3
[ "$t0_status" = 0 ] || exit 2
github_retry 'fetch main' git -C "$worktree" fetch origin || exit 2
main_sha=$(git -C "$worktree" rev-parse origin/main)
NL='
'
head_base=$(git -C "$worktree" merge-base "$main_sha" "$head_sha")
if [ "$comment_only" = true ]; then
  checks=$(github_retry 'read the T0 check' gh api "repos/$repo/commits/$head_sha/check-runs?per_page=100") || exit 2
  printf '%s\n' "$checks" |
    jq -e '[.check_runs[] | select(.name == "T0")] | length > 0 and all(.conclusion == "success")' >/dev/null ||
    refuse "the T0 check has not passed on $head_sha; --comment-only needs it"
  node "$(dirname "$0")/comment-only-check.mjs" "$worktree" "$head_base" "$head_sha" ||
    refuse "the pull request changes more than comments; it needs a review and a test:pr record"
fi
current_patch=$(git -C "$worktree" diff --binary "$head_base" "$head_sha" |
  git -C "$worktree" patch-id --verbatim | cut -d' ' -f1)
# same_patch OLD [OLD_BASE]: whether the change OLD made to its base (its merge base with main by default) is the head's change. Answers 0 when git, applying OLD's patch to the head's base with no conflict, builds exactly the head's tree
# (patch ids would not do: they ignore where in a file a line sits); 1 when that replay conflicts; 2 when the head differs. A conflict
# resolved by hand can place or change lines in ways a patch comparison does not see, so it does not count, except in
# Markdown, or a shared e2e test list whose lines all come from the two sides (delta_in_conflicts).
comment_fix_ok=false
delta_kind=lists
# Hand edits that keep a review: documents (doc_path), and, in a conflict resolution only, the shared e2e test
# lists when each resolved line comes from one side of the conflict, and import lines that tools/merge-imports.mjs joined.
imports_joined=false
list_path() {
  case "$1" in
    game/tests/e2e/covers.json|game/tests/e2e/known-failures.txt) return 0 ;;
  esac
  return 1
}
# docs_delta TREE_A TREE_B: the trees differ only in plain, modified Markdown documents.
docs_delta() {
  raw=$(git -C "$worktree" diff-tree -r --raw --no-renames "$1" "$2") || return 1
  [ -n "$raw" ] || return 1
  printf '%s\n' "$raw" | while IFS="$(printf '\t')" read -r meta path; do
    case "$meta" in
      ':100644 100644 '*' M') ;;
      *) exit 1 ;;
    esac
    doc_path "$path" || exit 1
  done
}
# list_resolution_ok PATH REVIEWED OLD_BASE: the resolved list is exactly git's union of the two sides, in either order.
list_resolution_ok() {
  sides_tmp=$(mktemp "${TMPDIR:-/tmp}/sides.XXXXXX") || return 1
  resolved_tmp=$sides_tmp.resolved
  resolution=0
  is_union "$@" || resolution=1
  rm -f "$sides_tmp" "$resolved_tmp" "$sides_tmp".theirs "$sides_tmp".base "$sides_tmp".ours
  return "$resolution"
}
is_union() {
  mode=$(git -C "$worktree" ls-tree "$head_tree" -- "$1" | cut -d' ' -f1)
  [ "$mode" = 100644 ] || return 1
  git -C "$worktree" show "$head_tree:$1" >"$resolved_tmp" || return 1
  git -C "$worktree" show "$2:$1" >"$sides_tmp.theirs" || return 1
  git -C "$worktree" show "$3:$1" >"$sides_tmp.base" || return 1
  git -C "$worktree" show "$head_base:$1" >"$sides_tmp.ours" || return 1
  git merge-file --union -p "$sides_tmp.ours" "$sides_tmp.base" "$sides_tmp.theirs" >"$sides_tmp" || return 1
  cmp -s "$sides_tmp" "$resolved_tmp" && return 0
  git merge-file --union -p "$sides_tmp.theirs" "$sides_tmp.base" "$sides_tmp.ours" >"$sides_tmp" || return 1
  cmp -s "$sides_tmp" "$resolved_tmp"
}
# union_order_delta REPLAYED_TREE HEAD_TREE REVIEWED OLD_BASE: git joined both sides of merge=union lists by itself, and the head holds
# the same lines in the other order, as after a conflict GitHub reported there was resolved by hand.
union_order_delta() {
  changed=$(git -C "$worktree" diff-tree -r --name-only "$1" "$2") || return 1
  [ -n "$changed" ] || return 1
  printf '%s\n' "$changed" | while IFS= read -r path; do
    union=$(git --attr-source="$main_sha" -C "$worktree" check-attr merge -- "$path") || exit 1
    case "$union" in *': merge: union') ;; *) exit 1 ;; esac
    list_resolution_ok "$path" "$3" "$4" || exit 1
  done
}
# delta_in_conflicts REPLAYED_TREE HEAD_TREE CONFLICTS REVIEWED OLD_BASE: the replay conflicted only in paths a hand resolution may
# touch, and the head differs from the conflicted replay only there.
delta_in_conflicts() {
  printf '%s\n' "$3" | while IFS= read -r path; do
    if doc_path "$path"; then
      mode=$(git -C "$worktree" ls-tree "$2" -- "$path" | cut -d' ' -f1)
      [ "$mode" = 100644 ] || exit 1
    elif [ "$delta_kind" = lists ] && list_path "$path"; then
      list_resolution_ok "$path" "$4" "$5" || exit 1
    else
      node "$(dirname "$0")/merge-imports.mjs" "$worktree" "$5" "$head_base" "$4" --same-as "$2" "$path" </dev/null || exit 1
    fi
  done || return 1
  changed=$(git -C "$worktree" diff-tree -r --name-only "$1" "$2") || return 1
  [ -n "$changed" ] || return 1
  printf '%s\n' "$changed" | while IFS= read -r path; do
    printf '%s\n' "$3" | grep -Fxq -- "$path" || exit 1
  done || return 1
  while IFS= read -r path; do
    doc_path "$path" || list_path "$path" || imports_joined=true
  done <<CONFLICTS
$3
CONFLICTS
}
same_patch() {
  old_base=${2:-$(git -C "$worktree" merge-base "$main_sha" "$1")}
  head_tree=$(git -C "$worktree" rev-parse "$head_sha^{tree}") || return 2
  replay_status=0
  replayed=$(git -C "$worktree" merge-tree --write-tree --name-only --merge-base="$old_base" "$head_base" "$1") ||
    replay_status=$?
  [ "$replay_status" -le 1 ] || fail "git could not replay $1 on the new base (exit $replay_status, see above)"
  if [ "$replay_status" != 0 ]; then
    # Hand-resolving a conflict in a test list or a document says nothing about the code that was reviewed.
    conflicts=$(printf '%s\n' "$replayed" | awk 'NR > 1 { if ($0 == "") exit; print }')
    [ -n "$conflicts" ] && delta_in_conflicts "${replayed%%"$NL"*}" "$head_tree" "$conflicts" "$1" "$old_base" && return 0
    return 1
  fi
  [ "${replayed%%"$NL"*}" = "$head_tree" ] && return 0
  docs_delta "${replayed%%"$NL"*}" "$head_tree" && return 0
  [ "$delta_kind" = lists ] && union_order_delta "${replayed%%"$NL"*}" "$head_tree" "$1" "$old_base" && return 0
  # Only a review survives a comment-only fix: test:pr also checks formatting, which a comment can break.
  [ "$comment_fix_ok" = true ] || return 2
  delta_status=0
  sh "$(dirname "$0")/comment-only-delta.sh" "$worktree" "${replayed%%"$NL"*}" "$head_tree" || delta_status=$?
  case "$delta_status" in 0|3) return "$delta_status" ;; *) return 2 ;; esac
}
# stack_base OLD: the base the clean review of OLD was posted against, when tools/review-pr.sh recorded one other than main.
stack_base() {
  stack_reviews=$(gh_list "repos/$repo/pulls/$pr/reviews") || return 2
  recorded=$(printf '%s\n' "$stack_reviews" | jq -r --arg sha "$1" "$REVIEW_JQ"'[.[][]
    | select(.commit_id == $sha and .state == "COMMENTED" and verdict == "clean" and by_maintainer)
    | .body][-1] // ""') || return 2
  recorded=$(printf '%s\n' "$recorded" | tr -d '\r' | sed -n 's/^<!-- reviewed against: \([0-9a-f]\{40\}\) -->$/\1/p' | tail -n 1)
  [ -n "$recorded" ] || return 0
  [ "$recorded" != "$1" ] && git -C "$worktree" merge-base --is-ancestor "$recorded" "$1" 2>/dev/null ||
    refuse "the review of $1 records the base $recorded, which is not in its history; review the new head $head_sha"
  printf '%s\n' "$recorded"
}
# plain_merge ARG...: merge-tree without .gitattributes, whose merge=union would keep both sides of a conflict without a word.
plain_merge() {
  git --attr-source="$(git hash-object -t tree /dev/null)" -C "$worktree" merge-tree --write-tree --name-only "$@"
}
# need_only_reviewed ONTO WHEN_CONFLICT: refuse unless merging the reviewed commit into ONTO gives the same files as putting only
# the change since reviewed_base on it. Otherwise commits of the former base branch, which no review here covered, would come along.
need_only_reviewed() {
  merge_status=0
  landed=$(plain_merge "$1" "$reviewed_sha") || merge_status=$?
  [ "$merge_status" != 1 ] || refuse "the reviewed commit conflicts with main; $2"
  [ "$merge_status" = 0 ] || fail "git could not try the merge of the reviewed commit (exit $merge_status, see above)"
  only_reviewed=$(plain_merge --merge-base="$reviewed_base" "$1" "$reviewed_sha") || merge_status=$?
  [ "$merge_status" -le 1 ] || fail "git could not try the merge of the reviewed change (exit $merge_status, see above)"
  [ "$merge_status" = 0 ] && [ "$landed" = "$only_reviewed" ] ||
    refuse "the review covers only the change since $reviewed_base, and more may be merged: main lacks a part of the branch this pull request was based on, or changed the same lines itself; review the whole change on $head_sha"
}
# changed_lines FROM TO: the files and lines a change adds and removes, without their surroundings. Documents that may be edited after a
# review (doc_path) are left out: same_patch has judged them.
changed_lines() {
  from=$1
  to=$2
  names=$(git -C "$worktree" -c core.quotePath=false diff --name-only --no-renames "$from" "$to") || return 1
  set --
  old_ifs=$IFS
  IFS=$NL
  set -f
  for path in $names; do
    ! doc_path "$path" || set -- "$@" ":(exclude,top,literal)$path"
  done
  set +f
  IFS=$old_ifs
  changed=$(git -C "$worktree" diff --no-ext-diff --no-textconv --no-color --no-renames -U0 "$from" "$to" -- "$@") || return 1
  printf '%s\n' "$changed" | grep '^[+-]' || [ $? = 1 ]
}
when_conflict='rebase it, push and add the label again'
reviewed_base=
if [ "$docs_only" != true ]; then
  git -C "$worktree" cat-file -e "$reviewed_sha^{commit}" 2>/dev/null ||
    fail "reviewed commit is unavailable locally; fetch it before verifying the review"
  reviewed_base=$(stack_base "$reviewed_sha") || exit $?
fi
if [ "$head_sha" != "$reviewed_sha" ] && sh "$(dirname "$0")/flag-flip-delta.sh" "$worktree" "$reviewed_sha" "$head_sha" "$main_sha"; then
  [ -z "$reviewed_base" ] || need_only_reviewed "$main_sha" "$when_conflict"
elif [ "$head_sha" != "$reviewed_sha" ]; then
  [ "$rebased_after_review" = true ] ||
    refuse "reviewed SHA does not match the current PR head; review the new head"
  same=0
  comment_fix_ok=true
  delta_kind=lists
  # When the reviewed commit took main in after the recorded base, the change since that base also holds main's own changes,
  # which main may since have undone, so the usual base is compared instead.
  compare_base=$reviewed_base
  if [ -n "$reviewed_base" ]; then
    shared=$(git -C "$worktree" merge-base "$main_sha" "$reviewed_sha") || fail "the reviewed commit shares no history with main"
    if ! git -C "$worktree" merge-base --is-ancestor "$shared" "$reviewed_base"; then
      compare_base=
    fi
  fi
  same_patch "$reviewed_sha" "$compare_base" || same=$?
  [ "$same" != 3 ] ||
    refuse "npm could not install esbuild, which proves that only comments changed after the review; nothing needs fixing, run tools/ship-pr.sh again in a few minutes"
  [ "$same" != 1 ] ||
    refuse "the reviewed patch conflicts with the new base; post a delta review of the conflict resolution on the new head $head_sha (tools/review-pr.sh handoff $pr --repo $repo)"
  [ "$same" = 0 ] ||
    refuse "the head changed after the review; post a delta review on the new head $head_sha (tools/review-pr.sh handoff $pr --repo $repo)"
  if [ "$compare_base" != "$reviewed_base" ]; then
    need_only_reviewed "$head_base" "post a delta review of the conflict resolution on the new head $head_sha"
  elif [ -n "$reviewed_base" ]; then
    replay_status=0
    plain_merge --merge-base="$reviewed_base" "$head_base" "$reviewed_sha" >/dev/null || replay_status=$?
    [ "$replay_status" -le 1 ] || fail "git could not replay $reviewed_sha on the new base (exit $replay_status, see above)"
    # Only merge=union or a resolution by hand made a conflict fit, and either may have kept lines of the former base branch.
    if [ "$replay_status" = 1 ]; then
      reviewed_lines=$(changed_lines "$reviewed_base" "$reviewed_sha") && head_lines=$(changed_lines "$head_base" "$head_sha") &&
        [ "$reviewed_lines" = "$head_lines" ] ||
        refuse "the lines changed on $head_sha are not the ones reviewed; post a delta review on it (tools/review-pr.sh handoff $pr --repo $repo)"
    fi
  fi
elif [ -n "$reviewed_base" ]; then
  need_only_reviewed "$main_sha" "$when_conflict"
fi
# The test record names the commit test:pr passed on and that commit's patch id. The commit may never have been
# pushed (tested, then rebased): then a matching patch id is enough; otherwise the commit must replay to the head.
if [ "$docs_only" != true ] && [ -n "$tested_sha" ] && [ "$tested_sha" != "$head_sha" ]; then
  same=2
  if git -C "$worktree" cat-file -e "$tested_sha^{commit}" 2>/dev/null; then
    same=0
    comment_fix_ok=false
    delta_kind=docs
    same_patch "$tested_sha" || same=$?
  elif [ -n "$tested_patch" ] && [ "$tested_patch" = "$current_patch" ]; then
    same=0
  fi
  [ "$same" = 0 ] ||
    refuse "the head changed after test:pr passed on $tested_sha; run npm run test:pr from game/ again on the head $head_sha (npm run test:fix -- $tested_sha is enough when the newest test:pr record is for that commit)"
fi
# No reviewer saw the joined import lines, so the types, lint and unit tests of T0 must have.
if [ "$imports_joined" = true ]; then
  t0_reply=$(github_retry 'read the T0 check' t0_newest "$repo" "$head_sha") || exit 2
  case "$t0_reply" in
    'success '*) ;;
    *) refuse "import lines were joined after the review, which keeps it only with a passed T0 check on $head_sha, and its state is \"${t0_reply%% *}\"; add the label again when it has passed, or post a delta review on the new head (tools/review-pr.sh handoff $pr --repo $repo)" ;;
  esac
fi
same_repo "$head_repo" "$repo" && remote_ref="refs/heads/$branch" || remote_ref="refs/pull/$pr/head"
remote_sha=$(github_retry 'read the remote branch' git -C "$worktree" ls-remote origin "$remote_ref") || exit 2
remote_sha=${remote_sha%%[[:space:]]*}
[ "$remote_sha" = "$head_sha" ] || refuse "remote PR branch does not match the reviewed head"

if [ "$docs_only" != true ]; then
  commits=$(gh_list "repos/$repo/pulls/$pr/commits") || exit 2
  contributors=$(printf '%s\n' "$commits" |
    jq --arg author "$(printf '%s\n' "$pr_json" | jq -r '.user.login')" \
      '[ $author, (.[][] | .author.login // "") ] | map(ascii_downcase) | unique')
  reviews=$(gh_list "repos/$repo/pulls/$pr/reviews") || exit 2
  review_count=$(printf '%s\n' "$reviews" | jq --arg sha "$reviewed_sha" --argjson contributors "$contributors" \
    --argjson same_account "$same_account_agent_review" \
    "$REVIEW_JQ"'[.[][] | select(.commit_id == $sha and .state == "COMMENTED" and verdict == "clean"
      and (((.user.login // "" | ascii_downcase) as $login |
        ($login != "" and ($contributors | index("") == null) and ($contributors | index($login) == null)))
        or ($same_account and ((.body // "") | gsub("[*_]"; "") | contains("Independent agent review:"))))
      and by_maintainer)] | length')
  if [ "$review_count" -eq 0 ]; then
    # Say which line the review lacks: a missing attestation looks like a valid review to the person reading it.
    [ "$same_account_agent_review" = true ] && printf '%s\n' "$reviews" | jq -e --arg sha "$reviewed_sha" \
      "$REVIEW_JQ"'any(.[][]; .commit_id == $sha and by_maintainer and verdict == "clean")' \
      >/dev/null &&
      refuse "the review of $reviewed_sha lacks the \"Independent agent review: <who>\" line; post it again with that line"
    refuse "no independent \"Verdict: no blocking findings\" review of $reviewed_sha; post a delta review on the head (tools/review-pr.sh handoff $pr --repo $repo); if an agent reviewed from the author's own account, verify its independence and rerun with --same-account-agent-review"
  fi
fi

current_head=$(github_retry 'read the pull request head' gh api "repos/$repo/pulls/$pr" --jq .head.sha) || exit 2
remote_sha=$(github_retry 'read the remote branch' git -C "$worktree" ls-remote origin "$remote_ref") || exit 2
remote_sha=${remote_sha%%[[:space:]]*}
[ "$current_head" = "$head_sha" ] && [ "$remote_sha" = "$head_sha" ] ||
  refuse "PR head moved during verification; review and rerun checks"

# files_changed FROM TO: the files a change touches, without documents.
files_changed() {
  touched=$(git -C "$worktree" -c core.quotePath=false diff --name-only --no-renames "$1" "$2") || return 1
  printf '%s\n' "$touched" | grep -Ev '^$|\.md$|^\.claude/skills/|^docs/' || [ $? = 1 ]
}
# refuse_same_files COMMITS: refuse when one of these commits of main changed a file that the branch changes too.
# ship-pr.sh, also an older copy on a branch, knows this refusal by its words and labels again.
refuse_same_files() {
  own_files=$(files_changed "$head_base" "$head_sha") || fail "git could not list the files of the branch"
  for landed in $1; do
    landed_files=$(files_changed "$landed^" "$landed") || fail "git could not list the files of $landed"
    [ -n "$own_files" ] && [ -n "$landed_files" ] || continue
    same_status=0
    same_files=$(printf '%s\n' "$landed_files" | grep -Fx -- "$own_files") || same_status=$?
    [ "$same_status" != 1 ] || continue
    [ "$same_status" = 0 ] || fail "could not compare the files of the branch with those of $landed (exit $same_status, see above)"
    refuse "main changed the same files after the label was added: $(printf '%s\n' "$same_files" | paste -sd ' ' -) (commit $landed); run tools/ship-pr.sh, which checks the branch with the newest main and adds the label again"
  done
}
checked_main=$main_sha
if [ -n "$labelled_at" ]; then
  github_retry 'fetch main' git -C "$worktree" fetch -q origin || exit 2
  checked_main=$(git -C "$worktree" rev-parse origin/main) || fail "git could not read main"
  # ship-pr.sh looks at main a few seconds before it adds the label.
  landed_since=$(git -C "$worktree" log --first-parent --since-as-filter="@$((labelled_at - 10))" --format=%H "$checked_main" "^$head_sha") ||
    fail "git could not list what main gained since the label"
  refuse_same_files "$landed_since"
fi

# One commit on main per pull request. GitHub builds it, so it cannot be a fast-forward: the sha makes it
# refuse if the head moved, and the empty message keeps the branch's commit messages and any trailers out of main.
title=$(printf '%s\n' "$pr_json" | jq -r .title)
case "$title" in
  *"(#$pr)") ;;
  *) title="$title (#$pr)" ;;
esac
# One attempt, for github_retry. An earlier attempt whose answer was lost may have merged it: ask before sending again.
# GitHub merges a pull request once and only at this sha, so a repeat cannot land a second or another commit.
merge_once() {
  if [ "$GITHUB_TRY" -gt 1 ]; then
    now=$(gh api "repos/$repo/pulls/$pr" --jq 'if .merged then "merged" else .state end') || return 1
    case "$now" in
      merged) return 0 ;;
      open) ;;
      *) printf 'the pull request is now %s\n' "$now" >&2; return 1 ;;
    esac
  fi
  gh api -X PUT "repos/$repo/pulls/$pr/merge" -f merge_method=squash -f sha="$head_sha" \
    -f commit_title="$title" -f commit_message= >/dev/null
}
base_moves=0
while ! put_error=$(github_retry 'squash-merge' merge_once 2>&1); do
  tries=1
  case "$put_error" in *'trying again in'*) tries=6 ;; esac
  put_error=$(printf '%s\n' "$put_error" | sed -n '$s/^merge-pr: //p')
  # After an outage an earlier attempt may still be merging, and GitHub refuses the next one meanwhile: give it time to show.
  while :; do
    now_merged=$(github_retry 'read the pull request state' gh api "repos/$repo/pulls/$pr" --jq 'if .merged then "merged" else .state end') || fail "the squash merge request failed and the PR state is unknown: $put_error"
    tries=$((tries - 1))
    [ "$now_merged" = open ] && [ "$tries" -gt 0 ] || break
    sleep "${GH_RETRY_SECONDS:-5}"
  done
  [ "$now_merged" != merged ] || break
  case "$put_error" in
    *'Base branch was modified'*'HTTP 405'*)
      # Another merge landed at the same moment. Nothing is wrong with this branch unless that one changed its files.
      if [ "$now_merged" = open ] && [ "$base_moves" -lt 3 ]; then
        base_moves=$((base_moves + 1))
        printf 'merge-pr: main moved during the merge; checking what it gained and trying again\n' >&2
        sleep "${GH_RETRY_SECONDS:-5}"
        github_retry 'fetch main' git -C "$worktree" fetch -q origin || exit 2
        newest_main=$(git -C "$worktree" rev-parse origin/main) || fail "git could not read main"
        landed_since=$(git -C "$worktree" log --first-parent --format=%H "$newest_main" "^$checked_main" "^$head_sha") ||
          fail "git could not list what main gained during the merge"
        refuse_same_files "$landed_since"
        checked_main=$newest_main
        continue
      fi
      [ "$now_merged" != open ] ||
        refuse "GitHub refused the squash merge ($put_error) because main kept moving; nothing conflicts, so run tools/ship-pr.sh again, or add the label again" ;;
  esac
  case "$put_error" in
    *'HTTP 405'*|*'HTTP 409'*|*'HTTP 422'*)
      refuse "GitHub refused the squash merge ($put_error); the branch may conflict with main or have moved, so rebase it, push and add the label again" ;;
  esac
  fail "the squash merge request failed: $put_error"
done
attempt=0
while :; do
  merged_state=$(github_retry 'read the pull request state after the merge' gh api "repos/$repo/pulls/$pr" --jq 'if .merged then "merged" else .state end') || exit 2
  [ "$merged_state" = merged ] && break
  [ "$merged_state" = open ] || fail "the squash merge completed but the PR is $merged_state, not merged"
  attempt=$((attempt + 1))
  [ "$attempt" -lt 30 ] || fail "the squash merge completed but GitHub did not mark the PR merged within 30 checks; verify the merge before cleaning up"
  sleep 1
done

# A cloud session's GitHub proxy appends a "Generated by Claude Code" footer to every body it writes, and puts it back
# after an edit, so agents cannot remove it. The merge runs outside that proxy: take the trailing footer off the
# description and the reviews here. Best effort: a refusal leaves the footer, not the merge.
strip_footer='sub("\\s*\\n---\\n_Generated by \\[Claude Code\\]\\(https://claude\\.ai/code\\)_\\s*$"; "")'
pr_body=$(printf '%s\n' "$pr_json" | jq -r '.body // ""')
clean_body=$(printf '%s\n' "$pr_json" | jq -r "(.body // \"\") | $strip_footer")
if [ "$clean_body" != "$pr_body" ]; then
  gh api -X PATCH "repos/$repo/pulls/$pr" -f body="$clean_body" >/dev/null ||
    printf 'merge-pr: could not remove the Generated by Claude Code footer from the description\n' >&2
fi
gh api --paginate --slurp "repos/$repo/pulls/$pr/reviews" |
  jq -c ".[][] | select((.body // \"\") | test(\"Generated by \\\\[Claude Code\\\\]\")) | {id, body: (.body | $strip_footer)}" |
  while IFS= read -r review; do
    printf '%s\n' "$review" | jq '{body}' |
      gh api -X PUT "repos/$repo/pulls/$pr/reviews/$(printf '%s\n' "$review" | jq -r .id)" --input - >/dev/null ||
      printf 'merge-pr: could not remove the footer from a review\n' >&2
  done || true

# GitHub closes the issues a pull request names only when a person merges it, not the Actions token.
for issue in $(printf '%s\n' "$pr_json" | jq -r '.body // ""' |
  grep -Eio '(^|[^[:alnum:]_])(close[sd]?|fix(e[sd])?|resolve[sd]?):?[[:space:]]+#[0-9]+' | grep -Eo '[0-9]+$' | sort -u); do
  issue_state=$(github_retry "read issue #$issue" gh api "repos/$repo/issues/$issue" --jq 'if .pull_request then "pr" else .state end') || {
    printf 'merge-pr: close issue #%s by hand if it is still open\n' "$issue" >&2
    continue
  }
  [ "$issue_state" = open ] || continue
  if github_retry "close issue #$issue" gh api -X PATCH "repos/$repo/issues/$issue" -f state=closed -f state_reason=completed >/dev/null; then
    printf 'merge-pr: closed issue #%s\n' "$issue"
  else
    printf 'merge-pr: could not close issue #%s; close it by hand\n' "$issue" >&2
  fi
done

# A "Related to" slice leaves its epic open. Unassign the pull request's author from it, so the board does not keep the
# epic in In Progress after the session that did the slice has ended; the next session assigns itself again.
pr_author=$(printf '%s\n' "$pr_json" | jq -r '.user.login')
for issue in $(printf '%s\n' "$pr_json" | jq -r '.body // ""' |
  grep -Eio '(^|[^[:alnum:]_])related to[[:space:]]+#[0-9]+' | grep -Eo '[0-9]+$' | sort -u); do
  gh api -X DELETE "repos/$repo/issues/$issue/assignees" -f "assignees[]=$pr_author" >/dev/null 2>&1 ||
    printf 'merge-pr: could not unassign %s from issue #%s\n' "$pr_author" "$issue" >&2
done

if same_repo "$head_repo" "$repo"; then
  # Deleting a branch closes the pull requests based on it, so those move to main first.
  stacked=$(github_retry 'list the pull requests based on the branch' gh api --paginate "repos/$repo/pulls?state=open&base=$branch&per_page=100" --jq '.[].number') || keep_branch=true
  for child in $stacked; do
    if gh api -X PATCH "repos/$repo/pulls/$child" -f base=main >/dev/null; then
      printf 'merge-pr: pull request #%s was based on %s; its base is now main\n' "$child" "$branch"
    else
      keep_branch=true
    fi
  done
  remote_branch=$(github_retry 'read the remote branch' git -C "$worktree" ls-remote origin "refs/heads/$branch") ||
    fail "merged, but could not check whether the remote branch $branch is gone"
  # The "Delete merged branch" workflow may remove the branch between the check and the delete.
  if [ "$keep_branch" = true ]; then
    :
  elif [ -n "$remote_branch" ] && ! git -C "$worktree" push origin --delete "$branch"; then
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
# A fork's head.ref is the contributor's own choice of name (often main), so it never names a local branch to delete;
# the worktree of a fork pull request is on a branch called fork-pr-N, made for it.
local_branch=$branch
if ! same_repo "$head_repo" "$repo"; then
  local_branch=$(git -C "$worktree" symbolic-ref --short -q HEAD || true)
  case "$local_branch" in "fork-pr-$pr") ;; *) local_branch= ;; esac
fi
git -C "$root" worktree remove "$worktree"
[ -z "$local_branch" ] || git -C "$root" branch -D "$local_branch"
# failing here makes the merge workflow say so on the pull request
[ "$keep_branch" = false ] ||
  fail "merged, but kept the remote branch $branch: could not move every pull request based on it to main; do that by hand, then delete the branch"
printf 'Squash-merged PR #%s and cleaned up %s\n' "$pr" "${local_branch:-its worktree}"
