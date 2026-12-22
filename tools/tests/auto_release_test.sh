#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$tmp/gitconfig"
printf '[user]\nname=Tester\nemail=test@example.invalid\n[init]\ndefaultBranch=main\n' >"$GIT_CONFIG_GLOBAL"

git init -q --bare "$tmp/origin.git"
git init -q "$tmp/repo"
cd "$tmp/repo"
git remote add origin "$tmp/origin.git"
mkdir -p game/src game/tests docs
commit() { echo "$RANDOM$RANDOM" >"$1"; git add .; git commit -q -m "change $1"; git rev-parse HEAD; }
base=$(commit game/src/a.ts)
git tag v1.0.8
live=$(commit game/src/a.ts)
git tag v1.0.9
quiet=$(commit docs/a.md; commit game/tests/a.mjs; commit game/README.md)
quiet=${quiet##*$'\n'}
checked=$(commit game/src/b.ts)
newest=$(commit game/src/c.ts)
git push -q origin main --tags
stray=$(git commit-tree -p "$newest" -m stray "$newest^{tree}")

mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/up/project/releases?per_page=100')
    printf '[{"id":7,"draft":%s,"prerelease":false,"tag_name":"v1.0.10","target_commitish":"%s","created_at":"3","published_at":"3"},' "$(cat "$DRAFT")" "$(cat "$TARGET")"
    printf '{"id":6,"draft":false,"prerelease":false,"tag_name":"v1.0.9","published_at":"2"},{"id":5,"draft":false,"prerelease":false,"tag_name":"v1.0.8","published_at":"1"}]\n' ;;
  'api repos/up/project/releases/7 --jq .draft') cat "$DRAFT" ;;
  'pr list '*) echo '[]' ;;
  'release edit v1.0.10 '*)
    while [ "$1" != --target ]; do shift; done
    printf %s "$2" >"$TARGET" ;;
  'api -X PATCH repos/up/project/releases/7 '*) echo "publish $(cat "$TARGET")" >>"$CALLS"; printf false >"$DRAFT" ;;
  'api repos/up/project/actions/workflows/main-check.yml/runs?branch=main&status=success&per_page=1 '*) echo "$CHECKED" ;;
  'api repos/up/project/actions/workflows/auto-release.yml --jq .state') echo "${STATE:-active}" ;;
  'api -X PUT repos/up/project/actions/workflows/auto-release.yml/disable') [ -z "${NO_PAUSE:-}" ] || { echo 'gh: HTTP 403' >&2; exit 1; }; echo pause >>"$CALLS" ;;
  'api -X POST repos/up/project/actions/workflows/deploy.yml/dispatches -f ref='*) echo "deploy ${6#ref=}" >>"$CALLS" ;;
  'api repos/up/project/actions/workflows/deploy.yml/runs?event=workflow_dispatch&per_page=30 '*)
    n=$(grep -c '^deploy' "$CALLS" || true)
    [ "$n" = 0 ] || [ "$n" = "${HIDDEN:-}" ] || echo "$n completed $(echo "$DEPLOYS" | cut -d' ' -f"$n")" ;;
  'api repos/up/project/issues -f title='*) echo "issue ${4#title=}" >>"$CALLS"; echo 9 ;;
  'api -X POST repos/{owner}/{repo}/issues/9/issue-field-values '*) cat >/dev/null; echo priority >>"$CALLS"; echo Urgent ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" DRAFT="$tmp/draft" TARGET="$tmp/target" CHECKED="$checked" DEPLOYS='success success'
export GITHUB_REPOSITORY=up/project GITHUB_SHA="$newest" GH_RETRY_SECONDS=0 DEPLOY_PAUSE=0 DEPLOY_CHECKS=2 PRIORITY_FIELD_ID=1
mkdir tools
cp "$root"/tools/{update-draft-release.sh,release-notes.mjs} tools/
echo '{"version":"1.0.0"}' >game/package.json

failures=0
# expect NAME EXIT STDOUT CALLS COMMAND...
expect() {
  local name=$1 want_rc=$2 want_out=$3 want_calls=$4 rc=0 out calls
  shift 4
  : >"$CALLS"
  printf true >"$DRAFT"
  printf %s "$newest" >"$TARGET"
  out=$("$@" 2>"$tmp/err") || rc=$?
  calls=$(paste -sd, "$CALLS")
  if [[ $rc = "$want_rc" && $out == $want_out && $calls = "$want_calls" ]]; then
    echo "PASS $name"
  else
    printf 'FAIL %s: exit %s, printed "%s", did "%s"\n%s\n' "$name" "$rc" "$out" "$calls" "$(cat "$tmp/err")" >&2
    failures=$((failures + 1))
  fi
}
release() { sh "$root/tools/auto-release.sh" "$@"; }

expect 'picks the newest commit that passed the check, not the newest one' 0 "$checked" '' release pick
expect 'picks the commit it is given' 0 "$newest" '' release pick "$newest"
expect 'makes no release of docs and tests alone' 0 '' '' release pick "$quiet"
expect 'makes no release of what is already published' 0 '' '' release pick "$live"
expect 'never goes back to an older commit' 0 '' '' release pick "$base"
expect 'refuses a commit that is not on main' 1 '' '' release pick "$stray"
CHECKED='' expect 'waits while nothing has passed the check' 0 '' '' release pick

expect 'publishes the checked commit although the draft was at a newer one' 0 v1.0.10 "publish $checked" release publish --confirm
[ "$(git ls-remote origin refs/tags/v1.0.10 | cut -f1)" = "$checked" ] || { echo 'FAIL the tag is not at the released commit' >&2; failures=$((failures + 1)); }
expect 'publishes nothing without --confirm' 1 '' '' release publish
STATE=disabled_manually expect 'publishes nothing while paused' 0 '' '' release publish --confirm

expect 'deploys a release' 0 '*v1.0.10 is live' 'deploy v1.0.10' release deploy v1.0.10 --confirm
STATE=disabled_manually expect 'deploys nothing while paused' 0 '' '' release deploy v1.0.10 --confirm
DEPLOYS='failure success' expect 'tries a failed deploy once more' 0 '*is live' 'deploy v1.0.10,deploy v1.0.10' release deploy v1.0.10 --confirm
DEPLOYS='failure failure' expect 'pauses and files an issue when the deploy fails twice' 1 "Set issue 9 Priority to Urgent" \
  'deploy v1.0.10,deploy v1.0.10,pause,issue Release v1.0.10 did not go live,priority' release deploy v1.0.10 --confirm
HIDDEN=1 expect 'gives up on a deploy that never shows, then tries again' 0 '*is live' 'deploy v1.0.10,deploy v1.0.10' release deploy v1.0.10 --confirm

expect 'goes back to the version before the newest and pauses' 0 '*v1.0.8 is live and automatic releases are paused*' 'pause,deploy v1.0.8' release rollback --confirm
expect 'goes back to the version it is given' 0 '*v1.0.9 is live*' 'pause,deploy v1.0.9' release rollback v1.0.9 --confirm
expect 'refuses to go back to a draft' 1 '' '' release rollback v1.0.10 --confirm
NO_PAUSE=1 expect 'still goes back when it cannot pause, and says so' 1 '' 'deploy v1.0.8' release rollback --confirm
grep -q 'press Disable workflow' "$tmp/err" || { echo 'FAIL a failed pause was not explained' >&2; failures=$((failures + 1)); }

exit "$((failures > 0))"
