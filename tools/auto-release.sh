#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Release main without a person, and go back when a release is bad. The "Release" and "Go back a version" workflows run it.

Usage:
  tools/auto-release.sh pick [SHA]                 print the commit to release, or nothing
  tools/auto-release.sh publish [SHA] --confirm    publish that commit with its notes; prints the tag
  tools/auto-release.sh deploy TAG --confirm       deploy a published release and wait until it is live
  tools/auto-release.sh rollback [TAG] --confirm   pause automatic releases and deploy TAG (default: the version before the newest)

SHA is a commit that passed "Check main" (default: the newest one that did). A commit is released only when it is on main, newer
than the published release, and changes something players get: docs, tools and tests alone make no release.
When a release does not go live, deploy pauses automatic releases and files an urgent issue.
Automatic releases are on while the "Release" workflow is enabled in the Actions tab.
Needs GITHUB_REPOSITORY and a checkout of main with its full history.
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
  pick|publish|deploy|rollback) shift ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac
target=
confirm=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm) confirm=true ;;
    -*) fail "unknown option: $1" ;;
    *) [ -z "$target" ] || fail "one commit or tag only"; target=$1 ;;
  esac
  shift
done
[ "$command" = pick ] || [ "$confirm" = true ] || fail "$command requires --confirm"
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}

published_tags() {
  releases=$(github_retry 'read the releases' gh api "repos/$repo/releases?per_page=100") || return 1
  printf '%s\n' "$releases" | jq -r '
    [.[] | select(.draft == false and .prerelease == false) | select(.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))] |
    sort_by(.tag_name[1:] | split(".") | map(tonumber)) | reverse | .[].tag_name'
}

pick() {
  sha=$target
  if [ -z "$sha" ]; then
    sha=$(github_retry 'read the last passing check of main' gh api \
      "repos/$repo/actions/workflows/main-check.yml/runs?branch=main&status=success&per_page=1" --jq '.workflow_runs[0].head_sha // empty') || return 1
    [ -n "$sha" ] || { echo 'auto-release: no commit has passed Check main' >&2; return 0; }
  fi
  tags=$(published_tags) || return 1
  live=$(printf '%s\n' "$tags" | head -n 1)
  [ -n "$live" ] || fail 'no published release found'
  github_retry 'fetch main and the published tag' git fetch -q origin main "refs/tags/$live:refs/tags/$live" >&2 || return 1
  git merge-base --is-ancestor "$sha" origin/main || fail "$sha is not on main"
  live_sha=$(git rev-parse "$live^{commit}") || return 1
  if [ "$live_sha" = "$sha" ] || ! git merge-base --is-ancestor "$live_sha" "$sha"; then
    echo "auto-release: $live already has $sha" >&2
    return 0
  fi
  changed=$(git diff --name-only "$live_sha" "$sha" -- game .github/workflows/deploy.yml ':(exclude)game/tests' ':(exclude,glob)game/**/*.md') || return 1
  [ -n "$changed" ] || { echo "auto-release: nothing players get has changed since $live" >&2; return 0; }
  printf '%s\n' "$sha"
}

# Someone may have pressed "Go back a version" since this run started.
stop_when_paused() {
  state=$(github_retry 'read whether releases are paused' gh api "repos/$repo/actions/workflows/auto-release.yml" --jq .state) || exit 1
  [ "$state" != active ] || return 0
  echo "auto-release: automatic releases are paused; not going on" >&2
  exit 0
}

publish() {
  stop_when_paused
  sha=$(pick) || return 1
  [ -n "$sha" ] || return 0
  RELEASE_SHA=$sha sh "$here/update-draft-release.sh" >&2 || return 1
  draft=$(github_retry 'read the draft release' gh api "repos/$repo/releases?per_page=100") || return 1
  draft=$(printf '%s\n' "$draft" | jq -r --arg sha "$sha" \
    '[.[] | select(.draft and .target_commitish == $sha)] | sort_by(.created_at) | last // empty | "\(.id) \(.tag_name)"')
  [ -n "$draft" ] || fail "no draft release for $sha"
  github_retry "publish ${draft#* }" gh api -X PATCH "repos/$repo/releases/${draft%% *}" -F draft=false -f make_latest=true >/dev/null || return 1
  printf '%s\n' "${draft#* }"
}

deploy_runs() {
  gh api "repos/$repo/actions/workflows/deploy.yml/runs?event=workflow_dispatch&per_page=30" \
    --jq "[.workflow_runs[] | select(.head_branch == \"$1\")][0] // empty | \"\\(.id) \\(.status) \\(.conclusion)\""
}

# One attempt: start the deploy of $1 and wait for it. Prints what went wrong.
deploy_once() {
  before=$(github_retry 'read the deploys' deploy_runs "$1") || return 1
  # The release is published with the workflow token, which starts no workflow, so the deploy is started here.
  github_retry "start the deploy of $1" gh api -X POST "repos/$repo/actions/workflows/deploy.yml/dispatches" -f ref="$1" >/dev/null || return 1
  checks=${DEPLOY_CHECKS:-90}
  while [ "$checks" -gt 0 ]; do
    checks=$((checks - 1))
    sleep "${DEPLOY_PAUSE:-10}"
    run=$(github_retry 'read the deploys' deploy_runs "$1") || return 1
    [ -n "$run" ] && [ "${run%% *}" != "${before%% *}" ] || continue
    case "$run" in
      *' completed success') return 0 ;;
      *' completed '*) echo "auto-release: the deploy of $1 failed: https://github.com/$repo/actions/runs/${run%% *}" >&2; return 1 ;;
    esac
  done
  echo "auto-release: the deploy of $1 did not finish in time" >&2
  return 1
}

deploy() {
  deploy_once "$1" || { echo "auto-release: trying the deploy of $1 once more" >&2; deploy_once "$1"; }
}

pause() {
  github_retry 'pause automatic releases' gh api -X PUT "repos/$repo/actions/workflows/auto-release.yml/disable" >/dev/null
}

resume_url="https://github.com/$repo/actions/workflows/auto-release.yml"

case "$command" in
  pick) pick ;;
  publish) publish ;;
  deploy)
    [ -n "$target" ] || fail 'deploy needs a tag'
    stop_when_paused
    if deploy "$target"; then
      echo "auto-release: $target is live"
      exit 0
    fi
    paused='Automatic releases are paused.'
    pause || paused='Automatic releases could not be paused.'
    body=$(printf '## Problem\n\n%s was published but its deploy failed twice, so players may still have the version before it. %s\n\n[Deploy runs](https://github.com/%s/actions/workflows/deploy.yml)\n\n## Spec\n\n- **Goal:** the newest release is live and automatic releases are on.\n- Read the failed run and fix the cause on `main`, or run the Deploy workflow again on the tag %s if Cloudflare or GitHub was down.\n- Then turn automatic releases on with "Enable workflow" at %s\n' \
      "$target" "$paused" "$repo" "$target" "$resume_url")
    issue=$(gh api "repos/$repo/issues" -f title="Release $target did not go live" -f body="$body" --jq .number) ||
      fail "$target did not go live, and the issue about it could not be filed"
    GH_REPO=$repo bash "$here/set_priority.sh" --confirm "$issue" urgent ||
      echo "auto-release: could not set the priority of issue #$issue" >&2
    fail "$target did not go live; filed issue #$issue"
    ;;
  rollback)
    tags=$(published_tags) || exit 1
    [ -n "$target" ] || target=$(printf '%s\n' "$tags" | sed -n 2p)
    [ -n "$target" ] && printf '%s\n' "$tags" | grep -Fxq -- "$target" || fail "${target:-the version before the newest} is not a published release"
    paused=true
    pause || paused=false
    deploy "$target" || fail "$target did not go live"
    [ "$paused" = true ] || fail "$target is live, but automatic releases are still on: press Disable workflow at $resume_url"
    echo "auto-release: $target is live and automatic releases are paused. Turn them on with Enable workflow at $resume_url"
    ;;
esac
