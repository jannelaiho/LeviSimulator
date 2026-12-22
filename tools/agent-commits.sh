#!/bin/sh
# Find, or clean, the commits on the current branch that credit an agent.
set -eu

usage() {
  cat <<'EOF2'
List or rewrite the commits on this branch that credit an agent.

Usage:
  tools/agent-commits.sh check BASE
  tools/agent-commits.sh fix BASE

Looks at the commits in BASE..HEAD, by the merge gate's rules (tools/merge-ready-pr.sh): an agent as author or
committer, a Co-authored-by or Claude-Session trailer, or a line that says "generated with".
check prints them and exits 1 when there are any. fix rewrites them in place: an agent's identity becomes this
checkout's user.name and user.email, and the lines are removed. Files, merges and other people's authorship stay as
they are. The branch before the rewrite is kept under refs/original/. fix does not push and never edits a subject: it
exits 1 and names the commit when a subject needs rewording by hand.
EOF2
}

fail() {
  printf 'agent-commits: %s\n' "$*" >&2
  exit 2
}

# Keep both patterns the same as in tools/merge-ready-pr.sh.
AGENT_IDS='[^ ]*@anthropic\.com|[0-9]+\+(claude|copilot(-swe-agent)?)(\[bot\])?@users\.noreply\.github\.com'
AGENT_LINES='^co-authored-by:|^claude-session:|generated with'
export AGENT_IDS AGENT_LINES

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  check|fix) ;;
  *) usage >&2; exit 2 ;;
esac
[ "$#" -eq 2 ] || { usage >&2; exit 2; }
root=$(git rev-parse --show-toplevel)
cd "$root"
base=$(git rev-parse --verify -q "$2^{commit}") || fail "unknown base commit: $2"

list() {
  commits=$(git rev-list "$base..HEAD") || fail "could not list the commits since $base"
  for c in $commits; do
    people=$(git log -1 --format='%ae%n%ce' "$c") || fail "could not read commit $c"
    message=$(git log -1 --format=%B "$c") || fail "could not read commit $c"
    if printf '%s\n' "$people" | grep -Eiqx "$AGENT_IDS"; then
      printf '%s: an agent is its author or committer\n' "$(git log -1 --format='%h %s' "$c")"
    fi
    if printf '%s\n' "$message" | grep -Eiq "$AGENT_LINES"; then
      printf '%s: its message credits an agent\n' "$(git log -1 --format='%h %s' "$c")"
    fi
  done
}

found=$(list)
[ -n "$found" ] || exit 0
if [ "$1" = check ]; then
  printf '%s\n' "$found"
  exit 1
fi

[ -z "$(git status --porcelain --untracked-files=no)" ] || fail "the worktree must be clean; commit or stash first"
AGENT_NEW_NAME=$(git config user.name) && AGENT_NEW_EMAIL=$(git config user.email) || fail "set user.name and user.email first (tools/set-git-identity.sh)"
if printf '%s\n' "$AGENT_NEW_EMAIL" | grep -Eiqx "$AGENT_IDS"; then
  fail "this checkout still commits as an agent; run tools/set-git-identity.sh --force first"
fi
export AGENT_NEW_NAME AGENT_NEW_EMAIL
# A shallow clone can count old main commits as the branch's own, and a rewrite would cut them off from their parents.
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch -q --unshallow || fail "this is a shallow clone and its history could not be fetched; nothing was rewritten"
fi

before=$(git rev-parse HEAD)
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --env-filter '
  if printf "%s\n" "$GIT_AUTHOR_EMAIL" | grep -Eiqx "$AGENT_IDS"; then
    export GIT_AUTHOR_NAME="$AGENT_NEW_NAME" GIT_AUTHOR_EMAIL="$AGENT_NEW_EMAIL"
  fi
  if printf "%s\n" "$GIT_COMMITTER_EMAIL" | grep -Eiqx "$AGENT_IDS"; then
    export GIT_COMMITTER_NAME="$AGENT_NEW_NAME" GIT_COMMITTER_EMAIL="$AGENT_NEW_EMAIL"
  fi
' --msg-filter '
  message=$(cat)
  printf "%s\n" "$message" | sed -n 1p
  body=$(printf "%s\n" "$message" | sed 1d | grep -Eiv "$AGENT_LINES" || true)
  [ -z "$body" ] || printf "%s\n" "$body"
' "$base..HEAD" >&2 || fail "git filter-branch failed; the branch was not rewritten"
git diff --quiet "$before" HEAD || fail "the rewrite changed files, which it never should; go back with git reset --hard $before"

found=$(list)
if [ -n "$found" ]; then
  printf '%s\n' "$found"
  printf 'agent-commits: reword the subject of these commits by hand\n' >&2
  exit 1
fi
