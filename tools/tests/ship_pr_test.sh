#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"

# The mock records every write in $CALLS. After the label is added, the pull request merges (OUTCOME=merge), gets
# the workflow's refusal comment (OUTCOME=refuse) or nothing happens (OUTCOME=silent).
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
# DOWN calls that match DOWN_AT answer 503. LOST: the label call that matches it works, but its first answer is a 503.
case "$*" in
  *${DOWN_AT:-none}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "$DOWN" ]; then echo "$count" >"$DOWN_COUNT"; echo "gh: ${DOWN_WITH:-Service Unavailable (HTTP 503)}" >&2; exit 1; fi ;;
esac
lost() { [ "${LOST:-}" = "$1" ] && [ "$(grep -c "^$1$" "$CALLS")" = 1 ] && { echo 'gh: HTTP 502' >&2; exit 1; }; return 0; }
labelled() { grep -q '^label$' "$CALLS"; }
case "$*" in
  'api repos/up/project/pulls/7')
    [ -z "${LOOK_DOWN:-}" ] || [ ! -s "$CHECKS" ] || { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
    [ ! -s "$CHECKS" ] || { ALREADY_MERGED=${MERGED_SINCE:-false}; LABEL=${LABEL_SINCE:-}; }
    head=$BRANCH_HEAD
    if [ -n "${STALE:-}" ] && [ "$(echo look >>"$CALLS.stale"; wc -l <"$CALLS.stale")" -le "$STALE" ]; then head=0ld; fi
    state=open
    [ -z "${CLOSED:-}" ] || [ "$head" = 0ld ] || state=closed
    jq -n --arg head "$head" --arg state "$state" --argjson merged "${ALREADY_MERGED:-false}" --argjson draft "$DRAFT" --arg label "$LABEL" \
      '{state:$state,body:(env.BODY // "Closes #3"),user:{login:(env.LOGIN // "person")},merged:$merged,draft:$draft,base:{ref:"main"},head:{sha:$head,ref:"feature",repo:{full_name:(env.HEAD_REPO // "up/project")}},labels:([$label] | map(select(. != "")) | map({name:.}))}' ;;
  'api repos/up/project/pulls/7 --jq .merged')
    if labelled && { [ "$OUTCOME" = merge ] || [ "$(grep -c '^label$' "$CALLS")" -gt "${REFUSALS:-99}" ]; }; then echo true; else echo false; fi ;;
  'api --paginate --slurp repos/up/project/issues/7/comments?per_page=100')
    if labelled && [ "$OUTCOME" = refuse ]; then
      answers=$(grep -c '^label$' "$CALLS")
      # SLOW: the first look after a second label still finds only the answer to the first one.
      if [ -n "${SLOW:-}" ] && [ "$answers" = 2 ] && [ "$(echo look >>"$CALLS.looks"; wc -l <"$CALLS.looks")" -le 1 ]; then answers=1; fi
      jq -n --argjson id "$((11 + answers))" --arg refusal "${REFUSAL:-Not merged: no passing test:pr record}" '[[{id:10,user:{login:"github-actions[bot]"},body:"Not merged: an old refusal"},
               {id:11,body:"<!-- test:pr record -->\n- Tested: `abc`\n- Selection: `smoke`",html_url:"https://example.invalid/r"},
               {id:$id,user:{login:"github-actions[bot]"},body:$refusal}]]'
    elif [ -n "${OLD_ANSWER:-}" ] && [ -e "$CALLS.old" ]; then
      jq -n '[[{id:12,user:{login:"github-actions[bot]"},body:"Not merged: the label was taken off"}]]'
    elif [ -n "${NO_RECORD:-}" ]; then
      jq -n '[[]]'
    else
      jq -n '[[{id:10,user:{login:"github-actions[bot]"},body:"Not merged: an old refusal"},
               {id:11,body:"<!-- test:pr record -->\n- Tested: `abc`\n- Selection: `smoke`",html_url:"https://example.invalid/r"}]]'
    fi ;;
  'api --paginate --slurp repos/up/project/pulls/7/files?per_page=100') jq -n '[[{filename:"tools/ship-pr.sh"}]]' ;;
  'api repos/up/project/pulls/7 --jq .head.sha') echo "${RETRY:-$BRANCH_HEAD}" ;;
  'api repos/up/project/pulls/7 --jq .draft') echo "$DRAFT" ;;
  'api -X POST repos/up/project/pulls/7/ccr/ready_for_review') echo ready >>"$CALLS" ;;
  'api -X DELETE repos/up/project/issues/7/labels/ready%20to%20merge') echo unlabel >>"$CALLS"; lost unlabel
    [ "$(grep -c '^unlabel$' "$CALLS")" = 1 ] || { echo 'gh: Label does not exist (HTTP 404)' >&2; exit 1; } ;;
  'api repos/up/project/issues/7/labels -f labels[]=ready to merge') echo label >>"$CALLS"; lost label
    [ -z "${MOVES_AFTER_LABEL:-}" ] || git -C "$HUB" update-ref refs/heads/main "$SECOND_MAIN" ;;
  "api repos/up/project/commits/$BRANCH_HEAD/check-runs?filter=all&per_page=100")
    [ -n "${RETRY:-}" ] || ! labelled || { echo 'the T0 check was read after the label' >&2; exit 1; }
    jq -n --arg c "${T0:-success}" '{check_runs:[{id:1,name:"T0",status:"completed",conclusion:$c,app:{slug:"github-actions"},html_url:"https://example.invalid/actions/runs/5/job/6"}]}' ;;
  "api repos/up/project/commits/${RETRY:-none}/check-runs?filter=all&per_page=100")
    jq -n '{check_runs:[{id:2,name:"T0",status:"completed",conclusion:"failure",app:{slug:"github-actions"},html_url:"https://example.invalid/actions/runs/8/job/9"}]}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" DOWN_COUNT="$tmp/down" SHIP_PR_POLL=0 GH_RETRY_SECONDS=0

# The fetch of main and the branch goes to a local copy of up/project.
hub=$tmp/hub/up/project.git
git init -q --bare "$hub"
commit() { git -C "$hub" -c user.name=Tester -c user.email=test@example.invalid commit-tree -m "$1" ${2:+-p "$2"} "$(git -C "$hub" hash-object -t tree -w /dev/null)"; }
first_main=$(commit first)
second_main=$(commit second "$first_main")
branch_head=$(commit branch)
git -C "$hub" update-ref refs/heads/main "$first_main"
git -C "$hub" update-ref refs/heads/feature "$branch_head"
export BRANCH_HEAD=$branch_head HUB=$hub SECOND_MAIN=$second_main
mkdir "$tmp/work"
cd "$tmp/work"
git init -q
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$tmp/hub/.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/
export MERGE_CHECK_SCRIPT="$tmp/merge-check.mjs" CHECKS="$tmp/checks"
cat >"$MERGE_CHECK_SCRIPT" <<'MOCK'
import { execSync } from "node:child_process";
import fs from "node:fs";
fs.appendFileSync(process.env.CHECKS, `${process.argv.slice(2).join(" ")}\n`);
const checks = fs.readFileSync(process.env.CHECKS, "utf8").split("\n").length - 1;
if (process.env.MOVES) execSync(process.env.MOVES.replaceAll("CHECK", String(checks)));
process.exit(Number(process.env.CHECK_RC ?? 0));
MOCK

ship() {
  local expected=$1 message=$2 status=0
  shift 2
  : >"$CALLS"
  : >"$CHECKS"
  [ -n "${KEEP:-}" ] || rm -rf .git/ship-pr-checked
  echo 0 >"$DOWN_COUNT"
  "$root/tools/ship-pr.sh" 7 --repo up/project "$@" >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL ship-pr: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}

unlabelled() { ! grep -q '^label$' "$CALLS" || { echo 'FAIL ship-pr added the label after a refusal' >&2; exit 1; }; }

export DRAFT=true LABEL= OUTCOME=merge
ship 2 'merging requires --confirm'
ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label' ]
grep -Fq '  - Selection: `smoke`' "$tmp/output"
[ "$(cat "$CHECKS")" = "$first_main $branch_head" ]
CHECK_RC=3 ship 1 'NOT MERGED: the branch does not work with the newest main' --confirm
[ "$(paste -sd' ' "$CALLS")" = ready ]
CHECK_RC=4 ship 1 'clash only in import lines (see above); join them with tools/open-pr.sh --confirm --merge-main' --confirm
[ "$(paste -sd' ' "$CALLS")" = ready ]
CHECK_RC=2 ship 2 'could not be checked (see above); run the same command again: tools/ship-pr.sh 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = ready ]
MOVES="git -C $hub update-ref refs/heads/main $second_main" ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$first_main $branch_head $second_main $branch_head --since $first_main --near" ]
git -C "$hub" update-ref refs/heads/main "$first_main"
newer=$first_main
for n in 1 2 3 4 5 6 7 8 9 10 11; do
  newer=$(commit "next $n" "$newer")
  git -C "$hub" update-ref "refs/next/$n" "$newer"
done
MOVES="[ CHECK -gt 3 ] || git -C $hub update-ref refs/heads/main refs/next/CHECK" ship 0 'MERGED' --confirm
[ "$(wc -l <"$CHECKS")" -eq 4 ]
[ "$(tail -1 "$CHECKS")" = "$(git -C "$hub" rev-parse refs/next/3) $branch_head --since $(git -C "$hub" rev-parse refs/next/2) --near" ]
git -C "$hub" update-ref refs/heads/main "$first_main"
MOVES="git -C $hub update-ref refs/heads/main refs/next/CHECK" ship 1 'NOT MERGED: main moved during each of 10 checks in a row' --confirm
[ "$(paste -sd' ' "$CALLS")" = ready ]
# Another run goes on from the last check that left nothing out, for the same head only.
newer_main=$(git -C "$hub" rev-parse refs/heads/main)
KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$newer_main $branch_head --since $first_main" ] || { cat "$CHECKS" >&2; echo 'FAIL a check with --near was kept as a whole one' >&2; exit 1; }
KEEP=1 ship 0 'MERGED' --confirm
[ ! -s "$CHECKS" ]
CHECK_RC=3 ship 1 'NOT MERGED' --confirm
KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$newer_main $branch_head" ] || { echo 'FAIL a failed check was kept' >&2; exit 1; }
other_head=$(commit other)
git -C "$hub" update-ref refs/heads/feature "$other_head"
BRANCH_HEAD=$other_head KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$newer_main $other_head" ]
git -C "$hub" update-ref refs/heads/feature "$branch_head"
for kept in "$second_main $branch_head" "0123456789012345678901234567890123456789 $branch_head" "--help $branch_head" "FETCH_HEAD $branch_head" ''; do
  printf '%s\n' "$kept" >.git/ship-pr-checked/7
  KEEP=1 ship 0 'MERGED' --confirm
  [ "$(paste -sd' ' "$CHECKS")" = "$newer_main $branch_head" ] || { echo "FAIL the kept check \"$kept\" was used" >&2; exit 1; }
done
# With the kept check as the newest main, a commit that lands before the label is still checked with --near.
printf '%s\n' "$first_main $branch_head" >.git/ship-pr-checked/7
git -C "$hub" update-ref refs/heads/main "$first_main"
MOVES_AFTER_LABEL=1 OUTCOME=refuse REFUSALS=1 REFUSAL='Not merged: because main kept moving' KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$second_main $branch_head --since $first_main --near" ]
[ "$(cat .git/ship-pr-checked/7)" = "$first_main $branch_head" ]
git -C "$hub" update-ref refs/heads/main "$(git -C "$hub" rev-parse refs/next/1)"
KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$(git -C "$hub" rev-parse refs/next/1) $branch_head --since $first_main" ] || { cat "$CHECKS" >&2; echo 'FAIL a later run left tests out' >&2; exit 1; }
printf '%s\n' "$first_main $branch_head" >.git/ship-pr-checked/7
git -C "$hub" update-ref refs/heads/main "$first_main"
MOVES_AFTER_LABEL=1 SECOND_MAIN=$(git -C "$hub" rev-parse refs/next/11) OUTCOME=refuse REFUSALS=1 REFUSAL='Not merged: because main kept moving' KEEP=1 ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$(git -C "$hub" rev-parse refs/next/11) $branch_head --since $first_main" ] || { cat "$CHECKS" >&2; echo 'FAIL the kept check does not count the commits' >&2; exit 1; }
printf '%s\n' "$first_main $branch_head" >.git/ship-pr-checked/7
git -C "$hub" update-ref refs/heads/main "$first_main"
printf '#!/bin/sh\n[ "$1" != rev-list ] || exit 128\nexec "%s" "$@"\n' "$(command -v git)" >"$tmp/bin/git"
chmod +x "$tmp/bin/git"
hash -r
MOVES_AFTER_LABEL=1 OUTCOME=refuse REFUSALS=1 REFUSAL='Not merged: because main kept moving' KEEP=1 ship 0 'MERGED' --confirm
rm "$tmp/bin/git"
hash -r
[ "$(paste -sd' ' "$CHECKS")" = "$second_main $branch_head --since $first_main" ] || { cat "$CHECKS" >&2; echo 'FAIL commits that could not be counted got the shorter check' >&2; exit 1; }
# More than 10 commits since the last whole check need another one, from where that one ended.
for landed in 10:--near 11:; do
  git -C "$hub" update-ref refs/heads/main "$first_main"
  MOVES="[ CHECK = 1 ] && git -C $hub update-ref refs/heads/main refs/next/${landed%:*}; true" ship 0 'MERGED' --confirm
  last=$(git -C "$hub" rev-parse "refs/next/${landed%:*}")
  flag=${landed#*:}
  [ "$(tail -1 "$CHECKS")" = "$last $branch_head --since $first_main${flag:+ $flag}" ] || { cat "$CHECKS" >&2; echo "FAIL the check after ${landed%:*} commits" >&2; exit 1; }
done
[ "$(cat .git/ship-pr-checked/7)" = "$last $branch_head" ]
git -C "$hub" update-ref refs/heads/main "$first_main"
MOVES="case CHECK in 1) n=5 ;; 2) n=11 ;; *) exit 0 ;; esac; git -C $hub update-ref refs/heads/main refs/next/\$n" ship 0 'MERGED' --confirm
[ "$(tail -1 "$CHECKS")" = "$last $branch_head --since $first_main" ] || { cat "$CHECKS" >&2; echo 'FAIL the whole check left out what --near had left out' >&2; exit 1; }
git -C "$hub" update-ref refs/heads/main "$first_main"
# Somebody's earlier label may have merged it during the last check, or may still do so.
for case in 'MERGED_SINCE=true|0|MERGED pull request 7: the merge workflow did it meanwhile' \
  'LABEL_SINCE=ready to merge|1|NOT MERGED yet, but the "ready to merge" label is on, so the merge workflow may still merge it: main moved' \
  'LOOK_DOWN=1|1|GitHub did not say whether it has merged since: main moved'; do
  IFS='|' read -r since expected message <<<"$case"
  (export "$since"; MOVES="git -C $hub update-ref refs/heads/main refs/next/CHECK" ship "$expected" "$message" --confirm)
  git -C "$hub" update-ref refs/heads/main "$first_main"
done
CHECK_RC=2 ship 2 'run the same command again: tools/ship-pr.sh 7' --confirm
grep -q -- '--confirm$' "$tmp/output" || { cat "$tmp/output" >&2; echo 'FAIL the command to repeat has something behind it' >&2; exit 1; }
MERGED_SINCE=true CHECK_RC=2 ship 0 'MERGED pull request 7' --confirm
MERGED_SINCE=true OUTCOME=refuse ship 0 'MERGED pull request 7' --confirm
MERGED_SINCE=true CHECK_RC=3 ship 0 'MERGED pull request 7' --confirm
MERGED_SINCE=true OUTCOME=silent ship 0 'MERGED pull request 7' --confirm --timeout 0
pushed_head=$(commit pushed)
MOVES="git -C $hub update-ref refs/heads/feature $pushed_head" ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$first_main $branch_head $first_main $pushed_head" ]
git -C "$hub" update-ref refs/heads/feature "$branch_head"
# A merge on an earlier label deletes the branch while ship-pr is still checking.
for case in 'true|0|MERGED pull request 7: the merge workflow did it meanwhile' 'false|2|NOT MERGED: could not fetch main and the branch feature'; do
  IFS='|' read -r since expected message <<<"$case"
  MERGED_SINCE=$since MOVES="git -C $hub update-ref -d refs/heads/feature" ship "$expected" "$message" --confirm
  [ "$(paste -sd' ' "$CALLS")" = ready ]
  git -C "$hub" update-ref refs/heads/feature "$branch_head"
done
# Just after a push the API still names the old head, and only the pushed one's T0 check counts.
rm -f "$CALLS.stale"
STALE=3 ship 0 'MERGED pull request 7' --confirm
grep -Fq "ship-pr: $branch_head is pushed, but GitHub still names 0ld as the head" "$tmp/output"
grep -Fq "T0 check on GitHub passed for $branch_head" "$tmp/output"
[ "$(wc -l <"$CALLS.stale")" -eq 4 ]
rm -f "$CALLS.stale"
STALE=99 ship 1 "NOT MERGED: GitHub still names 0ld as the head, although $branch_head is pushed to feature" --confirm
[ ! -s "$CALLS" ]
[ ! -s "$CHECKS" ]
[ "$(wc -l <"$CALLS.stale")" -eq 14 ]
rm -f "$CALLS.stale"
CLOSED=1 STALE=1 ship 1 'NOT MERGED: pull request 7 was closed meanwhile' --confirm
[ ! -s "$CALLS" ]
git -C "$hub" update-ref -d refs/heads/feature
ship 1 'NOT MERGED: the branch feature is not on GitHub' --confirm
[ ! -s "$CALLS" ]
git -C "$hub" update-ref refs/heads/feature "$branch_head"
HEAD_REPO=Up/Project ship 0 'MERGED pull request 7' --confirm
: >"$CALLS"
: >"$CHECKS"
HEAD_REPO=stranger/project ship 2 'only branches of up/project can be merged here' --confirm
[ ! -s "$CALLS" ]
[ ! -s "$CHECKS" ]
BODY='No issue here' ship 1 'NOT MERGED: the description links no issue' --confirm
[ ! -s "$CALLS" ]
[ ! -s "$CHECKS" ]
BODY='This fixes the bug' ship 1 'NOT MERGED: the description links no issue' --confirm
BODY='Refs #3' ship 0 'MERGED' --confirm
"$root/tools/ship-pr.sh" --help | grep -Fq 'whose description links no issue'
BODY=$'Text\r\n\r\nRelated to #3' ship 0 'MERGED' --confirm
BODY='Bumps a package' LOGIN='dependabot[bot]' ship 0 'MERGED' --confirm
DRAFT=false LABEL='ready to merge' ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'unlabel label' ]
OUTCOME=refuse ship 1 'Not merged: no passing test:pr record' --confirm
! grep -Fq 'an old refusal' "$tmp/output" || { cat "$tmp/output" >&2; echo 'FAIL ship-pr answered with an old refusal' >&2; exit 1; }
grep -Fq 'NOT MERGED: pull request 7 was refused' "$tmp/output"
same_files='Not merged: merge-pr: main changed the same files after the label was added: a.ts (commit abc); run tools/ship-pr.sh'
OUTCOME=refuse REFUSALS=1 REFUSAL=$same_files ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label label' ]
MOVES_AFTER_LABEL=1 OUTCOME=refuse REFUSALS=1 REFUSAL=$same_files ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CHECKS")" = "$first_main $branch_head $second_main $branch_head --since $first_main --near" ]
git -C "$hub" update-ref refs/heads/main "$first_main"
rm -f "$CALLS.looks"
SLOW=1 OUTCOME=refuse REFUSALS=2 REFUSAL=$same_files ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label label label' ]
[ "$(wc -l <"$CALLS.looks")" -ge 2 ]
OUTCOME=refuse REFUSALS=1 REFUSAL='Not merged: merge-pr: GitHub refused the squash merge (HTTP 405) because main kept moving; nothing conflicts' ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label label' ]
# An old run's refusal that arrives during the check is not the answer to the new label.
MOVES='touch "$CALLS.old"' OLD_ANSWER=1 OUTCOME=silent ship 1 'no answer from the merge workflow within 0 s' --confirm --timeout 0
rm -f "$CALLS.old"
OUTCOME=silent ship 1 'no answer from the merge workflow within 0 s' --confirm --timeout 0
# A refusal about main moving retries only from the pull request's own branch (the mock reports none), so here it just fails.
OUTCOME=refuse REFUSAL='Not merged: GitHub refused the squash merge; rebase it' ship 1 'NOT MERGED' --confirm
# After a refusal about main moving, the updated branch waits for its own T0 check before the label is added again.
mkdir -p "$tmp/tools" "$tmp/repo"
cp "$root/tools/ship-pr.sh" "$root/tools/gh-list.sh" "$root/tools/t0-gate.sh" "$tmp/tools"
rebased_head=$(commit rebased)
printf '#!/bin/sh\necho update >>"$CALLS"\ngit -C "%s" update-ref refs/heads/feature "%s"\n' "$hub" "$rebased_head" >"$tmp/tools/open-pr.sh"
git -C "$tmp/repo" init -q -b feature
git -C "$tmp/repo" -c user.name=Tester -c user.email=test@example.invalid commit -q --allow-empty -m head
root_before=$root
root=$tmp
cd "$tmp/repo"
OUTCOME=refuse REFUSAL=${same_files/a.ts/merge_behind_test.sh} ship 1 'NOT MERGED: pull request 7 was refused' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label label label label' ]
RETRY=$(git rev-parse HEAD) OUTCOME=refuse REFUSAL='Not merged: GitHub refused the squash merge; rebase it' \
  ship 1 'NOT MERGED: no passing T0 check on GitHub' --confirm --timeout 0
[ "$(paste -sd' ' "$CALLS")" = 'ready label update' ]
[ "$(paste -sd' ' "$CHECKS")" = "$first_main $branch_head $first_main $rebased_head" ] || { cat "$CHECKS" >&2; exit 1; }
git -C "$hub" update-ref refs/heads/feature "$branch_head"
root=$root_before
cd "$tmp/work"
NO_RECORD=1 ship 0 'warning: no test:pr record on this pull request' --confirm
[ -z "$(git for-each-ref refs/ship-pr)" ] || { git for-each-ref refs/ship-pr >&2; echo 'FAIL ship-pr left refs behind' >&2; exit 1; }
ALREADY_MERGED=true ship 0 'already merged' --confirm
[ ! -s "$CALLS" ]
ship 2 'whole number' --confirm --timeout soon
T0=failure ship 1 'NOT MERGED: no passing T0 check on GitHub' --confirm
grep -Fq "did not pass for $branch_head (failure): https://example.invalid/actions/runs/5/job/6" "$tmp/output"
[ "$(paste -sd' ' "$CALLS")" = ready ]
for at in 'api repos/up/project/pulls/7' /comments ready_for_review /check-runs '--jq .merged' 'labels[]'; do
  DOWN=2 DOWN_AT=$at ship 0 'MERGED pull request 7' --confirm
  [ "$(paste -sd' ' "$CALLS")" = 'ready label' ]
done
again='Run the same command again in a few minutes: tools/ship-pr.sh 7 --repo up/project --confirm'
for at in 'api repos/up/project/pulls/7' /comments ready_for_review /check-runs '--jq .merged' 'labels[]'; do
  DOWN=99 DOWN_AT=$at ship 2 "GitHub was down; nothing needs fixing. $again" --confirm
done
cat >"$tmp/bin/git" <<MOCK
#!/bin/sh
if [ "\$1" = ls-remote ]; then
  count=\$((\$(cat "\$DOWN_COUNT") + 1))
  if [ "\$count" -le "\$LS_DOWN" ]; then echo "\$count" >"\$DOWN_COUNT"; echo 'fatal: unable to access: The requested URL returned error: 503' >&2; exit 1; fi
fi
exec "$(command -v git)" "\$@"
MOCK
chmod +x "$tmp/bin/git"
hash -r
LS_DOWN=2 ship 0 'MERGED pull request 7' --confirm
LS_DOWN=99 ship 2 "GitHub was down; nothing needs fixing. $again" --confirm
[ ! -s "$CALLS" ]
rm "$tmp/bin/git"
hash -r
# A refusal is not an outage and stops the merge before the label; once the workflow is at work, it only waits for the next poll.
export DOWN_WITH='Forbidden (HTTP 403)'
DOWN=99 DOWN_AT='api repos/up/project/pulls/7' ship 2 'could not read the pull request (gh: Forbidden (HTTP 403))' --confirm
! grep -Fq 'GitHub was down' "$tmp/output" || { cat "$tmp/output" >&2; echo 'FAIL ship-pr called a refusal an outage' >&2; exit 1; }
DOWN=99 DOWN_AT=ready ship 2 'could not mark pull request 7 ready for review' --confirm
unlabelled
DRAFT=false LABEL='ready to merge' DOWN=99 DOWN_AT='-X DELETE' ship 2 'could not take the old label off' --confirm
unlabelled
DOWN=2 DOWN_AT='--jq .merged' ship 0 'MERGED pull request 7' --confirm
OUTCOME=refuse REFUSAL='Merged, but the clean-up after it failed' DOWN=999 DOWN_AT='--jq .merged' ship 1 'GitHub did not confirm it within 0 s' --confirm --timeout 0
unset DOWN_WITH
DRAFT=false LABEL='ready to merge' LOST=unlabel ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'unlabel unlabel label' ]
DRAFT=false LOST=label ship 0 'MERGED' --confirm
OUTCOME=refuse REFUSAL='Merge state unknown: GitHub was down, so this run cannot say' ship 1 "nothing needs fixing. $again" --confirm
OUTCOME=refuse REFUSAL='Not merged: merge-ready: GitHub was down: could not read the pull request' ship 1 "NOT MERGED: GitHub was down; nothing needs fixing. $again" --confirm

printf '%s\n' 'PASS ship-pr marks ready, relabels once, and reports the merge, the refusal, a red T0 check, a merge that would break main, the timeout or an outage'
