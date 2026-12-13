#!/bin/sh
# Print the caller's role on the canonical repository: maintainer, collaborator or contributor.
set -eu

usage() {
  cat <<'EOF2'
Print which role the signed-in GitHub account has on the canonical repository.

Usage:
  tools/role.sh [--repo OWNER/REPO] [--hint | --print-repo]

  maintainer    admin or maintain permission: may review, test and merge pull requests (tools/ship-pr.sh)
  collaborator  write or triage permission: opens pull requests from a branch of the repository and may merge its own
  contributor   anything else: works from a fork and stops at a ready pull request; a maintainer takes it from there

The canonical repository is --repo, else the upstream when the checkout's repository is a fork, else the checkout's
own repository, read through gh from the git remotes. --hint prints one sentence for an agent's session start;
--print-repo prints the canonical OWNER/REPO, for `--repo "$(tools/role.sh --print-repo)"`.
EOF2
}

repo=
hint=false
print_repo=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo) [ "$#" -ge 2 ] || { echo 'role: --repo requires OWNER/REPO' >&2; exit 2; }; repo=$2; shift 2 ;;
    --hint) hint=true; shift ;;
    --print-repo) print_repo=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'role: unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

# REST only: the GraphQL calls behind `gh repo view` are refused in some sessions.
if [ -z "$repo" ]; then
  repo=$(gh api 'repos/{owner}/{repo}' --jq 'if .fork then .parent.full_name else .full_name end' 2>/dev/null) || repo=
fi
[ "$print_repo" = false ] || { [ -n "$repo" ] || exit 1; printf '%s\n' "$repo"; exit 0; }
perms=
[ -z "$repo" ] || perms=$(gh api "repos/$repo" --jq '.permissions | [.admin, .maintain, .push, .triage] | map(. // false | tostring) | join(",")' 2>/dev/null) || perms=
admin=false maintain=false push=false triage=false
# shellcheck disable=SC2086
[ -z "$perms" ] || { IFS=, ; set -- $perms; unset IFS; admin=$1 maintain=$2 push=$3 triage=$4; }
role=contributor
[ "$push" != true ] && [ "$triage" != true ] || role=collaborator
[ "$admin" != true ] && [ "$maintain" != true ] || role=maintainer

if [ "$hint" = false ]; then
  printf '%s\n' "$role"
  exit 0
fi
case "$role" in
  maintainer) msg='You may review, test and merge pull requests here (tools/ship-pr.sh). A fork pull request needs the owner'\''s approval first: docs/agent-fork-prs.md.' ;;
  collaborator) msg='Work on a branch of this repository and open a pull request; the merge gate and a maintainer decide the merge.' ;;
  *) msg='Work from a fork and stop at a ready pull request from it; a maintainer reviews and merges (CONTRIBUTING.md).' ;;
esac
printf 'role: %s on %s. %s\n' "$role" "${repo:-an unknown repository}" "$msg"
