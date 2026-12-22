#!/bin/sh
# Print the caller's role on the canonical repository: maintainer, collaborator or contributor.
set -eu

usage() {
  cat <<'EOF2'
Print which role the signed-in GitHub account has on the canonical repository.

Usage:
  tools/role.sh [--repo OWNER/REPO] [--hint | --print-repo]

  maintainer    admin or maintain permission: may review, test and merge pull requests (tools/ship-pr.sh)
  collaborator  write permission: opens pull requests from a branch of the repository
  contributor   anything else (triage and read included): works from a fork and stops at a ready pull request; a maintainer takes it from there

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
if [ -z "$repo" ] && [ "$print_repo" = true ]; then
  GH_LIST_WHO=role
  . "$(dirname "$0")/gh-list.sh"
  repo=$(github_retry 'read the canonical repository' gh api 'repos/{owner}/{repo}' --jq 'if .fork then .parent.full_name else .full_name end') || exit 1
elif [ -z "$repo" ]; then
  repo=$(gh api 'repos/{owner}/{repo}' --jq 'if .fork then .parent.full_name else .full_name end' 2>/dev/null) || repo=
fi
[ "$print_repo" = false ] || { [ -n "$repo" ] || exit 1; printf '%s\n' "$repo"; exit 0; }
perms=
[ -z "$repo" ] || perms=$(gh api "repos/$repo" --jq '.permissions | [.admin, .maintain, .push, .triage] | map(. // false | tostring) | join(",")' 2>/dev/null) || perms=
admin=false maintain=false push=false triage=false
# shellcheck disable=SC2086
[ -z "$perms" ] || { IFS=, ; set -- $perms; unset IFS; admin=$1 maintain=$2 push=$3 triage=$4; }
role=contributor
[ -n "$perms" ] || role=unknown
[ "$push" != true ] || role=collaborator
[ "$admin" != true ] && [ "$maintain" != true ] || role=maintainer

if [ "$hint" = false ]; then
  printf '%s\n' "$role"
  exit 0
fi
case "$role" in
  maintainer) msg='You may review, test and merge pull requests here (tools/ship-pr.sh). Never take a fork pull request on without the owner'\''s approval (docs/maintainer-workflow.md#pull-requests-from-forks).' ;;
  collaborator) msg='Work on a branch of this repository and open a pull request; the merge gate and a maintainer decide the merge.' ;;
  unknown) msg='GitHub could not be read (is gh signed in?), so the role is not known; do not assume maintainer rights.' ;;
  *) msg='Work from a fork and stop at a ready pull request from it; a maintainer reviews and merges (CONTRIBUTING.md).' ;;
esac
# A fork checkout's own repository has no issues: point gh's {owner}/{repo} placeholders at the canonical one.
[ -z "${CLAUDE_ENV_FILE:-}" ] || [ -z "$repo" ] || printf 'export GH_REPO=%s\n' "$repo" >>"$CLAUDE_ENV_FILE"
printf 'role: %s on %s. %s\n' "$role" "${repo:-an unknown repository}" "$msg"
