#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  *${DOWN_AT:-no-such-call}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "$DOWN" ]; then echo "$count" >"$DOWN_COUNT"; echo "gh: ${DOWN_WITH:-Service Unavailable (HTTP 503)}" >&2; exit 1; fi ;;
esac
case "$*" in
  'api repos/up/project/pulls/7 --jq .merged') echo "$MERGED" ;;
  'api repos/up/project/actions/runs/9 --jq .run_started_at // .created_at') echo 2026-12-22T10:00:05Z ;;
  'api --paginate --slurp repos/up/project/issues/7/events?per_page=100')
    jq -n --arg at "${LABELLED_AT:-2026-12-22T10:00:03Z}" --arg event "${EVENT:-labeled}" --arg label "${LABEL:-ready to merge}" \
      '[[{event:"closed",created_at:"2026-12-22T11:00:00Z"}],[{event:$event,label:{name:$label},created_at:$at}]]' ;;
  'workflow run '*' --repo up/project --ref main') echo "$3" >>"$CALLS" ;;
  'api -X DELETE repos/up/project/issues/7/labels/ready%20to%20merge') echo unlabel >>"$CALLS"; [ -z "${NO_LABEL:-}" ] || { echo 'gh: Label does not exist (HTTP 404)' >&2; exit 1; } ;;
  'api --paginate --slurp repos/up/project/issues/7/comments?per_page=100') jq -n --rawfile b "$COMMENT" '[[{body:$b}]]' ;;
  'api repos/up/project/issues/7/comments -f body='*)
    echo comment >>"$CALLS"
    printf '%s' "${4#body=}" >"$COMMENT"
    [ -z "${LOST:-}" ] || [ "$(grep -c '^comment$' "$CALLS")" -gt 1 ] || { echo 'gh: HTTP 502' >&2; exit 1; } ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" COMMENT="$tmp/comment" DOWN_COUNT="$tmp/down" GH_RETRY_SECONDS=0 MERGED=false

follow() {
  local expected=$1 calls=$2 comment=$3 rc=$4 status=0
  : >"$CALLS"; : >"$COMMENT"; echo 0 >"$DOWN_COUNT"
  "$root/tools/merge-followup.sh" 7 --repo up/project --rc "$rc" --log "$tmp/log" --run-url "${RUN_URL:-https://run.invalid}" --confirm >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected || $(paste -sd' ' "$CALLS") != "$calls" ]] || { [ -n "$comment" ] && ! grep -Fq -- "$comment" "$COMMENT"; }; then
    cat "$tmp/output" "$CALLS" "$COMMENT" >&2
    printf 'FAIL merge-followup rc %s: expected %s, calls "%s", comment "%s"\n' "$rc" "$expected" "$calls" "$comment" >&2
    exit 1
  fi
}
started='draft-release.yml preview.yml main-check.yml'

printf 'merge-ready: no answer from GitHub (x); trying again in 5 s\nmerge-pr: the head moved\n' >"$tmp/log"
follow 0 "$started" '' 0
[ ! -s "$COMMENT" ]
follow 0 'unlabel comment' 'Not merged: merge-pr: the head moved' 3
NO_LABEL=1 follow 0 'unlabel comment' 'Not merged: merge-pr: the head moved' 2
MERGED=true follow 0 "$started comment" 'Merged, but the clean-up after it failed: merge-pr: the head moved' 2
printf 'merge-ready: not merged; unmet requirements:\n- one\n- two\n' >"$tmp/log"
follow 0 'unlabel comment' '- two' 3
rm "$tmp/log"
follow 0 'unlabel comment' 'Not merged: the merge step did not finish' ''

# A label put on again after this run started belongs to a newer run, which gives the answer.
export RUN_URL=https://github.com/up/project/actions/runs/9
follow 0 'unlabel comment' 'Not merged:' 3
LABELLED_AT=2026-12-22T10:04:00Z follow 0 '' '' 3
grep -Fq 'the newer run answers' "$tmp/output"
[ ! -s "$COMMENT" ]
LABELLED_AT=2026-12-22T10:04:00Z LABEL=other follow 0 'unlabel comment' 'Not merged:' 3
LABELLED_AT=2026-12-22T10:04:00Z EVENT=unlabeled follow 0 'unlabel comment' 'Not merged:' 3
LABELLED_AT=2026-12-22T10:04:00Z DOWN=99 DOWN_AT=/events follow 0 'unlabel comment' 'Not merged:' 3
MERGED=true LABELLED_AT=2026-12-22T10:04:00Z follow 0 "$started comment" 'Merged, but' 2
unset RUN_URL

# A short outage at any call changes nothing; a lost answer does not comment twice.
for at in 'pulls/7' 'workflow run' '-f body='; do
  DOWN=2 DOWN_AT=$at MERGED=true follow 0 "$started comment" 'Merged, but' 2
done
LOST=1 follow 0 'unlabel comment' 'Not merged:' 3
# A merge is never called "not merged" because its state could not be read.
DOWN=6 DOWN_AT='pulls/7' MERGED=true follow 0 "$started unlabel comment" 'Merge state unknown: GitHub was down' 2
! grep -Fq 'Not merged' "$COMMENT" || { echo 'FAIL merge-followup said "Not merged" without knowing it' >&2; exit 1; }
# One workflow that does not start does not hold back the others, and the run says so.
DOWN=99 DOWN_AT='run preview.yml' follow 2 'draft-release.yml main-check.yml' '' 0
grep -Fq 'could not start preview.yml' "$tmp/output"
DOWN=9 DOWN_AT='pulls/7' DOWN_WITH='Forbidden (HTTP 403)' follow 0 "$started unlabel comment" 'Merge state unknown: GitHub refused to say' 2
! grep -Fq 'GitHub was down' "$COMMENT" || { echo 'FAIL merge-followup called a refusal an outage' >&2; exit 1; }
# What could not be done turns the run red.
DOWN=99 DOWN_AT='-X DELETE' follow 2 'comment' 'Not merged' 3
DOWN=99 DOWN_AT='-f body=' follow 2 'unlabel' '' 3
printf '%s\n' 'PASS merge-followup starts what follows a merge and answers once, also through an outage'
