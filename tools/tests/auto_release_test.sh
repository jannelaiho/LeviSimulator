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
echo '{"version":"1.0.0"}' >game/package.json
base=$(commit game/src/a.ts)
git tag v1.0.98
live=$(commit game/src/a.ts)
git tag v1.0.99
quiet=$(commit docs/a.md; commit game/tests/a.mjs; commit game/README.md)
quiet=${quiet##*$'\n'}
checked=$(commit game/src/b.ts)
newest=$(commit game/src/c.ts)
git push -q origin main --tags
places=$(git checkout -q "$live"; mkdir -p places/levi; echo x >places/levi/bars.ts; git add .; git commit -q -m places; git rev-parse HEAD)
git checkout -q main
git push -q origin "$places:refs/heads/other"
stray=$(git commit-tree -p "$newest" -m stray "$newest^{tree}")

mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/bash
# Answers with JSON through the caller's own --jq, so that a wrong filter fails here too.
all="$*"
filter=.
for ((i = 1; i < $#; i++)); do j=$((i + 1)); [[ ${!i} != --jq ]] || filter=${!j}; done
answer() { jq -r "$filter"; }
if [[ -n ${DOWN_AT:-} && $all == $DOWN_AT && ! -e $DOWN_ONCE ]]; then
  [[ -n ${DOWN_FOR_GOOD:-} ]] || : >"$DOWN_ONCE"
  echo "gh: ${DOWN_WITH:-HTTP 502}" >&2; exit 1
fi
runs() { # every deploy so far, newest first; a run of another tag is always the newest
  echo '{"workflow_runs":['
  [[ -z ${DECOY:-} ]] || echo '{"id":900,"head_branch":"v9.9.9","status":"completed","conclusion":"success"},'
  n=$(grep -c '^deploy' "$CALLS" || true)
  for ((i = n; i > 0; i--)); do
    conclusion=$(cut -d' ' -f"$i" <<<"$DEPLOYS")
    [[ $conclusion != hidden ]] || continue
    printf '{"id":%s,"head_branch":"%s","status":"completed","conclusion":"%s"},\n' "$i" "$(grep '^deploy' "$CALLS" | sed -n "${i}s/deploy //p")" "$conclusion"
  done
  cat "$RUNS"
  echo ']}'
}
case "$all" in
  'api repos/up/project/releases?per_page=100')
    printf '[{"id":7,"draft":%s,"prerelease":false,"tag_name":"v1.0.100","target_commitish":"%s","created_at":"3","published_at":"3"},' "$(cat "$DRAFT")" "$(cat "$TARGET")"
    printf '{"id":4,"draft":true,"prerelease":false,"tag_name":"notes","target_commitish":"else","created_at":"9"},'
    printf '{"id":6,"draft":false,"prerelease":false,"tag_name":"v1.0.99","published_at":"2"},{"id":5,"draft":false,"prerelease":false,"tag_name":"v1.0.98","published_at":"1"}]\n' ;;
  'api repos/up/project/releases/7 --jq .draft') cat "$DRAFT" ;;
  'pr list '*) echo '[]' ;;
  'release edit v1.0.100 '*)
    while [ "$1" != --target ]; do shift; done
    printf %s "$2" >"$TARGET" ;;
  'api -X PATCH repos/up/project/releases/7 '*) echo "publish $(cat "$TARGET")" >>"$CALLS"; printf false >"$DRAFT" ;;
  'api repos/up/project/actions/workflows/main-check.yml/runs?branch=main&per_page=20 '*)
    printf '{"workflow_runs":[{"head_sha":"unchecked"},{"head_sha":"%s"},{"head_sha":"older"}]}' "$CHECKED" | answer ;;
  'api repos/up/project/commits/unchecked/check-runs'*) echo '{"check_runs":[{"name":"check","conclusion":"failure","app":{"slug":"github-actions"}}]}' | answer ;;
  'api repos/up/project/commits/'*'/check-runs?check_name=check&filter=latest '*)
    printf '{"check_runs":[{"name":"check","conclusion":null,"app":{"slug":"github-actions"}},{"name":"check","conclusion":"%s","app":{"slug":"github-actions"}},{"name":"check","conclusion":"%s","app":{"slug":"github-actions"}}]}' "${CHECK:-success}" "${FAILED_ONCE:+failure}" | answer ;;
  'api repos/up/project/actions/workflows/auto-release.yml --jq '*)
    if [[ -n ${PRESSED_WHILE_LOOKING:-} && -s $LOOKS ]]; then state=disabled_manually
    elif [[ -n ${PRESSED:-} ]] && grep -q '^deploy' "$CALLS"; then state=disabled_manually; else state=${STATE:-active}; fi
    grep -q '^pause' "$CALLS" && state=disabled_manually
    printf '{"state":"%s"}' "$state" | answer ;;
  'api -X PUT repos/up/project/actions/workflows/auto-release.yml/disable') echo pause >>"$CALLS" ;;
  'api -X POST repos/up/project/actions/workflows/auto-release.yml/dispatches -f ref=main -f inputs[sha]='*) echo "start ${8#*=}" >>"$CALLS" ;;
  'api -X POST repos/up/project/actions/workflows/deploy.yml/dispatches -f ref='*) echo "deploy ${6#ref=}" >>"$CALLS" ;;
  'api repos/up/project/actions/workflows/deploy.yml/runs?'*) runs | answer ;;
  'api repos/up/project/actions/runs/'*'/jobs '*)
    id=${2#*runs/}; id=${id%/jobs}
    case $id in 2000) step=success ;; 3000) step=skipped ;; 0|900|1000) step=success ;; *) step=$(cut -d' ' -f"$id" <<<"$DEPLOYS") ;; esac
    printf '{"jobs":[{"steps":[{"name":"Smoke test","conclusion":"failure"},{"name":"Deploy","conclusion":"%s"}]}]}' "$step" | answer ;;
  'api --paginate --slurp repos/up/project/issues?state=open&per_page=100')
    if [ -s "$FILED" ]; then jq -n --rawfile b "$FILED" '[[{number:3,user:{login:"me"},body:"other"},{number:9,user:{login:"github-actions[bot]"},body:$b}]]'; else echo '[[]]'; fi ;;
  'api repos/up/project/issues -f title='*)
    echo "issue ${4#title=}" >>"$CALLS"
    printf %s "${6#body=}" >"$FILED"
    [ -z "${LOST:-}" ] || { echo 'gh: HTTP 502' >&2; exit 1; }
    echo 9 ;;
  'api -X PATCH repos/up/project/issues/9 -f state=closed '*) echo close >>"$CALLS" ;;
  'api -X POST repos/{owner}/{repo}/issues/9/issue-field-values '*) cat >/dev/null; echo priority >>"$CALLS"; echo Urgent ;;
  'api -H Accept: application/vnd.github.raw+json repos/up/project/contents/game/wrangler.jsonc?ref='*)
    [[ -z ${NO_STORAGE:-} ]] || { echo 'gh: HTTP 404' >&2; exit 1; }
    echo '    { "tag": "v1", "new_sqlite_classes": ["Room"] },'
    [[ ${4#*ref=} = "${OLD_STORAGE:-}" ]] || echo '    { "tag": "v2", "new_sqlite_classes": ["Feed"] }' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
cat >"$tmp/bin/curl" <<'MOCK'
#!/bin/bash
url=${!#} out=/dev/stdout
for ((i = 1; i < $#; i++)); do j=$((i + 1)); [[ ${!i} != -o ]] || out=${!j}; done
SERVED=$(sed -n 's/^deploy //p' "$CALLS" | tail -n 1)
SERVED=${SERVED:-v1.0.99}
[[ $url != https://live.test/ ]] || echo look >>"$LOOKS"
looks=$(wc -l <"$LOOKS")
fault=${PAGE_FAULT:-}
((looks < ${HEALS_AT:-99})) || fault=
fail() { echo "curl: (22) error: $1" >&2; exit 22; }
case "$fault $url" in
  'down '*) fail 503 ;;
  'server '*/api/health) fail 500 ;;
  'sick '*/api/health) printf no ;;
  'missing '*.js) fail 404 ;;
  'html '*.js) printf text/html ;;
  'style '*.css) printf text/html ;;
  'empty '*/) echo '<html></html>' ;;
  *.js)
    : >"$out"
    [[ -n ${UNNAMED:-} ]] || printf 'x=`Version %s`' "${NAMED:-$SERVED}" >"$out"
    printf 'text/javascript; charset=utf-8' ;;
  *.css) printf 'text/css; charset=utf-8' ;;
  *.woff2) printf 'font/woff2' ;;
  */api/health) printf ok ;;
  *) echo '<script type="module" src="/assets/index-a.js"></script><link rel="stylesheet" href="/assets/index-b.css"><link href="/assets/f.woff2">' ;;
esac
MOCK
chmod +x "$tmp/bin/gh" "$tmp/bin/curl"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" DRAFT="$tmp/draft" TARGET="$tmp/target" RUNS="$tmp/runs" FILED="$tmp/filed" DOWN_ONCE="$tmp/down"
export CHECKED="$checked" DEPLOYS='success success' DECOY= RUN_URL=https://run
export GITHUB_REPOSITORY=up/project GITHUB_SHA="$newest" GH_RETRY_SECONDS=0 DEPLOY_PAUSE=0 DEPLOY_CHECKS=2 PAGE_PAUSE=0 PAGE_CHECKS=2 LIVE_URL=https://live.test LOOKS="$tmp/looks" PRIORITY_FIELD_ID=1
mkdir tools
cp "$root"/tools/{update-draft-release.sh,release-notes.mjs} tools/

old='{"id":0,"head_branch":"v1.0.98","status":"completed","conclusion":"success"}'
was_live='{"id":1000,"head_branch":"v1.0.99","status":"completed","conclusion":"success"},'$old
failures=0
wrong() { echo "FAIL $*" >&2; failures=$((failures + 1)); }
# expect NAME EXIT STDOUT CALLS COMMAND...; PUBLISHED=1 makes v1.0.100 a published release, HISTORY is the deploys before
expect() {
  local name=$1 want_rc=$2 want_out=$3 want_calls=$4 rc=0 out calls
  shift 4
  : >"$CALLS"; : >"$LOOKS"
  rm -f "$DOWN_ONCE"
  [[ -n ${KEEP_ISSUE:-} ]] || : >"$FILED"
  [[ -n ${PUBLISHED:-} ]] && printf false >"$DRAFT" || printf true >"$DRAFT"
  printf %s "$newest" >"$TARGET"
  echo "${HISTORY:-$was_live}" >"$RUNS"
  out=$("$@" 2>"$tmp/err") || rc=$?
  calls=$(paste -sd, "$CALLS")
  if [[ $rc = "$want_rc" && $out == $want_out && $calls = "$want_calls" ]]; then
    echo "PASS $name"
  else
    wrong "$name: exit $rc, printed \"$out\", did \"$calls\"
$(cat "$tmp/err")"
  fi
}
said() { grep -Fq -- "$1" "$tmp/err" || wrong "did not say: $1"; }
release() { sh "$root/tools/auto-release.sh" "$@"; }

expect 'starts a release of the commit' 0 '' "start $checked" release start "$checked" --confirm
STATE=disabled_manually expect 'starts nothing while paused' 0 '' '' release start "$checked" --confirm
DOWN_AT='*dispatches*' expect 'starts it although GitHub blinks' 0 '' "start $checked" release start "$checked" --confirm

expect 'picks the newest commit that passed the check, not the newest one' 0 "$checked" '' release pick
expect 'picks the commit it is given' 0 "$newest" '' release pick "$newest"
CHECK=failure expect 'refuses a commit that has not passed the check' 1 '' '' release pick "$newest"
FAILED_ONCE=1 expect 'refuses a commit that also failed the check' 1 '' '' release pick "$newest"
expect 'makes no release of docs and tests alone' 0 '' '' release pick "$quiet"
expect 'makes no release of what is already published' 0 '' '' release pick "$live"
expect 'never goes back to an older commit' 0 '' '' release pick "$base"
expect 'refuses a commit that is not on main' 1 '' '' release pick "$stray"
CHECK=failure expect 'waits while nothing has passed the check' 0 '' '' release pick
git push -qf origin "$places:refs/heads/main"
expect 'releases a change to the village data alone' 0 "$places" '' release pick "$places"
git push -qf origin "$newest:refs/heads/main"
git tag -f v1.0.99 "$places" >/dev/null && git push -qf origin v1.0.99
expect 'fails when the published release is not on main' 1 '' '' release pick "$newest"
said 'v1.0.99 is not on main'
git tag -f v1.0.99 "$live" >/dev/null && git push -qf origin v1.0.99

expect 'publishes the checked commit although the draft was at a newer one' 0 '*published v1.0.100*' "publish $checked" release publish --confirm
[ "$(git ls-remote origin refs/tags/v1.0.100 | cut -f1)" = "$checked" ] || wrong 'the tag is not at the released commit'
expect 'publishes nothing without --confirm' 1 '' '' release publish
STATE=disabled_manually expect 'publishes nothing while paused' 0 '' '' release publish --confirm
STATE=odd expect 'publishes nothing when the pause cannot be read' 1 '' '' release publish --confirm

export PUBLISHED=1
expect 'deploys the newest release, published but never live' 0 '*v1.0.100 is live' 'deploy v1.0.100' release deploy --confirm
PUBLISHED='' expect 'deploys nothing when the newest release is live' 0 '*v1.0.99 is live already' '' release deploy --confirm
PUBLISHED='' HISTORY="$old,$was_live" expect 'brings the newest version back after going back' 0 '*v1.0.99 is live' 'deploy v1.0.99' release deploy --confirm
DEPLOYS='failure failure' DECOY=1 expect 'takes no other deploy for its own' 1 '' 'deploy v1.0.100,deploy v1.0.100,pause' release deploy --confirm
STATE=disabled_manually expect 'deploys nothing while paused' 0 '' '' release deploy --confirm
DEPLOYS='failure success' expect 'tries a failed deploy once more' 0 '*is live' 'deploy v1.0.100,deploy v1.0.100' release deploy --confirm
DEPLOYS='cancelled success' PRESSED=1 expect 'does not undo a "Go back" pressed during the deploy' 0 '' 'deploy v1.0.100' release deploy --confirm
DEPLOYS='failure failure' expect 'pauses when the deploy fails twice' 1 '' 'deploy v1.0.100,deploy v1.0.100,pause' release deploy --confirm
DEPLOYS='hidden success' expect 'gives up on a deploy that never shows, then tries again' 0 '*is live' 'deploy v1.0.100,deploy v1.0.100' release deploy --confirm
DOWN_AT='*deploy.yml/dispatches*' DOWN_FOR_GOOD=1 DOWN_WITH='HTTP 403' expect 'a deploy that cannot start is a failure' 1 '' pause release deploy --confirm
going='{"id":2000,"head_branch":"v1.0.100","status":"in_progress","conclusion":null},'$was_live
HISTORY=$going expect 'joins a deploy that is going instead of starting another' 1 '' pause release deploy --confirm
said 'did not finish in time'
for fault in 'down does not answer (curl: (22) error: 503)' 'empty asks for no script' 'missing /assets/index-a.js did not arrive (curl: (22) error: 404)' \
  'html index-a.js came as text/html' 'style index-b.css came as text/html' 'server the server does not answer (curl: (22) error: 500)' 'sick the server gives a wrong answer'; do
  PAGE_FAULT=${fault%% *} expect "pauses when the live page stays broken: $fault" 1 '' 'deploy v1.0.100,deploy v1.0.100,pause' release deploy --confirm
  said "${fault#* }"
done
NAMED=v1.0.99 expect 'is not content with the page of another release' 1 '' 'deploy v1.0.100,deploy v1.0.100,pause' release deploy --confirm
said 'still that of v1.0.99'
UNNAMED=1 expect 'goes on when the page does not name its release, and says so' 0 '*is live' 'deploy v1.0.100' release deploy --confirm
said 'it was not compared with v1.0.100'
PAGE_FAULT=missing HEALS_AT=2 expect 'waits for a page that is right a moment later' 0 '*is live' 'deploy v1.0.100' release deploy --confirm
PAGE_FAULT=missing HEALS_AT=3 expect 'deploys once more when the page stays broken' 0 '*is live' 'deploy v1.0.100,deploy v1.0.100' release deploy --confirm
PUBLISHED='' expect 'looks at the page of a release that is live already' 0 '*v1.0.99 is live already' '' release deploy --confirm
[[ $(wc -l <"$LOOKS") = 1 ]] || wrong 'did not look at the live page once'
PUBLISHED='' PAGE_FAULT=missing PRESSED_WHILE_LOOKING=1 expect 'does not undo a "Go back" pressed while it looks at the page' 0 '' '' release deploy --confirm

unset PUBLISHED
DECOY=1 expect 'asks for a version when it cannot tell which is live' 1 '' '' release rollback --confirm
said 'cannot tell which version'
expect 'goes back to the version before the live one and pauses' 0 '*v1.0.98 is live and automatic releases are paused*' 'pause,deploy v1.0.98' release rollback --confirm
PUBLISHED=1 expect 'goes back from the live version, not from one that never went live' 0 '*v1.0.98 is live*' 'pause,deploy v1.0.98' release rollback --confirm
crashed='{"id":2000,"head_branch":"v1.0.100","status":"completed","conclusion":"failure"},'$was_live
PUBLISHED=1 HISTORY=$crashed expect 'goes back to the last version that worked when the newest one fails its health check' 0 '*v1.0.99 is live*' 'pause,deploy v1.0.99' release rollback --confirm
PUBLISHED=1 HISTORY=$crashed expect 'does not call a release live whose health check failed' 0 '*v1.0.100 is live' 'deploy v1.0.100' release deploy --confirm
unbuilt=${crashed/2000/3000}
PUBLISHED=1 HISTORY=$unbuilt expect 'goes back from the live version when the newest one never got built' 0 '*v1.0.98 is live*' 'pause,deploy v1.0.98' release rollback --confirm
expect 'goes back to the version it is given' 0 '*v1.0.99 is live*' 'pause,deploy v1.0.99' release rollback v1.0.99 --confirm
expect 'refuses to go back to a draft' 1 '' '' release rollback v1.0.100 --confirm
OLD_STORAGE=v1.0.98 expect 'refuses at once to go back past a change of the storage' 1 '' '' release rollback --confirm
said "before a change of the server's storage that v1.0.99 has"
OLD_STORAGE=v1.0.99 expect 'goes to a version with newer storage' 0 '*v1.0.98 is live*' 'pause,deploy v1.0.98' release rollback --confirm
NO_STORAGE=1 expect 'goes back although the storage cannot be read' 0 '*v1.0.98 is live*' 'pause,deploy v1.0.98' release rollback --confirm
said "could not tell whether the server's storage allows v1.0.98"
DOWN_AT='*deploy.yml/runs?per_page=20*' DOWN_FOR_GOOD=1 expect 'goes to a named version although the live one cannot be read' 0 '*v1.0.98 is live*' 'pause,deploy v1.0.98' release rollback v1.0.98 --confirm
NAMED=v1.0.99 expect 'says when the page gone back from is still there' 1 '' 'pause,deploy v1.0.98' release rollback --confirm
PAGE_FAULT=server expect 'says when the version gone back to does not work' 1 '' 'pause,deploy v1.0.98' release rollback --confirm
said 'its page does not work; automatic releases are paused'
DEPLOYS='failure failure' expect 'says when going back failed' 1 '' 'pause,deploy v1.0.98,deploy v1.0.98' release rollback --confirm
said 'v1.0.98 did not deploy cleanly; automatic releases are paused'
DOWN_AT='*disable' DOWN_FOR_GOOD=1 DOWN_WITH='HTTP 403' expect 'still goes back when it cannot pause, and says so' 1 '*still ON*' 'deploy v1.0.98' release rollback --confirm

expect 'files one urgent issue' 0 '*filed issue #9*' 'issue A release failed,priority' release report fail --confirm
grep -q 'still on' "$FILED" || wrong 'the issue does not say that releases are on'
KEEP_ISSUE=1 expect 'files no second issue' 0 '*already open' '' release report fail --confirm
KEEP_ISSUE=1 expect 'closes the issue after a release that works' 0 '*closed issue #9' close release report pass --confirm
KEEP_ISSUE=1 STATE=disabled_manually expect 'keeps the issue while releases are paused' 0 '*stays open' '' release report pass --confirm
STATE=disabled_manually expect 'says in the issue that releases are paused' 0 '*filed*' 'issue A release failed,priority' release report fail --confirm
grep -q 'are paused, so nothing' "$FILED" || wrong 'the issue does not say that releases are paused'
DOWN_AT='*issues -f title=*' expect 'files the issue although GitHub blinks' 0 '*filed*' 'issue A release failed,priority' release report fail --confirm
LOST=1 expect 'files no second issue when the answer was lost' 0 '*filed issue #9*' 'issue A release failed,priority' release report fail --confirm

exit "$((failures > 0))"
