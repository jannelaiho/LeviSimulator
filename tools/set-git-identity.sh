#!/bin/sh
# Make the person a cloud agent session works for the author and committer of every commit in this checkout.
set -eu

usage() {
  cat <<'EOF2'
Set this checkout's git identity to the GitHub account the agent works for.

Usage:
  tools/set-git-identity.sh [--force]

Run once per cloud agent session, before the first commit; the SessionStart hook runs it. It writes
user.name and user.email to the repository's own git config, which every worktree shares, so rebases,
cherry-picks and amends keep the person as committer, not only commits made with `git -c`.
The name and the noreply address come from `gh api user`. An identity that is already set and is not an agent's
(no `Claude` name, no @anthropic.com address) is kept, so a contributor's own configuration is never overwritten; --force
replaces it anyway. Outside a cloud session
(CLAUDE_CODE_REMOTE is not true) it changes nothing unless given --force, because a person's own
checkout already has their identity.
EOF2
}

force=false
case "${1:-}" in
  --force) force=true ;;
  -h|--help) usage; exit 0 ;;
  '') ;;
  *) printf 'set-git-identity: unknown option: %s\n' "$1" >&2; exit 2 ;;
esac

[ "$force" = true ] || [ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
if [ "$force" != true ]; then
  have_name=$(git -C "$root" config user.name 2>/dev/null || true)
  have_email=$(git -C "$root" config user.email 2>/dev/null || true)
  case "$have_name|$have_email" in
    *\||\|*|Claude\|*|*\|*@anthropic.com) ;;
    *) printf 'set-git-identity: keeping the identity already set: %s <%s>\n' "$have_name" "$have_email"; exit 0 ;;
  esac
fi

if ! user=$(gh api user --jq '[.login, (.id | tostring), (.name // "")] | @tsv' 2>/dev/null) || [ -z "$user" ]; then
  # A SessionStart hook's output reaches the agent, so say what to do instead of failing silently.
  echo 'set-git-identity: could not read the GitHub account with `gh api user`. Before the first commit, set the' \
    'person'\''s identity with `git config user.name "<name>"` and `git config user.email <id>+<login>@users.noreply.github.com`.'
  exit 1
fi
login=$(printf '%s\n' "$user" | cut -f1)
id=$(printf '%s\n' "$user" | cut -f2)
name=$(printf '%s\n' "$user" | cut -f3)
[ -n "$name" ] || name=$login

git -C "$root" config user.name "$name"
git -C "$root" config user.email "$id+$login@users.noreply.github.com"
printf 'set-git-identity: commits in this checkout are authored and committed as %s <%s>\n' \
  "$name" "$id+$login@users.noreply.github.com"
