#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Push the current clean branch and open a pull request using a prepared body.

Usage:
  tools/open-pr.sh --confirm --title TITLE --body-file PATH [--base main]

Keep the prepared body file outside the repository so the worktree remains clean.
EOF
}

fail() {
  printf 'open-pr: %s\n' "$*" >&2
  exit 2
}

confirm=false
title=
body_file=
base=main
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm)
      confirm=true
      shift
      ;;
    --title)
      [ "$#" -ge 2 ] || fail "--title requires a value"
      title=$2
      shift 2
      ;;
    --body-file)
      [ "$#" -ge 2 ] || fail "--body-file requires a path"
      body_file=$2
      shift 2
      ;;
    --base)
      [ "$#" -ge 2 ] || fail "--base requires a branch"
      base=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      fail "unknown option: $1"
      ;;
  esac
done

[ "$confirm" = true ] || fail "pushing and opening a pull request requires --confirm"
[ -n "$title" ] || fail "--title is required"
[ -n "$body_file" ] || fail "--body-file is required"
if [ "${body_file#/}" = "$body_file" ]; then
  body_file="$PWD/$body_file"
fi
[ -f "$body_file" ] || fail "body file not found: $body_file"

root=$(git rev-parse --show-toplevel)
branch=$(git -C "$root" branch --show-current)
[ -n "$branch" ] || fail "detached HEAD is not supported"
[ "$branch" != "$base" ] || fail "cannot open a pull request from the base branch"
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean"
git -C "$root" fetch origin
git -C "$root" merge-base --is-ancestor "origin/$base" HEAD || fail "rebase onto origin/$base before opening the pull request"
gh auth status >/dev/null

git -C "$root" push --set-upstream origin "$branch"
cd "$root"
gh pr create --base "$base" --head "$branch" --title "$title" --body-file "$body_file"
