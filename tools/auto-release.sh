#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Release main without a person, and go back when a release is bad. The "Check main", "Release" and "Go back a version"
workflows run it.

Usage:
  tools/auto-release.sh start SHA --confirm        start the Release workflow for a commit, unless releases are paused
  tools/auto-release.sh pick [SHA]                 print the commit to release, or nothing
  tools/auto-release.sh publish [SHA] --confirm    publish that commit with its notes
  tools/auto-release.sh deploy --confirm           make sure the newest published release is live; wait for it and look at its page
  tools/auto-release.sh report pass|fail --confirm file one urgent issue that a release failed (RUN_URL), or close it
  tools/auto-release.sh rollback [TAG] --confirm   pause automatic releases and deploy TAG (default: the version before the live one)

SHA is a commit that passed "Check main" (default: the newest one that did). A commit is released only when it is on main, newer
than the published release, and changes something players get: docs, tools and tests alone make no release.
A deploy that fails twice, or whose page is broken twice (no server, or a script or style of the page missing), pauses automatic releases. They are on while the "Release" workflow is enabled in the Actions tab.
Needs GITHUB_REPOSITORY; pick and publish need a checkout of main with its full history.
EOF
}

GH_LIST_WHO=auto-release
here=$(dirname "$0")
. "$here/gh-list.sh"

fail() {
  printf 'auto-release: %s\n' "$*" >&2
  exit 1
}

command=${1:-}
case "$command" in
  start|pick|publish|deploy|report|rollback) shift ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac
target=
confirm=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm) confirm=true ;;
    -*) fail "unknown option: $1" ;;
    *) [ -z "$target" ] || fail "one value only"; target=$1 ;;
  esac
  shift
done
[ "$command" = pick ] || [ "$confirm" = true ] || fail "$command requires --confirm"
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}
workflows="repos/$repo/actions/workflows"
release_page="https://github.com/$repo/actions/workflows/auto-release.yml"
live_url=${LIVE_URL:-https://levi-simulator.rotsi.workers.dev}
rollback_page="https://github.com/$repo/actions/workflows/rollback.yml"

published_tags() {
  releases=$(github_retry 'read the releases' gh api "repos/$repo/releases?per_page=100") || return 1
  printf '%s\n' "$releases" | jq -r '
    [.[] | select(.draft == false and .prerelease == false) | select(.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))] |
    sort_by(.tag_name[1:] | split(".") | map(tonumber)) | reverse | .[].tag_name'
}

newest_published() {
  tags=$(published_tags) || return 1
  [ -n "$tags" ] || { echo 'auto-release: no published release found' >&2; return 1; }
  printf '%s\n' "$tags" | head -n 1
}

# Prints true or false; a state that cannot be read is an error, never "not paused".
paused() {
  state=$(github_retry 'read whether releases are paused' gh api "$workflows/auto-release.yml" --jq .state) || return 1
  case "$state" in
    active) echo false ;;
    disabled_*) echo true ;;
    *) echo "auto-release: unknown state of the Release workflow: $state" >&2; return 1 ;;
  esac
}

# Someone may have pressed "Go back a version" since this run started.
stop_when_paused() {
  is_paused=$(paused) || exit 1
  [ "$is_paused" = true ] || return 0
  echo "auto-release: automatic releases are paused; not going on. Turn them on at $release_page" >&2
  exit 0
}

pause() {
  github_retry 'pause automatic releases' gh api -X PUT "$workflows/auto-release.yml/disable" >/dev/null
}

# The conclusion of the check job of "Check main" on commit $1. The run as a whole may still be going, or have failed to start
# the release, and a second one may have been started for the same commit.
check_result() {
  github_retry 'read the check of the commit' gh api "repos/$repo/commits/$1/check-runs?check_name=check&filter=latest" \
    --jq '[.check_runs[] | select(.app.slug == "github-actions") | .conclusion] | if index("failure") then "failure" elif index("success") then "success" else .[0] // empty end'
}

pick() {
  sha=$target
  if [ -z "$sha" ]; then
    checked=$(github_retry 'read the checks of main' gh api "$workflows/main-check.yml/runs?branch=main&per_page=20" \
      --jq '.workflow_runs[].head_sha') || return 1
    for commit in $checked; do
      passed=$(check_result "$commit") || return 1
      [ "$passed" != success ] || { sha=$commit; break; }
    done
    [ -n "$sha" ] || { echo 'auto-release: no commit has passed Check main lately' >&2; return 0; }
  else
    passed=$(check_result "$sha") || return 1
    [ "$passed" = success ] || fail "$sha has not passed Check main"
  fi
  published=$(newest_published) || return 1
  github_retry 'fetch main and the published tag' git fetch -q origin main "refs/tags/$published:refs/tags/$published" >&2 || return 1
  git merge-base --is-ancestor "$sha" origin/main || fail "$sha is not on main"
  published_sha=$(git rev-parse "$published^{commit}") || return 1
  if git merge-base --is-ancestor "$sha" "$published_sha"; then
    echo "auto-release: $published already has $sha" >&2
    return 0
  fi
  git merge-base --is-ancestor "$published_sha" "$sha" || fail "$published is not on main, so nothing can follow it by itself"
  # places/ holds the village's data and texts, which the game and the Worker are built with.
  changed=$(git diff --name-only "$published_sha" "$sha" -- game places .github/workflows/deploy.yml \
    ':(exclude)game/tests' ':(exclude,glob)game/**/*.md' ':(exclude,glob)places/**/*.md') || return 1
  [ -n "$changed" ] || { echo "auto-release: nothing players get has changed since $published" >&2; return 0; }
  printf '%s\n' "$sha"
}

publish() {
  sha=$(pick) || return 1
  [ -n "$sha" ] || return 0
  RELEASE_SHA=$sha sh "$here/update-draft-release.sh" >&2 || return 1
  draft=$(github_retry 'read the draft release' gh api "repos/$repo/releases?per_page=100") || return 1
  draft=$(printf '%s\n' "$draft" | jq -r --arg sha "$sha" \
    '[.[] | select(.draft and .target_commitish == $sha)] | sort_by(.created_at) | last // empty | "\(.id) \(.tag_name)"')
  [ -n "$draft" ] || fail "no draft release for $sha"
  github_retry "publish ${draft#* }" gh api -X PATCH "repos/$repo/releases/${draft%% *}" -F draft=false -f make_latest=true >/dev/null || return 1
  echo "auto-release: published ${draft#* } from $sha"
}

# The newest deploy of tag $1, whoever started it: "ID STATUS CONCLUSION".
deploy_run() {
  gh api "$workflows/deploy.yml/runs?branch=$1&per_page=10" \
    --jq "[.workflow_runs[] | select(.head_branch == \"$1\")][0] // empty | \"\(.id) \(.status) \(.conclusion)\""
}

# The tag players have: a deploy whose health check failed has put its version live all the same, one whose build failed has not.
live_tag() {
  recent=$(github_retry 'read the deploys' gh api "$workflows/deploy.yml/runs?per_page=20" \
    --jq '.workflow_runs[] | select(.status == "completed") | "\(.id) \(.head_branch)"') || return 1
  printf '%s\n' "$recent" | while read -r run tag; do
    [ -n "$run" ] || continue
    step=$(github_retry 'read the steps of a deploy' gh api "repos/$repo/actions/runs/$run/jobs" \
      --jq '[.jobs[].steps[] | select(.name == "Deploy").conclusion][0] // empty') || return 1
    [ "$step" != success ] || { printf '%s\n' "$tag"; return 0; }
  done
}

# One attempt: start a deploy of tag $1, or join the one that is going, and wait for it.
deploy_once() {
  before=$(github_retry 'read the deploys' deploy_run "$1") || return 1
  case "$before" in
    ''|*' completed '*)
      # The release is published with the workflow token, which starts no workflow, so the deploy is started here.
      github_retry "start the deploy of $1" gh api -X POST "$workflows/deploy.yml/dispatches" -f ref="$1" >/dev/null || return 1
      ;;
    *) before= ;;
  esac
  checks=${DEPLOY_CHECKS:-90}
  while [ "$checks" -gt 0 ]; do
    checks=$((checks - 1))
    sleep "${DEPLOY_PAUSE:-10}"
    run=$(github_retry 'read the deploys' deploy_run "$1") || return 1
    [ -n "$run" ] && [ "${run%% *}" != "${before%% *}" ] || continue
    case "$run" in
      *' completed success') return 0 ;;
      *' completed '*) echo "auto-release: the deploy of $1 did not succeed: https://github.com/$repo/actions/runs/${run%% *}" >&2; return 1 ;;
    esac
  done
  echo "auto-release: the deploy of $1 did not finish in time" >&2
  return 1
}

# Prints what is wrong with the page players get, or nothing. $1 is the release it should be, $2 a folder for its files. The settings
# screen names the release ("Version v1.0.99"), in one of the scripts that the page loads at once.
page_fault() {
  page=$(curl -fsS --max-time 20 "$live_url/" 2>"$2/error") || { echo "$live_url does not answer ($(cat "$2/error"))"; return 0; }
  files=$(printf '%s\n' "$page" | grep -oE '(src|href)="/assets/[^"]+"' | cut -d'"' -f2 | sort -u) || true
  printf '%s\n' "$files" | grep -q '\.js$' || { echo 'the page asks for no script'; return 0; }
  : >"$2/scripts"
  for file in $files; do
    type=$(curl -fsS --max-time 60 -o "$2/file" -w '%{content_type}' "$live_url$file" 2>"$2/error") ||
      { echo "$file did not arrive ($(cat "$2/error"))"; return 0; }
    case "$file $type" in
      *.js' '*javascript*) cat "$2/file" >>"$2/scripts" || { echo "$file could not be read"; return 0; } ;;
      *.css' 'text/css*) ;;
      *.js' '*|*.css' '*) echo "$file came as ${type:-nothing}"; return 0 ;;
    esac
  done
  named=$(grep -aoE 'Version v[0-9]+\.[0-9]+\.[0-9]+' "$2/scripts" | head -n 1) || true
  named=${named#Version }
  [ -n "$named" ] || echo "auto-release: the live page does not say which release it is; it was not compared with $1" >&2
  [ -z "$named" ] || [ "$named" = "$1" ] || { echo "the page is still that of $named"; return 0; }
  health=$(curl -fsS --max-time 20 "$live_url/api/health" 2>"$2/error") || { echo "the server does not answer ($(cat "$2/error"))"; return 0; }
  [ "$health" = ok ] || echo 'the server gives a wrong answer'
}

# A new version takes a moment to reach every Cloudflare location, so a fault counts only when it stays.
page_works() {
  checks=${PAGE_CHECKS:-6}
  looked=$(mktemp -d "${TMPDIR:-/tmp}/live-page.XXXXXX") || return 1
  while :; do
    fault=$(page_fault "$1" "$looked") || fault='it could not be looked at'
    checks=$((checks - 1))
    [ -n "$fault" ] && [ "$checks" -gt 0 ] || break
    sleep "${PAGE_PAUSE:-15}"
  done
  rm -rf "$looked"
  [ -n "$fault" ] || return 0
  echo "auto-release: the live page of $1 is broken: $fault" >&2
  return 1
}

# While releases are on, the newest one is live: this makes up for a run that died between publishing and deploying, and brings
# the newest version back when releases are turned on again after going back.
deploy_newest() {
  for attempt in 1 2; do
    stop_when_paused
    tag=$(newest_published) || return 1
    live=$(live_tag) || return 1
    last=$(github_retry 'read the deploys' deploy_run "$tag") || return 1
    if [ "$attempt" = 1 ] && [ "$live" = "$tag" ] && [ "${last#* }" = 'completed success' ] && page_works "$tag"; then
      echo "auto-release: $tag is live already"
      return 0
    fi
    # Looking at the page takes a while, and "Go back a version" may have been pressed meanwhile.
    stop_when_paused
    if deploy_once "$tag" && page_works "$tag"; then
      echo "auto-release: $tag is live"
      return 0
    fi
  done
  stop_when_paused
  pause || echo "auto-release: automatic releases are still on" >&2
  fail "$tag is not live and working"
}

storage_steps() {
  gh api -H 'Accept: application/vnd.github.raw+json' "repos/$repo/contents/game/wrangler.jsonc?ref=$1" |
    sed -n 's/.*{ *"tag": *"\([^"]*\)".*/\1/p'
}

# Cloudflare refuses a version that does not know the newest storage step (a Durable Object migration) of the live one, $1. What
# cannot be read does not stop somebody who has to go back, and is asked for only once.
storage_allows() {
  newest=
  [ -z "$1" ] || newest=$(storage_steps "$1" | tail -n 1)
  steps=$(storage_steps "$2")
  [ -n "$newest" ] && [ -n "$steps" ] ||
    { echo "auto-release: could not tell whether the server's storage allows $2; going on, and Cloudflare refuses it if not" >&2; return 0; }
  printf '%s\n' "$steps" | grep -Fxq -- "$newest"
}

rollback() {
  tags=$(published_tags) || return 1
  if [ -n "$target" ]; then
    live=$(GH_RETRY_SECONDS=0 live_tag) || live=
  else
    live=$(live_tag) || return 1
    target=$(printf '%s\n' "$tags" | grep -Fx -A1 -- "$live" | sed -n 2p)
    [ -n "$target" ] || fail "cannot tell which version was before ${live:-the live one}; name a version"
  fi
  printf '%s\n' "$tags" | grep -Fxq -- "$target" || fail "$target is not a published release"
  storage_allows "$live" "$target" ||
    fail "$target is from before a change of the server's storage that $live has, so Cloudflare would refuse it. Nothing was changed: name a newer version, or revert the fault on main"
  state='automatic releases are paused'
  pause || state="automatic releases are still ON: press Disable workflow at $release_page"
  deploy_once "$target" || deploy_once "$target" || fail "$target did not deploy cleanly; $state"
  page_works "$target" || fail "$target was deployed, but its page does not work; $state"
  echo "auto-release: $target is live and $state. Turn them on with Enable workflow at $release_page once the fix has passed Check main"
  case "$state" in *' ON'*) return 1 ;; esac
}

marker='<!-- release report -->'
open_reports() {
  reports=$(gh_list_once "repos/$repo/issues?state=open&per_page=100") || return 1
  printf '%s\n' "$reports" | jq -r --arg m "$marker" \
    '.[][] | select(.pull_request == null and .user.login == "github-actions[bot]") | select((.body // "") | startswith($m)) | .number'
}

file_report() {
  if [ "$GITHUB_TRY" -gt 1 ]; then
    filed=$(open_reports) || return 1
    [ -z "$filed" ] || { printf '%s\n' "$filed"; return 0; }
  fi
  gh api "repos/$repo/issues" -f title='A release failed' -f body="$1" --jq .number
}

report() {
  known=$(github_retry 'read the open issues' open_reports) || return 1
  if [ "$target" = pass ]; then
    [ -n "$known" ] || return 0
    # A run that stopped because releases are paused released nothing.
    is_paused=$(paused) || return 1
    [ "$is_paused" = false ] || { echo "auto-release: releases are paused; issue #$known stays open"; return 0; }
    for issue in $known; do
      github_retry "close issue #$issue" gh api -X PATCH "repos/$repo/issues/$issue" -f state=closed -f state_reason=completed >/dev/null || return 1
      echo "auto-release: releases work again; closed issue #$issue"
    done
    return 0
  fi
  [ -z "$known" ] || { echo "auto-release: issue #$known is already open"; return 0; }
  is_paused=$(paused) || is_paused=unknown
  case "$is_paused" in
    true) now="Automatic releases are paused, so nothing goes live until someone presses \"Enable workflow\" at $release_page" ;;
    false) now='Automatic releases are still on: the next merge tries again.' ;;
    *) now="Whether automatic releases are paused could not be read; see $release_page" ;;
  esac
  body=$(printf '%s\n## Problem\n\nA release of `main` failed: [run log](%s). Players may have the old version, or a new one that is broken or does not answer; the end of the log says which.\n\n%s\n\n## Spec\n\n- **Goal:** the newest release is live and automatic releases are on.\n- If the game is down, [go back a version](%s).\n- Read the log, fix the cause on `main` and wait for `Check main`, then enable the Release workflow if it is paused and run it once.\n- This issue closes itself after a release that works.' \
    "$marker" "${RUN_URL:-not known}" "$now" "$rollback_page")
  issue=$(github_retry 'file the issue' file_report "$body") || return 1
  echo "auto-release: filed issue #$issue"
  GH_REPO=$repo bash "$here/set_priority.sh" --confirm "$issue" urgent ||
    echo "auto-release: could not set the priority of issue #$issue" >&2
}

case "$command" in
  start)
    [ -n "$target" ] || fail 'start needs a commit'
    stop_when_paused
    github_retry 'start the release' gh api -X POST "$workflows/auto-release.yml/dispatches" -f ref=main -f "inputs[sha]=$target" >/dev/null
    ;;
  pick) pick ;;
  publish) stop_when_paused; publish ;;
  deploy) [ -z "$target" ] || fail 'deploy takes no tag'; deploy_newest ;;
  report)
    case "$target" in pass|fail) ;; *) fail 'report needs pass or fail' ;; esac
    report
    ;;
  rollback) rollback ;;
esac
