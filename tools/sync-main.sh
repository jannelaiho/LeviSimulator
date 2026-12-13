#!/bin/sh
# Brings refs/remotes/origin/main up to the newest main this checkout can reach. A checkout can hold several
# remotes for the repository (cloud sessions have one named github), and open-pr.sh rebases onto whichever it
# fetched, so origin/main goes stale and the E2E selection and `git diff origin/main...HEAD` see merged commits as
# the branch's own. Best effort: offline or with nothing to fetch it leaves the refs as they are.
set -u
root=$(git rev-parse --show-toplevel) || exit 0
for r in $(git -C "$root" remote); do
  git -C "$root" fetch -q "$r" main >/dev/null 2>&1 || true
done
newest=
for ref in $(git -C "$root" for-each-ref --format='%(refname)' 'refs/remotes/*/main'); do
  if [ -z "$newest" ] || git -C "$root" merge-base --is-ancestor "$newest" "$ref" 2>/dev/null; then
    newest=$ref
  fi
done
[ -n "$newest" ] || exit 0
git -C "$root" update-ref refs/remotes/origin/main "$(git -C "$root" rev-parse "$newest")" 2>/dev/null || true
