#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

expect_no_confirmation() {
  local script=$1
  shift
  local status=0
  if (cd "$tmp" && "$repo_root/$script" "$@") >"$tmp/output" 2>&1; then
    printf 'FAIL %s accepted a write without --confirm\n' "$script" >&2
    exit 1
  else
    status=$?
  fi
  [[ $status -eq 2 ]] || {
    cat "$tmp/output" >&2
    printf 'FAIL %s returned %s instead of refusing before external operations\n' "$script" "$status" >&2
    exit 1
  }
  grep -Fq -- '--confirm' "$tmp/output"
}

expect_no_confirmation tools/pr-assets.sh feature branch screenshot.png
expect_no_confirmation tools/create_issue.sh --type Task --priority low --title task
expect_no_confirmation tools/set_priority.sh 1 low
expect_no_confirmation tools/open-pr.sh --repo owner/repo --issue 1 --title title --body-file body.md
expect_no_confirmation tools/update-pr.sh 1 --repo owner/repo --push
expect_no_confirmation tools/review-pr.sh post 1 --review-file review.json
expect_no_confirmation tools/merge-pr.sh 1 --worktree wt --reviewed-sha abc --checks-passed
expect_no_confirmation tools/merge-ready-pr.sh 1 --repo owner/repo

if (cd "$tmp" && "$repo_root/tools/merge-pr.sh" 1 --worktree wt --reviewed-sha abc \
  --e2e-passed --confirm) >"$tmp/output" 2>&1; then
  printf 'FAIL merge accepted the old E2E-only attestation\n' >&2
  exit 1
fi
grep -Fq -- 'unknown option: --e2e-passed' "$tmp/output"

expect_issue_required() {
  local script=$1
  shift
  local status=0
  if (cd "$tmp" && "$repo_root/$script" "$@") >"$tmp/output" 2>&1; then
    printf 'FAIL %s accepted a PR operation without an issue\n' "$script" >&2
    exit 1
  else
    status=$?
  fi
  [[ $status -eq 2 ]] || {
    cat "$tmp/output" >&2
    printf 'FAIL %s returned %s while checking its issue requirement\n' "$script" "$status" >&2
    exit 1
  }
  grep -Fq -- '--issue' "$tmp/output"
}

expect_issue_required tools/open-pr.sh --confirm --repo owner/repo --title title --body-file body.md
expect_issue_required tools/update-pr.sh 1 --confirm --repo owner/repo --body-file body.md

if (cd "$repo_root/game" && ONLY=__no_such_test__ E2E_OUT="$tmp/e2e" sh tests/e2e/run.sh) >"$tmp/output" 2>&1; then
  printf 'FAIL an unmatched E2E selector passed\n' >&2
  exit 1
fi
grep -Fq 'SUITE FAILED: no tests match' "$tmp/output"

printf '%s\n' "PASS write workflows require explicit confirmation"
printf '%s\n' "PASS merge rejects the old E2E-only attestation"
printf '%s\n' "PASS pull request workflows require an issue"
printf '%s\n' "PASS unmatched E2E selectors fail"
