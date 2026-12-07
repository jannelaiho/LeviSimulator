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
expect_no_confirmation tools/create_issue.sh --type Task --title task
expect_no_confirmation tools/open-pr.sh --title title --body-file body.md
expect_no_confirmation tools/review-pr.sh post 1 --review-file review.json
expect_no_confirmation tools/merge-pr.sh 1 --worktree wt --reviewed-sha abc --batch-e2e-passed

printf '%s\n' "PASS write workflows require explicit confirmation"
