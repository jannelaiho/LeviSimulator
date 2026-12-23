#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Tell people when main breaks, with one issue that closes itself when main passes again.

Usage:
  tools/main-check-report.sh pass|fail|unchecked --repo OWNER/REPO --sha SHA --run-url URL [--lines TEXT] --confirm

The "Check main" workflow runs it after the checks. fail files one urgent bug that names the failing checks (TEXT, the failure
lines of tools/check.sh) and the merges since main last passed; while that issue is open it files no other. pass closes it.
unchecked files one urgent issue that main was not checked or not released, because downloads kept failing; pass and fail close it.
EOF
}

fail() {
  printf 'main-check: %s\n' "$*" >&2
  exit 2
}

GH_LIST_WHO=main-check
. "$(dirname "$0")/gh-list.sh"

result=${1:-}
case "$result" in
  pass|fail|unchecked) shift ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac
repo=
sha=
run_url=
lines=
confirm=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo|--sha|--run-url|--lines)
      [ "$#" -ge 2 ] || fail "$1 requires a value"
      case "$1" in --repo) repo=$2 ;; --sha) sha=$2 ;; --run-url) run_url=$2 ;; --lines) lines=$2 ;; esac
      shift 2
      ;;
    --confirm) confirm=true; shift ;;
    *) fail "unknown option: $1" ;;
  esac
done
[ "$confirm" = true ] || fail "filing or closing an issue requires --confirm"
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
[ -n "$sha" ] || fail "--sha is required"

broken_marker='<!-- main check -->'
unchecked_marker='<!-- main not checked -->'
marker=$broken_marker
[ "$result" != unchecked ] || marker=$unchecked_marker
open_reports() {
  reports=$(gh_list_once "repos/$repo/issues?state=open&per_page=100") || return 1
  printf '%s\n' "$reports" | jq -r --arg m "$1" \
    '.[][] | select(.pull_request == null and .user.login == "github-actions[bot]") | select((.body // "") | startswith($m)) | .number'
}
known=$(github_retry 'read the open issues' open_reports "$marker") || exit 2

close_reports() {
  for issue in $1; do
    github_retry "comment on issue #$issue" gh api "repos/$repo/issues/$issue/comments" -f body="$2" >/dev/null || true
    github_retry "close issue #$issue" gh api -X PATCH "repos/$repo/issues/$issue" -f state=closed -f state_reason=completed >/dev/null || return 1
    printf 'main-check: %s Closed issue #%s\n' "$2" "$issue"
  done
}

unclosed=
if [ "$result" != unchecked ]; then
  unchecked=$(github_retry 'read the open issues' open_reports "$unchecked_marker") &&
    close_reports "$unchecked" "main was checked again at $sha: $result." || unclosed=true
fi
if [ "$result" = pass ]; then
  close_reports "$known" "main passes again at $sha." || exit 2
  [ -z "$unclosed" ] || exit 2
  exit 0
fi

if [ -n "$known" ]; then
  printf 'main-check: main is still %s; issue #%s is already open\n' "$([ "$result" = fail ] && echo broken || echo unchecked)" "$(printf '%s' "$known" | tr '\n' ' ')"
  [ -z "$unclosed" ] || exit 2
  exit 0
fi

[ -n "$lines" ] || lines='No failure line was found; see the run log.'
# The merges that could have broken it: everything since the last commit this check passed on.
good=$(github_retry 'read the last passing run' gh api "repos/$repo/actions/workflows/main-check.yml/runs?branch=main&status=success&per_page=1" \
  --jq '.workflow_runs[0].head_sha // empty') || good=
merges="- the newest commit is $sha; the last passing one is not known"
if [ "$good" = "$sha" ]; then
  merges="- none: this same commit $sha passed before, so the check may be flaky"
elif [ -n "$good" ]; then
  merges=$(github_retry 'read the merges since then' gh api "repos/$repo/compare/$good...$sha" \
    --jq '.commits | reverse | .[:20][] | "- " + (.commit.message | split("\n")[0])') ||
    merges="- $sha fails and $good passed; the merges between them could not be read"
fi

title="main is broken: $(printf '%s\n' "$lines" | sed -n 's/^UNIT FAILED: *//p; s/^TOOLS TEST FAILED: *//p; s/^check\.sh: failed: *//p; s/^main-check: *//p' | head -n 1 | cut -c1-80)"
[ "$title" != 'main is broken: ' ] || title='main is broken'
body=$(printf '%s\n## Problem\n\nThe checks fail on `main`, so every branch that merges `main` in fails too.\n\n```\n%s\n```\n\n[Run log](%s)\n\nMerged since `main` last passed, newest first:\n\n%s\n\n## Spec\n\n- **Goal:** `sh tools/check.sh` passes on `main` again.\n- Two merges that each passed alone can fail together. Fix forward, or revert the merge that broke it.\n- This issue closes itself when `main` passes.' \
  "$marker" "$lines" "$run_url" "$merges")
if [ "$result" = unchecked ]; then
  title='main was not checked'
  body=$(printf '%s\n## Problem\n\nThe check of `main` was tried several times, and each time a download or a machine failed before it could say whether `main` works, or before it could start the release. Nothing new goes live until a check ends.\n\n[Run log](%s)\n\nMerged since `main` last passed, newest first:\n\n%s\n\n## Spec\n\n- **Goal:** `main` is checked and released again.\n- Read in the log what could not be downloaded. If it works again, start the check: `gh workflow run main-check.yml --ref main`.\n- This issue closes itself when a check of `main` ends.' \
    "$marker" "$run_url" "$merges")
fi

# One attempt, for github_retry: an attempt whose answer was lost may have filed the issue.
file_report() {
  if [ "$GITHUB_TRY" -gt 1 ]; then
    filed=$(open_reports "$marker") || return 1
    [ -z "$filed" ] || { printf '%s\n' "$filed"; return 0; }
  fi
  gh api "repos/$repo/issues" -f title="$title" -f type=Bug -f body="$body" --jq .number 2>"$refused" && return 0
  # The workflow token may not be allowed to set a type; an issue without one still tells people.
  grep -Eq 'HTTP (403|422)' "$refused" || { cat "$refused" >&2; return 1; }
  gh api "repos/$repo/issues" -f title="$title" -f body="$body" --jq .number
}
refused=$(mktemp)
trap 'rm -f "$refused"' EXIT
issue=$(github_retry 'file the issue' file_report) || exit 2
printf 'main-check: filed issue #%s\n' "$issue"
GH_REPO=$repo bash "$(dirname "$0")/set_priority.sh" --confirm "$issue" urgent ||
  printf 'main-check: could not set the priority of issue #%s\n' "$issue" >&2
[ -z "$unclosed" ] || exit 2
