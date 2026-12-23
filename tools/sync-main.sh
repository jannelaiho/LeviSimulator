#!/bin/sh
# Brings refs/remotes/origin/main up to the newest main this checkout can reach. A checkout can hold several
# remotes for the repository (cloud sessions have one named github), and open-pr.sh rebases onto whichever it
# fetched, so origin/main goes stale and the E2E selection and `git diff origin/main...HEAD` see merged commits as
# the branch's own. In a fork layout this also moves the fork's origin/main to upstream until the next fetch. Best effort: offline or with nothing to fetch it leaves the refs as they are.
set -u
GIT_TERMINAL_PROMPT=0
export GIT_TERMINAL_PROMPT
root=$(git rev-parse --show-toplevel) || exit 0
for r in $(git -C "$root" remote); do
  git -C "$root" -c gc.auto=0 fetch -q "$r" main >/dev/null 2>&1 || true
done
# Start from origin/main so the ref only ever moves forward, whatever order the remotes sort in.
newest=
git -C "$root" rev-parse -q --verify refs/remotes/origin/main >/dev/null && newest=refs/remotes/origin/main
for ref in $(git -C "$root" for-each-ref --format='%(refname)' 'refs/remotes/*/main'); do
  if [ -z "$newest" ] || git -C "$root" merge-base --is-ancestor "$newest" "$ref" 2>/dev/null; then
    newest=$ref
  fi
done
[ -n "$newest" ] || exit 0
git -C "$root" update-ref refs/remotes/origin/main "$(git -C "$root" rev-parse "$newest")" 2>/dev/null || true
