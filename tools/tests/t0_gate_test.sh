#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"

# Each read of the check answers with the next line of $ANSWERS, and the last line again after that.
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
[ "$*" != 'api repos/up/project/pulls/7 --jq .head.sha' ] || { echo "${HEAD_NOW:-abc}"; exit 0; }
[ "$*" = 'api repos/up/project/commits/abc/check-runs?filter=all&per_page=100' ] || { echo "unexpected gh command: $*" >&2; exit 1; }
echo read >>"$READS"
line=$(sed -n "$(wc -l <"$READS" | tr -d ' ')p" "$ANSWERS")
[ -n "$line" ] || line=$(tail -n 1 "$ANSWERS")
case "$line" in HTTP*) echo "gh: Failed ($line)" >&2; exit 1 ;; esac
printf '%s\n' "$line"
MOCK
printf '#!/bin/sh\necho "$1" >>"$SLEEPS"\n' >"$tmp/bin/sleep"
chmod +x "$tmp/bin/gh" "$tmp/bin/sleep"
export PATH="$tmp/bin:$PATH" READS="$tmp/reads" ANSWERS="$tmp/answers" SLEEPS="$tmp/sleeps" GH_RETRY_SECONDS=0

# check ID STATUS CONCLUSION AGE prints one check run that started AGE seconds ago ("null" when GitHub gives no start).
check() {
  jq -nc --argjson id "$1" --arg status "$2" --arg conclusion "$3" --argjson age "$4" '{id:$id,name:"T0",status:$status,
    conclusion:(if $conclusion == "" then null else $conclusion end),started_at:(if $age then (now - $age | floor | todate) else null end),
    app:{slug:"github-actions"},html_url:"https://example.invalid/actions/runs/\($id)/job/9"}'
}
runs() { printf '{"check_runs":[%s]}\n' "$(IFS=,; echo "$*")"; }

gate() {
  local expected=$1 message=$2 status=0
  shift 2
  printf '%s\n' "$@" >"$ANSWERS"
  : >"$READS"
  : >"$SLEEPS"
  sh -eu -c 'GH_LIST_WHO=test; . "$1/tools/gh-list.sh"; . "$1/tools/t0-gate.sh"; t0_gate up/project 7 abc' sh "$root" >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL t0-gate: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}
slept() { [ "$(wc -l <"$SLEEPS" | tr -d ' ')" = "$1" ] || { echo "FAIL t0-gate: expected $1 waits" >&2; cat "$SLEEPS" >&2; exit 1; }; }

passed=$(check 5 completed success 300)
red=$(check 5 completed failure 300)
running=$(check 5 in_progress '' 60)
gate 0 'T0 gate: the T0 check on GitHub passed for abc' "$(runs "$passed")"
slept 0
for conclusion in failure cancelled timed_out startup_failure; do
  gate 3 "did not pass for abc ($conclusion): https://example.invalid/actions/runs/5/job/9" "$(runs "$(check 5 completed $conclusion 300)")"
  slept 0
done
grep -Fq 'repos/up/project/actions/runs/5/rerun-failed-jobs' "$tmp/output"

# A push cancels the old head's run: that is not a failure to run again.
HEAD_NOW=def gate 3 'test: the head moved from abc to def' "$(runs "$(check 5 completed cancelled 300)")"
if grep -Fq rerun-failed-jobs "$tmp/output"; then echo 'FAIL t0-gate: advised to rerun an old head' >&2; exit 1; fi

# A run that has not finished is waited for, and named once per state.
gate 0 'passed for abc' "$(runs "$(check 5 queued '' 1)")" "$(runs "$running")" "$(runs "$running")" "$(runs "$passed")"
slept 3
grep -Fq 'waiting for the T0 check on GitHub, now queued' "$tmp/output"
[ "$(grep -c 'now in_progress' "$tmp/output")" = 1 ]
gate 3 '(failure)' "$(runs "$running")" "$(runs "$red")"

# The newest run counts, wherever it stands in the list; another app's or another check's run does not.
newer=$(check 6 completed success 100)
gate 0 'passed for abc' "$(runs "$newer" "$red")"
gate 3 '(failure)' "$(runs "$(check 4 completed success 900)" "$red")"
other=$(jq -c '.app.slug = "someone"' <<<"$newer")
gate 3 '(failure)' "$(runs "$other" "$red")"
gate 3 'test: GitHub has started no T0 check for abc' "$(runs "$(jq -c '.name = "sync"' <<<"$red")")"

# Parts of T0 that have started mean it is running, before GitHub lists T0 itself and also when a failed run is repeated.
part() { check "$@" | jq -c '.name = "T0 part (1/3)"'; }
gate 0 'passed for abc' "$(runs "$(part 6 completed success 90)" "$(part 7 in_progress '' 90)")" "$(runs "$(part 6 completed failure 90)")" "$(runs "$(part 6 completed success 90)" "$(check 8 completed success 5)")"
slept 2
grep -Fq 'now in_progress' "$tmp/output"
gate 3 '(failure)' "$(runs "$(part 6 completed failure 90)" "$(check 8 completed failure 5)")"
slept 0
gate 0 'passed for abc' "$(runs "$red" "$(part 6 in_progress '' 9)")" "$(runs "$red" "$(part 6 completed success 90)" "$newer" "$(check 8 completed success 5)")"
slept 1
gate 3 'failed for abc, and its new run is still in_progress' "$(runs "$(part 6 completed failure 1805)" "$(part 7 completed success 1800)")"
gate 3 'failed for abc' "$(runs "$(part 6 completed cancelled 1805)" "$(part 7 completed success 1800)")"
gate 3 'is not running it, and main requires it' "$(runs "$(part 6 completed success 1805)" "$(part 7 queued '' null)")"
gate 3 'failed for abc' "$(runs "$(check 5 completed cancelled 1900)" "$(part 6 completed success 1805)")"
gate 75 'could not read the T0 check' '{"total_count":101,"check_runs":[]}'
gate 75 'could not read the T0 check' "$(runs "$(part 6 completed success 90)" | jq -c '.total_count = 101')"
gate 0 'passed for abc' "$(runs "$passed" | jq -c '.total_count = 101')"

# A check that never starts or never finishes ends the wait with a refusal: main requires a passed one.
gate 3 'test: GitHub has started no T0 check for abc in 180 s, and main requires it' '{"check_runs":[]}'
slept 9
gate 0 'passed for abc' '{"check_runs":[]}' "$(runs "$passed")"
for status in queued in_progress; do
  gate 3 "test: the T0 check on GitHub is still $status after 18" "$(runs "$(check 5 $status '' 1805)")"
  slept 0
done
gate 3 'test: the T0 check on GitHub failed for abc, and its new run is still queued' "$(runs "$red" "$(check 6 queued '' 1805)")"
gate 3 'is not running it, and main requires it' "$(runs "$(check 5 completed cancelled 1900)" "$(check 6 queued '' 1805)")"
gate 0 'passed for abc' "$(runs "$red" "$(check 6 queued '' 5)")" "$(runs "$red" "$newer")"
gate 3 'still queued after 1800 s' "$(runs "$(check 5 queued '' null)")"
slept 90

# Not being able to read the check is never taken for a pass.
gate 75 'GitHub was down: could not read the T0 check' 'HTTP 503'
gate 0 'passed for abc' 'HTTP 503' "$(runs "$passed")"
gate 1 'could not read the T0 check' 'HTTP 403'
gate 75 'could not read the T0 check' '{"message":"odd"}'

printf '%s\n' 'PASS t0-gate waits for a running check, refuses a red one and gives up on one GitHub never runs'
