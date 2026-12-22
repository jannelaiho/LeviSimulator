#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Finish a run of the "Merge when ready" workflow: start what follows a merge, or say on the pull request what went wrong.

Usage:
  tools/merge-followup.sh PR --repo OWNER/REPO --rc RC --log FILE --run-url URL --confirm

RC is the exit code of tools/merge-ready-pr.sh (0 merged, 3 refused, anything else an error; empty when it never finished) and
FILE its output. After a merge it starts the draft release, preview and main check workflows, since a push made with the
workflow token starts none. Without one it takes the "ready to merge" label off. After a failure it posts one comment that
tools/ship-pr.sh waits for: "Not merged: ...", "Merged, but ..." or, when GitHub stays down, "Merge state unknown: ...".
When the label was put on again after this run started, a newer run is at work: its label stays and this run posts nothing.
Exit codes: 0 done, 2 something could not be done (the output names it).
EOF
}

fail() {
  printf 'merge-followup: %s\n' "$*" >&2
  exit 2
}

GH_LIST_WHO=merge-followup
. "$(dirname "$0")/gh-list.sh"

pr=
repo=
rc=
log=
run_url=
confirm=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo|--rc|--log|--run-url)
      [ "$#" -ge 2 ] || fail "$1 requires a value"
      case "$1" in --repo) repo=$2 ;; --rc) rc=$2 ;; --log) log=$2 ;; --run-url) run_url=$2 ;; esac
      shift 2
      ;;
    --confirm) confirm=true; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) fail "unknown option: $1" ;;
    *) [ -z "$pr" ] || fail "only one pull request at a time"; pr=$1; shift ;;
  esac
done
[ "$confirm" = true ] || fail "starting workflows and commenting requires --confirm"
case "$pr" in ''|*[!0-9]*) fail "a pull request number is required" ;; esac
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac

failed=false
if [ "$rc" = 0 ]; then
  merged=true
else
  # merge-pr.sh can fail after the merge, while it waits for GitHub or deletes the branch: main has moved then.
  merged=$(github_retry 'read whether it merged' gh api "repos/$repo/pulls/$pr" --jq .merged) || {
    [ $? = 75 ] && why='GitHub was down' || why='GitHub refused to say'
    merged=unknown
  }
fi

if [ "$merged" != false ]; then
  # An extra start is harmless: each of these works on the newest main and lets one run at a time through.
  for workflow in draft-release.yml preview.yml main-check.yml; do
    github_retry "start $workflow" gh workflow run "$workflow" --repo "$repo" --ref main || failed=true
  done
fi
# relabelled: whether someone put the label on again since this run started. When GitHub does not say, the label comes off as usual.
relabelled() {
  run_id=$(printf '%s\n' "$run_url" | sed -n 's|.*/actions/runs/\([0-9][0-9]*\)$|\1|p')
  [ -n "$run_id" ] || return 1
  run_started=$(github_retry 'read when this run started' gh api "repos/$repo/actions/runs/$run_id" --jq '.run_started_at // .created_at') || return 1
  label_events=$(gh_list "repos/$repo/issues/$pr/events?per_page=100") || return 1
  printf '%s\n' "$label_events" | jq -e --arg started "$run_started" \
    'any(.[][]; .event == "labeled" and .label.name == "ready to merge" and .created_at > $started)' >/dev/null
}
if [ "$merged" = false ] && relabelled; then
  printf 'merge-followup: the label was put on again after this run started, so the newer run answers; nothing taken off or posted\n'
  exit 0
fi
if [ "$merged" != true ]; then
  label_error=$(github_retry 'take the label off' gh api -X DELETE "repos/$repo/issues/$pr/labels/ready%20to%20merge" 2>&1 >/dev/null) ||
    case "$label_error" in
      *'HTTP 404'*) ;;
      *) printf '%s\n' "$label_error" >&2; failed=true ;;
    esac
fi

if [ "$rc" != 0 ]; then
  # merge-ready lists every unmet requirement at once, as a "- " line after its heading.
  reason=
  if [ -f "$log" ]; then
    reason=$(sed -n '/^merge-ready: not merged; unmet requirements:/,$p' "$log")
    [ -n "$reason" ] || reason=$(grep -E '^merge(-ready|-pr)?: ' "$log" | tail -n 1) || reason=
  fi
  [ -n "$reason" ] || reason='the merge step did not finish'
  case "$merged" in
    true)
      body=$(printf 'Merged, but the clean-up after it failed: %s\n\nCheck the branch and the [run log](%s).' "$reason" "$run_url") ;;
    unknown)
      body=$(printf 'Merge state unknown: %s, so this run cannot say whether the pull request merged: %s\n\nIf it is still open, add the label again. [Run log](%s)' "$why" "$reason" "$run_url") ;;
    *)
      body=$(printf 'Not merged: %s\n\nFix everything listed, then add the label again. The label has already been removed, so there is nothing to remove first (removing it gives a 404). [Run log](%s)' "$reason" "$run_url") ;;
  esac
  # One attempt, for github_retry. A repeat posted late would read as the answer to the next run, so look for the first one.
  post_answer() {
    if [ "$GITHUB_TRY" -gt 1 ]; then
      posted=$(gh_list_once "repos/$repo/issues/$pr/comments?per_page=100") || return 1
      ! printf '%s\n' "$posted" | jq -e --arg b "$body" 'any(.[][]; ((.body // "") | gsub("\r"; "")) == $b)' >/dev/null || return 0
    fi
    gh api "repos/$repo/issues/$pr/comments" -f body="$body" >/dev/null
  }
  github_retry 'comment on the pull request' post_answer || failed=true
fi
[ "$failed" = false ] || fail "not everything after the merge step was done (see above)"
