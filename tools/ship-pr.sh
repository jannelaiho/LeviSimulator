#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Merge a reviewed pull request in one blocking command, through the "Merge when ready" workflow.

Usage:
  tools/ship-pr.sh PR --confirm [--repo OWNER/REPO] [--timeout SECONDS]

It marks the pull request ready for review, adds the `ready to merge` label once (taking an old one off first,
since only a new label starts the workflow), waits for the workflow's answer and prints it with the pull
request's newest test:pr record. It warns up front when a pull request that changes more than documents or comments has no
test:pr record yet (a tools-only change needs one too). It exits 0 once the pull request is merged and 1 with the workflow's reason when
it is refused or nothing happens within the timeout (default 900 s). When the refusal says the branch is behind
main or its head moved, and the checked-out branch is the pull request's with a clean tree, it rebases once with
tools/open-pr.sh (merges main in instead on a claude/… branch, which may not be force-pushed; a conflict aborts and is reported, a changed patch is never kept silently: the review and test:pr
record are matched by patch) and adds the label again; set SHIP_PR_NO_RETRY=1 to turn that off. The workflow does the checking:
tools/merge-ready-pr.sh. A pull request that changes .github/workflows/ is merged by the owner instead.
EOF
}

patch_id() {
  base=$(git merge-base origin/main "$1") || return 1
  git diff --binary "$base" "$1" | git patch-id --verbatim | cut -d' ' -f1
}

fail() {
  printf 'ship-pr: %s\n' "$*" >&2
  exit "${2:-2}"
}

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
[ -n "$repo" ] || repo=$(gh api 'repos/{owner}/{repo}' --jq .full_name)
poll=${SHIP_PR_POLL:-10}
label='ready to merge'

pr_json=$(gh api "repos/$repo/pulls/$pr")
if [ "$(printf '%s\n' "$pr_json" | jq -r .merged)" = true ]; then
  printf 'ship-pr: pull request %s is already merged\n' "$pr"
  exit 0
fi
[ "$(printf '%s\n' "$pr_json" | jq -r .state)" = open ] || fail "pull request $pr is closed"

test_summary() {
  gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" | jq -r \
    '[.[][] | select((.body // "") | startswith("<!-- test:pr record -->"))][-1]
      | if . == null then "ship-pr: no test:pr record on the pull request"
        else "ship-pr: test:pr record \(.html_url)", ((.body | split("\n"))[] | select(startswith("- ")) | "  \(rtrimstr("\r"))") end' ||
    true
}

if [ "$(printf '%s\n' "$pr_json" | jq -r .draft)" = true ]; then
  # A cloud session reaches GitHub through a proxy that offers ready_for_review over REST; elsewhere gh pr ready
  # does the same through GraphQL.
  gh api -X POST "repos/$repo/pulls/$pr/ccr/ready_for_review" >/dev/null 2>&1 ||
    gh pr ready "$pr" --repo "$repo" >/dev/null ||
    fail "could not mark pull request $pr ready for review"
  printf 'ship-pr: marked pull request %s ready for review\n' "$pr"
fi

# A pull request of comments alone is exempt from the record too (tools/comment-only-check.mjs); a fetch or check that fails means "not proven".
comment_only_change() {
  base_ref=$(printf '%s\n' "$pr_json" | jq -r .base.ref)
  git fetch -q "https://github.com/$repo.git" "+$base_ref:refs/ship-pr/base" "+pull/$pr/head:refs/ship-pr/head" 2>/dev/null || return 1
  merge_base=$(git merge-base refs/ship-pr/base refs/ship-pr/head 2>/dev/null) || return 1
  node "$(dirname "$0")/comment-only-check.mjs" "$(git rev-parse --show-toplevel)" "$merge_base" refs/ship-pr/head >/dev/null 2>&1
}

# Say up front what the gate will want: only a pull request of documents or comments alone is exempt from the test:pr record,
# a tools-only change included (that run takes seconds). A warning only; the workflow decides.
if ! gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" 2>/dev/null |
  jq -e 'any(.[][]; (.body // "") | startswith("<!-- test:pr record -->"))' >/dev/null 2>&1; then
  if gh api --paginate --slurp "repos/$repo/pulls/$pr/files?per_page=100" 2>/dev/null | jq -r '.[][].filename' 2>/dev/null |
    grep -Eqv '\.md$|^\.claude/skills/|^docs/' &&
    ! comment_only_change; then
    printf 'ship-pr: warning: no test:pr record on this pull request and it changes more than documents; the merge will be refused until `npm run test:pr` (from game/, on the pushed head) has posted one\n' >&2
  fi
fi

# The workflow answers with a comment; only comments newer than this one count.
last_comment=$(gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" | jq '[.[][].id] | max // 0')
if printf '%s\n' "$pr_json" | jq -e --arg l "$label" 'any(.labels[]; .name == $l)' >/dev/null; then
  gh api -X DELETE "repos/$repo/issues/$pr/labels/ready%20to%20merge" >/dev/null
fi
gh api "repos/$repo/issues/$pr/labels" -f "labels[]=$label" >/dev/null
printf 'ship-pr: added the "%s" label; waiting for the merge workflow (up to %s s)\n' "$label" "$timeout"

waited=0
cleanup=
retried=${SHIP_PR_NO_RETRY:+1}
while :; do
  sleep "$poll"
  waited=$((waited + poll))
  if [ "$(gh api "repos/$repo/pulls/$pr" --jq .merged)" = true ]; then
    test_summary
    printf 'ship-pr: MERGED pull request %s\n' "$pr"
    exit 0
  fi
  answer=$(gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" | jq -r --argjson after "$last_comment" \
    '[.[][] | select(.id > $after and (.user.login // "") == "github-actions[bot]")
      | select((.body // "") | startswith("Not merged:") or startswith("Merged, but"))][-1].body // ""')
  if [ -n "$answer" ]; then
    # "Merged, but the clean-up failed" comes once GitHub reports the merge, so the next check sees it merged.
    case "$answer" in "Merged, but"*) [ -n "$cleanup" ] || printf '%s\n' "$answer"; cleanup=$answer; continue ;; esac
    test_summary
    printf '%s\n' "$answer"
    if [ -z "$retried" ] && printf '%s\n' "$answer" | grep -Eqi 'refused the squash merge|behind|rebase it'; then
      retried=1
      branch=$(printf '%s\n' "$pr_json" | jq -r .head.ref)
      if [ "$(git branch --show-current 2>/dev/null)" = "$branch" ] && [ -z "$(git status --short)" ]; then
        update=
        how=rebasing
        case "$branch" in claude/*) update=--merge-main; how='merging main in' ;; esac
        printf 'ship-pr: main moved; %s once with tools/open-pr.sh and trying again\n' "$how"
        before=$(git rev-parse HEAD)
        if sh "$(dirname "$0")/open-pr.sh" --confirm --repo "$repo" $update >/dev/null; then
          pr_json=$(gh api "repos/$repo/pulls/$pr")
          last_comment=$(gh api --paginate --slurp "repos/$repo/issues/$pr/comments?per_page=100" | jq '[.[][].id] | max // 0')
          gh api "repos/$repo/issues/$pr/labels" -f "labels[]=$label" >/dev/null || fail "could not add the label again after the rebase"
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
    fail "NOT MERGED: pull request $pr was refused; fix the reason above and run ship-pr again" 1
  fi
  [ "$waited" -lt "$timeout" ] ||
    fail "NOT MERGED: no answer from the merge workflow within $timeout s; see https://github.com/$repo/actions/workflows/merge.yml" 1
done
