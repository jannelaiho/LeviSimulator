#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in *"--input -"*) cat >/dev/null ;; esac
case "$*" in
  *${DOWN_AT:-no-such-call}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "$DOWN" ]; then echo "$count" >"$DOWN_COUNT"; echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; fi ;;
esac
case "$*" in
  'api --paginate --slurp repos/up/project/issues?state=open&per_page=100')
    jq -n --rawfile b "$FILED" --rawfile u "$UNCHECKED" --arg who "${WHO:-github-actions[bot]}" \
      '[[{number:3,user:{login:"me"},body:"other"}],[{number:9,user:{login:$who},body:$b},{number:8,user:{login:$who},body:$u}]]' ;;
  'api repos/up/project/actions/workflows/main-check.yml/runs?branch=main&status=success&per_page=1 --jq '*) echo "${GOOD-aaa}" ;;
  'api repos/up/project/compare/aaa...bbb --jq '*) printf '%s\n' '- feat: two (#2)' '- feat: one (#1)' ;;
  'api repos/up/project/issues -f title='*)
    case "$*" in *'type=Bug'*) [ -z "${NO_TYPE:-}" ] || { echo 'gh: Resource not accessible by integration (HTTP 403)' >&2; exit 1; } ;; esac
    echo file >>"$CALLS"
    printf '%s' "${4#title=}" >"$TITLE"
    to=$FILED id=9
    case "$4" in *'not checked'*) to=$UNCHECKED id=8 ;; esac
    for a; do case $a in body=*) printf '%s' "${a#body=}" >"$to" ;; esac; done
    [ -z "${LOST:-}" ] || [ "$(grep -c '^file$' "$CALLS")" -gt 1 ] || { echo 'gh: HTTP 502' >&2; exit 1; }
    echo $id ;;
  'api repos/up/project/issues/9/comments -f body='*) echo comment >>"$CALLS" ;;
  'api -X PATCH repos/up/project/issues/9 -f state=closed '*) echo close >>"$CALLS"; : >"$FILED" ;;
  'api repos/up/project/issues/8/comments -f body='*) echo 'comment 8' >>"$CALLS" ;;
  'api -X PATCH repos/up/project/issues/8 -f state=closed '*) echo 'close 8' >>"$CALLS"; : >"$UNCHECKED" ;;
  'api -X POST repos/{owner}/{repo}/issues/'[89]'/issue-field-values '*) echo "priority on $GH_REPO" >>"$CALLS"; echo Urgent ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" FILED="$tmp/filed" UNCHECKED="$tmp/unchecked" TITLE="$tmp/title" DOWN_COUNT="$tmp/down" GH_RETRY_SECONDS=0 PRIORITY_FIELD_ID=1
: >"$FILED"; : >"$UNCHECKED"

report() {
  local expected=$1 status=0
  shift
  : >"$CALLS"; echo 0 >"$DOWN_COUNT"
  "$root/tools/main-check-report.sh" "$1" --repo up/project --sha bbb --run-url https://run.invalid \
    --lines $'FAIL a radio check\nUNIT FAILED: radionews-unit.mjs\ncheck.sh: failed: unit tests' --confirm >"$tmp/output" 2>&1 || status=$?
  [[ $status -eq ${EXPECT:-0} && $(paste -sd' ' "$CALLS") == "$expected" ]] || {
    cat "$tmp/output" "$CALLS" >&2; echo "FAIL main-check $1: exit $status, expected calls \"$expected\"" >&2; exit 1; }
}
report '' pass
report 'file priority on up/project' fail
[ "$(cat "$TITLE")" = 'main is broken: radionews-unit.mjs' ]
grep -Fxq 'FAIL a radio check' "$FILED"
grep -Fxq -- '- feat: one (#1)' "$FILED"
# One issue while main stays broken, closed when it passes.
report '' fail
report 'comment close' pass
report '' pass
LOST=1 report 'file priority on up/project' fail
: >"$FILED"
for at in 'state=open' 'issues -f title' 'runs?branch'; do
  DOWN=2 DOWN_AT=$at report 'file priority on up/project' fail
  : >"$FILED"
done
GOOD= report 'file priority on up/project' fail
grep -Fq 'the last passing one is not known' "$FILED"
GOOD=bbb report '' fail
: >"$FILED"
GOOD=bbb report 'file priority on up/project' fail
grep -Fq 'the check may be flaky' "$FILED"
: >"$FILED"
DOWN=99 DOWN_AT=compare report 'file priority on up/project' fail
grep -Fq 'bbb fails and aaa passed' "$FILED"
: >"$FILED"
NO_TYPE=1 report 'file priority on up/project' fail
# An unread list is not "no report", and a report that was not filed or closed turns the run red.
DOWN=99 DOWN_AT=PATCH EXPECT=2 report 'comment' pass
: >"$FILED"
DOWN=99 DOWN_AT='state=open' EXPECT=2 report '' fail
DOWN=99 DOWN_AT='state=open' EXPECT=2 report '' pass
DOWN=99 DOWN_AT='-f title=' EXPECT=2 report '' fail
printf '<!-- main check -->' >"$FILED"
# A person's issue that quotes the marker is neither counted nor closed.
WHO=someone report '' pass
# A check that never got to a verdict has an issue of its own, which any verdict closes.
: >"$FILED"
LOST=1 report 'file priority on up/project' unchecked
[ "$(cat "$TITLE")" = 'main was not checked' ]
grep -Fq 'https://run.invalid' "$UNCHECKED"
grep -Fxq -- '- feat: one (#1)' "$UNCHECKED"
[ ! -s "$FILED" ]
report '' unchecked
DOWN=99 DOWN_AT='issues/8 ' EXPECT=2 report 'comment 8 file priority on up/project' fail
report 'comment 8 close 8' fail
[ -s "$FILED" ]
report 'file priority on up/project' unchecked
report 'comment 8 close 8 comment close' pass
printf '%s\n' 'PASS main-check files one issue when main breaks, names the check and the merges, and closes it when main passes; another when main could not be checked'
