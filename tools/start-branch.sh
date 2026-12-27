#!/bin/sh
set -eu

usage() {
  cat <<'EOF2'
Start, or start again, a task branch from the newest main of the canonical repository.

Usage:
  tools/start-branch.sh BRANCH [--repo OWNER/REPO] [--discard]

It fetches main from the canonical repository itself (tools/role.sh --print-repo: the upstream when the checkout
is a fork), not from a remote by name, so a checkout with several remotes for the repository (a cloud session has
origin and github) cannot branch from one that was not fetched. Every remote of that repository, and origin, then
has its main tracking ref at that commit, and the branch tracking refs GitHub no longer has are pruned.

BRANCH is created at that commit and checked out. A branch that already exists is moved there only when nothing is
lost: it has no commit of its own, or every commit on it is in its newest merged pull request. Otherwise
nothing changes and the reason is printed; --discard moves it anyway and drops those commits.
Uncommitted changes to tracked files stop it. In a cloud session whose commit identity is still the agent's it sets
the person's (tools/set-git-identity.sh). It writes nothing outside this checkout.
EOF2
}

fail() {
  printf 'start-branch: %s\n' "$1" >&2
  exit 2
}

branch=
repo=
discard=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2; shift 2 ;;
    --discard) discard=true; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) fail "unknown option: $1" ;;
    *)
      [ -z "$branch" ] || fail "only one branch name is taken"
      branch=$1; shift ;;
  esac
done

[ -n "$branch" ] || fail "name the branch to start: tools/start-branch.sh BRANCH"
case "$branch" in main|master|HEAD) fail "$branch is not a task branch" ;; esac
git check-ref-format --branch "$branch" >/dev/null 2>&1 || fail "\"$branch\" is not a valid branch name"

tools=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(git rev-parse --show-toplevel) || fail "run this inside the checkout"
GH_LIST_WHO=start-branch
. "$tools/gh-list.sh"

[ -z "$(git -C "$root" status --porcelain --untracked-files=no)" ] ||
  fail "nothing was changed: tracked files have uncommitted changes; commit or stash them first"
[ ! -d "$(git -C "$root" rev-parse --path-format=absolute --git-path rebase-merge)" ] &&
  [ ! -d "$(git -C "$root" rev-parse --path-format=absolute --git-path rebase-apply)" ] ||
  fail "nothing was changed: a rebase is in progress; finish or abort it first"

[ -n "$repo" ] || repo=$(sh "$tools/role.sh" --print-repo) ||
  fail "the canonical repository could not be read (see above); pass --repo OWNER/REPO, or run this again if GitHub was down"
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac

main_url=$(github_retry 'read the repository' gh api "repos/$repo" --jq .clone_url) || exit 2
github_retry 'fetch main' git -C "$root" -c gc.auto=0 fetch -q --no-tags "$main_url" main || exit 2
main_sha=$(git -C "$root" rev-parse FETCH_HEAD)

newest_commit() {
  git -C "$root" log -1 --format='%h %s' "$1"
}
if [ "$discard" = false ] && ! git -C "$root" symbolic-ref -q HEAD >/dev/null &&
  ! git -C "$root" merge-base --is-ancestor HEAD "$main_sha" &&
  [ -z "$(git -C "$root" for-each-ref --contains HEAD refs/heads refs/remotes)" ]; then
  fail "nothing was changed: HEAD is detached at a commit that is on no branch ($(newest_commit HEAD)). Give it a branch (git branch keep-this), or pass --discard to leave it behind"
fi

if git -C "$root" rev-parse -q --verify "refs/heads/$branch" >/dev/null; then
  tip=$(git -C "$root" rev-parse "refs/heads/$branch")
  if [ "$discard" = false ] && ! git -C "$root" merge-base --is-ancestor "$tip" "$main_sha"; then
    login=$(github_retry 'read who is signed in' gh api user --jq .login) || exit 2
    owners=$login
    [ "${repo%%/*}" = "$login" ] || owners="$login ${repo%%/*}"
    pulls=
    for owner in $owners; do
      found=$(github_retry "read the branch's pull requests" gh api "repos/$repo/pulls?state=all&head=$owner:$branch&per_page=100") || exit 2
      pulls="$pulls$found"
    done
    pulls=$(printf '%s\n' "$pulls" | jq -s add)
    open=$(printf '%s\n' "$pulls" | jq -r '[.[] | select(.state == "open")][0].number // empty')
    [ -z "$open" ] ||
      fail "nothing was changed: $branch still has the open pull request #$open, which tools/open-pr.sh brings up to date with main. To start again instead, merge or close it first, or pass --discard to drop the branch's commits"
    newest=$(printf '%s\n' "$pulls" | jq -r '[.[] | select(.merged_at != null)] | sort_by(.merged_at) | last // empty | "\(.number) \(.head.sha)"')
    [ -n "$newest" ] ||
      fail "nothing was changed: $branch has commits that are in no merged pull request (newest: $(newest_commit "$tip")). Push them and open a pull request, or pass --discard to drop them"
    if [ "$(printf '%s\n' "$pulls" | jq -r --arg tip "$tip" '[.[] | select(.merged_at != null and .head.sha == $tip)] | length')" = 0 ]; then
      # The merge workflow rebases a branch that is behind main, so its commits are compared by what they change.
      github_retry "fetch pull request #${newest%% *}" git -C "$root" -c gc.auto=0 fetch -q --no-tags "$main_url" "refs/pull/${newest%% *}/head" || exit 2
      pull_head=$(git -C "$root" rev-parse FETCH_HEAD)
      left=$(git -C "$root" cherry "$pull_head" "$tip" "$main_sha" | sed -n 's/^+ //p' | tail -n 1)
      # git cherry lists no merge commit, and one can hold changes of its own.
      for merge in $(git -C "$root" rev-list --merges "$tip" --not "$main_sha" "$pull_head"); do
        [ -z "$(git -C "$root" show --remerge-diff --format= "$merge")" ] || left=$merge
      done
      [ -z "$left" ] ||
        fail "nothing was changed: $branch has a commit that is not in its merged pull request #${newest%% *} ($(newest_commit "$left")). Move it to another branch (git branch keep-this $branch), or pass --discard to drop it"
    fi
  fi
fi

repository_of() {
  printf '%s\n' "$1" | tr A-Z a-z | sed 's|/*$||; s|\.git$||'
}
want=$(repository_of "$main_url")
for r in $(git -C "$root" remote); do
  if [ "$(repository_of "$(git -C "$root" remote get-url "$r")")" = "$want" ]; then
    git -C "$root" update-ref "refs/remotes/$r/main" "$main_sha"
    git -C "$root" remote prune "$r" >/dev/null 2>&1 || true
  elif [ "$r" = origin ]; then
    git -C "$root" update-ref refs/remotes/origin/main "$main_sha"
  fi
done

case "$(git -C "$root" config user.email 2>/dev/null || true)" in
  ''|*@anthropic.com) sh "$tools/set-git-identity.sh" >&2 || true ;;
esac

git -C "$root" checkout -q -B "$branch" "$main_sha" ||
  fail "$branch could not be checked out at the new main (see above)"
printf 'start-branch: %s starts from main of %s at %s\n' "$branch" "$repo" "$(git -C "$root" log -1 --format='%h (%s, %cr)' "$main_sha")"
