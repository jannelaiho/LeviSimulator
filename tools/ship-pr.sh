#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Merge a reviewed pull request in one blocking command, through the "Merge when ready" workflow.

Usage:
  tools/ship-pr.sh PR --confirm [--repo OWNER/REPO] [--timeout SECONDS]

It refuses at the start a pull request whose description links no issue (`Closes #N` or `Related to #N`).
When GitHub's API still names an older head than the pushed one, as just after a push, it reads the head again for up to 2 minutes.
It marks the pull request ready for review, checks that its merge with the newest main still type-checks and passes the tests that both sides touch
(tools/merge-check.mjs: 10 to 90 seconds for most changes, about 3 minutes for one that many tests depend on; nothing when the branch holds the newest main; in a later run for the same head, only what both the
branch and main's new commits touch; when main moves meanwhile, only what the new commits have close to the branch, about 20 seconds when they are unrelated), waits for the T0 check on GitHub and stops when that did not pass (or when GitHub
starts none within 3 minutes, or leaves it unfinished for 30: main requires it), adds the `ready to merge` label once (taking an old one off first,
since only a new label starts the workflow; when main changed one of the same files right after that, it checks and labels again, three times at most), waits for the workflow's answer and prints it with the pull
request's newest test:pr record. It warns up front when a pull request that changes more than documents or comments has no
test:pr record yet (a tools-only change needs one too). It exits 0 once the pull request is merged and 1 with the workflow's reason when
it is refused or nothing happens within the timeout (default 900 s, counted from the label). When the refusal says the branch is behind
main or its head moved, and the checked-out branch is the pull request's with a clean tree, it rebases once with
tools/open-pr.sh (merges main in instead on a claude/… branch, which may not be force-pushed; a conflict aborts and is reported, a changed patch is never kept silently: the review and test:pr
record are matched by patch) and adds the label again; set SHIP_PR_NO_RETRY=1 to turn that off. The workflow does the checking:
tools/merge-ready-pr.sh. A short GitHub outage is retried, here and in the workflow; when it lasts longer, the last line says that
GitHub was down and which command to run again. A pull request that changes .github/workflows/ is merged by the owner instead.
EOF
}

patch_id() {
  base=$(git merge-base origin/main "$1") || return 1
  git diff --binary "$base" "$1" | git patch-id --verbatim | cut -d' ' -f1
}

fail() {
  printf 'ship-pr: %s\n' "$1" >&2
  exit "${2:-2}"
}

# gh_failed STATUS: github_retry has named the failed call itself, and answers 75 when GitHub was down.
gh_failed() {
  [ "$1" = 75 ] || exit 2
  fail "GitHub was down; nothing needs fixing. Run the same command again in a few minutes: $again"
}
# not_merged REASON CODE: the last word before giving up. The workflow may have merged it meanwhile, on a label set earlier or by
# somebody else, so look once more.
not_merged() {
  if ! last_look=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr"); then
    fail "NOT MERGED when last seen, and GitHub did not say whether it has merged since: $1" "$2"
  fi
  if [ "$(printf '%s\n' "$last_look" | jq -r .merged)" = true ]; then
    printf 'ship-pr: MERGED pull request %s: the merge workflow did it meanwhile\n' "$pr"
    exit 0
  fi
  if printf '%s\n' "$last_look" | jq -e --arg l "$label" 'any(.labels[]?; .name == $l)' >/dev/null; then
    fail "NOT MERGED yet, but the \"$label\" label is on, so the merge workflow may still merge it: $1" "$2"
  fi
  fail "NOT MERGED: $1" "$2"
}
GH_LIST_WHO=ship-pr
. "$(dirname "$0")/gh-list.sh"
. "$(dirname "$0")/t0-gate.sh"

wait_for_t0() {
  t0_status=0
  t0_gate "$repo" "$pr" "$1" || t0_status=$?
  [ "$t0_status" != 3 ] || not_merged "no passing T0 check on GitHub (see above)" 1
  [ "$t0_status" = 0 ] || gh_failed "$t0_status"
}

# merge_check runs before the wait for T0, which hides its time, and again after it, for what main gained meanwhile.
# After a check that passed, commits that land on main are checked with --near, so that steady merging does not repeat it all.
# That holds for 10 commits; then, and in a later run (the checkout keeps full_main), everything since full_main is checked.
checked_main=
checked_head=
full_main=
near=
recall_check() {
  checked_file=$(git rev-parse --git-common-dir)/ship-pr-checked/$pr
  [ -f "$checked_file" ] || return 0
  read -r checked_main checked_head <"$checked_file" || :
  printf '%s\n' "$checked_main" | grep -Eqx '[0-9a-f]{40}' || checked_main= checked_head=
  full_main=$checked_main
}
remember_check() {
  mkdir -p "${checked_file%/*}" && printf '%s %s\n' "$full_main" "$checked_head" >"$checked_file.$$" && mv "$checked_file.$$" "$checked_file" ||
    printf 'ship-pr: could not note the passed check in %s; another run starts from the beginning\n' "$checked_file" >&2
}
merge_check() {
  # git 2.56 cleans up in the background after a fetch, and that deletes a worktree which "git worktree add" (in
  # merge-check.mjs) is still making; gc.auto=0 stops it.
  # A merge meanwhile, on an earlier label, deletes the branch.
  fetched=0
  github_retry 'fetch main and the branch' git -c gc.auto=0 fetch -q "https://github.com/$repo.git" \
    "+refs/heads/main:refs/ship-pr/$$/main" "+refs/heads/$branch:refs/ship-pr/$$/head" || fetched=$?
  case "$fetched" in
    0) ;;
    75) gh_failed 75 ;;
    *) not_merged "could not fetch main and the branch $branch (see above)" 2 ;;
  esac
  newest_main=$(git rev-parse "refs/ship-pr/$$/main")
  branch_head=$(git rev-parse "refs/ship-pr/$$/head")
  git update-ref -d "refs/ship-pr/$$/main"
  git update-ref -d "refs/ship-pr/$$/head"
  [ "$branch_head" = "$checked_head" ] && git merge-base --is-ancestor "$checked_main" "$newest_main" 2>/dev/null || checked_main= near=
  [ "$newest_main" != "$checked_main" ] || { near=--near; return 0; }
  if [ -n "$near" ]; then
    landed=$(git rev-list --count --first-parent "$full_main..$newest_main") || landed=11
    [ "$landed" -le 10 ] || near= checked_main=$full_main
  fi
  check_status=0
  node "${MERGE_CHECK_SCRIPT:-$(dirname "$0")/merge-check.mjs}" "$newest_main" "$branch_head" \
    ${checked_main:+--since "$checked_main"} $near || check_status=$?
  case "$check_status" in
    0) checked_main=$newest_main checked_head=$branch_head
      [ -n "$near" ] || { full_main=$checked_main; remember_check; }
      near=--near ;;
    3) not_merged "the branch does not work with the newest main (see above); merge main in (tools/open-pr.sh --confirm --merge-main, or by hand after a conflict), fix it, have the fix reviewed and run ship-pr again" 1 ;;
    4) not_merged "the branch and the newest main clash only in import lines (see above); join them with tools/open-pr.sh --confirm --merge-main, which keeps the review and the test:pr record, then run the same command again: $again" 1 ;;
    *) not_merged "the merge with the newest main could not be checked (see above); run the same command again: $again" 2 ;;
  esac
}
# main may move during a check, so look again until there is nothing new.
merge_check_until_current() {
  rounds=0
  while [ "$rounds" -lt 10 ]; do
    rounds=$((rounds + 1))
    checked_before=$checked_main:$checked_head
    merge_check
    [ "$checked_before" != "$checked_main:$checked_head" ] || return 0
  done
  not_merged "main moved during each of $rounds checks in a row; nothing needs fixing. Run the same command again: $again" 1
}

again="tools/ship-pr.sh $*"
pr=
repo=
confirm=false
timeout=900
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --timeout)
      [ "$#" -ge 2 ] || fail "--timeout requires a number of seconds"
      timeout=$2
      shift 2
      ;;
    --confirm)
      confirm=true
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
      [ -z "$pr" ] || fail "only one pull request at a time"
      pr=$1
      shift
      ;;
  esac
done

[ "$confirm" = true ] || fail "merging requires --confirm"
case "$pr" in ''|*[!0-9]*) fail "a pull request number is required" ;; esac
case "$timeout" in ''|*[!0-9]*) fail "--timeout must be a whole number of seconds" ;; esac
[ -n "$repo" ] || repo=$(github_retry 'read the repository' gh api 'repos/{owner}/{repo}' --jq .full_name) || gh_failed $?
poll=${SHIP_PR_POLL:-10}
label='ready to merge'

pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed $?
if [ "$(printf '%s\n' "$pr_json" | jq -r .merged)" = true ]; then
  printf 'ship-pr: pull request %s is already merged\n' "$pr"
  exit 0
fi
[ "$(printf '%s\n' "$pr_json" | jq -r .state)" = open ] || fail "pull request $pr is closed"
# The merge check runs the branch's code on this machine.
same_repo "$(printf '%s\n' "$pr_json" | jq -r '.head.repo.full_name // ""')" "$repo" ||
  fail "only branches of $repo can be merged here; a fork's pull request goes through tools/fork-pr.sh"
links_issue "$pr_json" ||
  fail "NOT MERGED: the description links no issue; add a \`Closes #N\` (or \`Related to #N\`) line for its issue (tools/open-pr.sh --confirm --body-file PATH) and run ship-pr again" 1

# Just after a push GitHub's API can still name the old head, whose T0 check the push has cancelled; git knows the new one at once.
branch=$(printf '%s\n' "$pr_json" | jq -r .head.ref)
head_looks=0
while :; do
  pushed_sha=$(github_retry 'read the branch' git ls-remote "https://github.com/$repo.git" "refs/heads/$branch") || gh_failed $?
  pushed_sha=${pushed_sha%%[[:space:]]*}
  [ -n "$pushed_sha" ] || not_merged "the branch $branch is not on GitHub" 1
  pr_head=$(printf '%s\n' "$pr_json" | jq -r .head.sha)
  [ "$pr_head" != "$pushed_sha" ] || break
  [ "$head_looks" -lt 12 ] ||
    not_merged "GitHub still names $pr_head as the head, although $pushed_sha is pushed to $branch; nothing needs fixing. Run the same command again in a few minutes: $again" 1
  [ "$head_looks" -gt 0 ] || printf 'ship-pr: %s is pushed, but GitHub still names %s as the head; reading it again every %s s\n' "$pushed_sha" "$pr_head" "$poll"
  head_looks=$((head_looks + 1))
  sleep "$poll"
  pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed $?
  [ "$(printf '%s\n' "$pr_json" | jq -r .state)" = open ] || not_merged "pull request $pr was closed meanwhile" 1
done

test_summary() {
  gh_list "repos/$repo/issues/$pr/comments?per_page=100" | jq -r \
    '[.[][] | select((.body // "") | startswith("<!-- test:pr record -->"))][-1]
      | if . == null then "ship-pr: no test:pr record on the pull request"
        else "ship-pr: test:pr record \(.html_url)", ((.body | split("\n"))[] | select(startswith("- ")) | "  \(rtrimstr("\r"))") end' ||
    true
}

if [ "$(printf '%s\n' "$pr_json" | jq -r .draft)" = true ]; then
  # A cloud session reaches GitHub through a proxy that offers ready_for_review over REST; elsewhere gh pr ready
  # does the same through GraphQL.
  ready=0
  github_retry 'mark the pull request ready' gh api -X POST "repos/$repo/pulls/$pr/ccr/ready_for_review" >/dev/null 2>&1 || ready=$?
  [ "$ready" != 75 ] || gh_failed 75
  [ "$ready" = 0 ] || github_retry 'mark the pull request ready' gh pr ready "$pr" --repo "$repo" >/dev/null || {
    # A lost answer to an earlier attempt may have marked it, and marking it twice can be refused.
    draft=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr" --jq .draft) || gh_failed $?
    [ "$draft" = false ] || fail "could not mark pull request $pr ready for review"
  }
  printf 'ship-pr: marked pull request %s ready for review\n' "$pr"
fi

# A pull request of comments alone is exempt from the record too (tools/comment-only-check.mjs); a fetch or check that fails means "not proven".
comment_only_change() {
  base_ref=$(printf '%s\n' "$pr_json" | jq -r .base.ref)
  git -c gc.auto=0 fetch -q "https://github.com/$repo.git" "+$base_ref:refs/ship-pr/$$/base" "+refs/heads/$branch:refs/ship-pr/$$/head" 2>/dev/null || return 1
  comment_head=$(git rev-parse "refs/ship-pr/$$/head")
  merge_base=$(git merge-base "refs/ship-pr/$$/base" "$comment_head" 2>/dev/null) || merge_base=
  git update-ref -d "refs/ship-pr/$$/base"
  git update-ref -d "refs/ship-pr/$$/head"
  [ -n "$merge_base" ] || return 1
  node "$(dirname "$0")/comment-only-check.mjs" "$(git rev-parse --show-toplevel)" "$merge_base" "$comment_head" >/dev/null 2>&1
}

# Say up front what the gate will want: only a pull request of documents or comments alone is exempt from the test:pr record,
# a tools-only change included (that run takes seconds). A warning only; the workflow decides.
comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || gh_failed $?
if ! printf '%s\n' "$comments" |
  jq -e 'any(.[][]; (.body // "") | startswith("<!-- test:pr record -->"))' >/dev/null 2>&1; then
  files=$(gh_list "repos/$repo/pulls/$pr/files?per_page=100") || gh_failed $?
  if printf '%s\n' "$files" | jq -r '.[][].filename' |
    grep -Eqv '\.md$|^\.claude/skills/|^docs/' &&
    ! comment_only_change; then
    printf 'ship-pr: warning: no test:pr record on this pull request and it changes more than documents; the merge will be refused until `npm run test:pr` (from game/, on the pushed head) has posted one\n' >&2
  fi
fi

recall_check
merge_check
wait_for_t0 "$pr_head"

# The workflow answers with a comment; only comments newer than this one count.
read_last_comment() {
  comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || gh_failed $?
  last_comment=$(printf '%s\n' "$comments" | jq '[.[][].id] | max // 0')
}
# Adding a label that is already on starts nothing, and a second run of the workflow leaves a merged pull request alone.
add_label() {
  github_retry 'add the label' gh api "repos/$repo/issues/$pr/labels" -f "labels[]=$label" >/dev/null || gh_failed $?
}
if printf '%s\n' "$pr_json" | jq -e --arg l "$label" 'any(.labels[]; .name == $l)' >/dev/null; then
  unlabel=0
  unlabel_error=$(github_retry 'take the old label off' gh api -X DELETE "repos/$repo/issues/$pr/labels/ready%20to%20merge" 2>&1 >/dev/null) || unlabel=$?
  # A 404 means it is already gone, for example after an attempt whose answer was lost.
  case "$unlabel:$unlabel_error" in
    0:*|1:*'HTTP 404'*) ;;
    *) printf '%s\n' "$unlabel_error" >&2; gh_failed "$unlabel" ;;
  esac
fi
merge_check_until_current
read_last_comment
add_label
printf 'ship-pr: added the "%s" label; waiting for the merge workflow (up to %s s)\n' "$label" "$timeout"

waited=0
cleanup=
retried=${SHIP_PR_NO_RETRY:+1}
rechecks=0
# The workflow is at work already, so a refused read here (a rate limit) only waits for the next round.
while :; do
  sleep "$poll"
  waited=$((waited + poll))
  merged=$(github_retry 'read whether it merged' gh api "repos/$repo/pulls/$pr" --jq .merged) || { [ $? != 75 ] || gh_failed 75; }
  if [ "$merged" = true ]; then
    test_summary
    printf 'ship-pr: MERGED pull request %s\n' "$pr"
    exit 0
  fi
  comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || { [ $? != 75 ] || gh_failed 75; comments='[]'; }
  answer=$(printf '%s\n' "$comments" | jq -r --argjson after "$last_comment" \
    '[.[][] | select(.id > $after and (.user.login // "") == "github-actions[bot]")
      | select((.body // "") | startswith("Not merged:") or startswith("Merged, but") or startswith("Merge state unknown:"))][-1].body // ""')
  if [ -n "$answer" ]; then
    # "Merged, but the clean-up failed" comes once GitHub reports the merge, so the next check sees it merged.
    case "$answer" in "Merged, but"*) [ -n "$cleanup" ] || printf '%s\n' "$answer"; cleanup=$answer
      [ "$waited" -ge "$timeout" ] || continue
      fail "the workflow says it merged, but GitHub did not confirm it within $timeout s; look at https://github.com/$repo/pull/$pr" 1 ;;
    esac
    test_summary
    printf '%s\n' "$answer"
    case "$answer" in *'GitHub was down'*) not_merged "GitHub was down; nothing needs fixing. Run the same command again in a few minutes: $again" 1 ;; esac
    case "$answer" in *'main changed the same files after the label was added'*|*'because main kept moving'*)
      if [ "$rechecks" -lt 3 ]; then
        rechecks=$((rechecks + 1))
        printf 'ship-pr: checking the branch with the newest main and adding the label again\n'
        merge_check_until_current
        read_last_comment
        add_label
        waited=0
        continue
      fi
      retried=1 ;;
    esac
    if [ -z "$retried" ] && printf '%s\n' "$answer" | grep -Eqi 'refused the squash merge|behind|rebase it'; then
      retried=1
      if [ "$(git branch --show-current 2>/dev/null)" = "$branch" ] && [ -z "$(git status --short)" ]; then
        update=
        how=rebasing
        case "$branch" in claude/*) update=--merge-main; how='merging main in' ;; esac
        printf 'ship-pr: main moved; %s once with tools/open-pr.sh and trying again\n' "$how"
        before=$(git rev-parse HEAD)
        if sh "$(dirname "$0")/open-pr.sh" --confirm --repo "$repo" $update >/dev/null; then
          pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed $?
          merge_check
          wait_for_t0 "$(git rev-parse HEAD)"
          merge_check_until_current
          read_last_comment
          add_label
          waited=0
          if [ "$before" != "$(git rev-parse HEAD)" ]; then
            before_patch=$(patch_id "$before") || before_patch=
            after_patch=$(patch_id HEAD) || after_patch=
            if [ -z "$before_patch" ] || [ -z "$after_patch" ]; then
              printf 'ship-pr: branch updated; could not compare the patch, so check the review and test:pr record\n'
            elif [ "$before_patch" = "$after_patch" ]; then
              printf 'ship-pr: branch updated; the patch is unchanged, so the review and test:pr record should still count\n'
            else
              printf 'ship-pr: branch updated and the patch changed (main touched the same files); the review and test:pr record may need redoing\n'
            fi
          fi
          continue
        fi
      fi
    fi
    not_merged "pull request $pr was refused; fix the reason above and run ship-pr again" 1
  fi
  [ "$waited" -lt "$timeout" ] ||
    not_merged "no answer from the merge workflow within $timeout s; see https://github.com/$repo/actions/workflows/merge.yml" 1
done
