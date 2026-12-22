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
they are, and commits older than the first one that needs a change are not touched. It prints the command that undoes
the rewrite. fix does not push and never edits a subject: it exits 1 and names the commit when a subject needs rewording
by hand. In a shallow clone whose cut falls inside BASE..HEAD, both commands fetch the full history first.
EOF2
}

fail() {
  printf 'agent-commits: %s\n' "$*" >&2
  exit 2
}

# Keep both patterns the same as in tools/merge-ready-pr.sh.
AGENT_IDS='[^ ]*@anthropic\.com|[0-9]+\+(claude|copilot(-swe-agent)?)(\[bot\])?@users\.noreply\.github\.com'
AGENT_LINES='^co-authored-by:|^claude-session:|generated with'
# Bytes, not characters: in a UTF-8 locale grep drops lines of a message in another encoding.
LC_ALL=C
export AGENT_IDS AGENT_LINES LC_ALL

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  check|fix) ;;
  *) usage >&2; exit 2 ;;
esac
[ "$#" -eq 2 ] || { usage >&2; exit 2; }
root=$(git rev-parse --show-toplevel)
cd "$root"
base=$(git rev-parse --verify -q "$2^{commit}") || fail "unknown base commit: $2"

# The cut of a shallow clone inside the range hides the branch's older commits, or counts old main commits as its own.
cut_in_range() {
  shallow=$(git rev-parse --git-path shallow)
  [ -s "$shallow" ] || return 1
  range=$(git rev-list "$base..HEAD") || fail "could not list the commits since $base"
  printf '%s\n' "$range" | grep -Fxq -f "$shallow"
}
if cut_in_range; then
  git fetch -q --unshallow || fail "this is a shallow clone and its history could not be fetched"
  ! cut_in_range || fail "this clone is still shallow after git fetch --unshallow; fetch the full history of the base first"
fi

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
# Leave out every commit with nothing to change in it or before it: recreating it would drop its signature and give
# it a new hash, which for a commit of main puts a copy of it on the branch.
bad=$(printf '%s\n' "$found" | cut -d' ' -f1 | sort -u | while read -r c; do git rev-parse "$c^{commit}"; done)
untouched=$(git rev-list --reverse --topo-order --parents "$base..HEAD" | BAD=$bad awk '
  BEGIN { n = split(ENVIRON["BAD"], b, /[[:space:]]+/); for (i = 1; i <= n; i++) if (b[i] != "") redo[b[i]] = 1 }
  { for (i = 2; i <= NF; i++) if ($i in redo) redo[$1] = 1; if (!($1 in redo)) print "^" $1 }
')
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
  body=$(printf "%s\n" "$message" | sed 1d | grep -Eiv "$AGENT_LINES" || [ "$?" -eq 1 ]) || exit 1
  [ -z "$body" ] || printf "%s\n" "$body"
' HEAD "^$base" $untouched >&2 || fail "git filter-branch failed; the branch was not rewritten"
git diff --quiet "$before" HEAD || fail "the rewrite changed files, which it never should; go back with git reset --hard $before"
printf 'agent-commits: rewritten; to undo it: git reset --hard %s\n' "$before" >&2

found=$(list)
if [ -n "$found" ]; then
  printf '%s\n' "$found"
  printf 'agent-commits: reword the subject of these commits by hand\n' >&2
  exit 1
fi
