#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/repo"
git -C "$tmp/repo" init -q
git -C "$tmp/repo" -c user.name=Tester -c user.email=test@example.invalid commit -q --allow-empty -m initial

export REAL_GIT="$(command -v git)"
cat >"$tmp/bin/git" <<'MOCK'
#!/bin/sh
case "$*" in
  *' fetch '*)
    count=$(($(cat "$GIT_DOWN_COUNT" 2>/dev/null || echo 0) + 1))
    if [ "$count" -le "${GIT_DOWN:-0}" ]; then
      echo "$count" >"$GIT_DOWN_COUNT"; echo "fatal: unable to access 'https://x/': The requested URL returned error: 503" >&2; exit 128
    fi
    exit 0 ;;
  *' worktree add '*) exit "${WORKTREE_RC:-0}" ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
MOCK
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  *${DOWN_AT:-none}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "$DOWN" ]; then echo "$count" >"$DOWN_COUNT"; echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; fi ;;
esac
case "$*" in
  *"/${BROKEN:-none}?per_page=100"|*"/${BROKEN:-none}") echo '[{"message":"Server Error"}]' ;;
  'api repos/upstream/project/pulls/42')
    [ "${BROKEN:-}" != pull ] || exit 1
    sha=head
    label='ready to merge' merged=${MERGED:-false}
    [ ! -e "$T0_READ" ] || case "${MEANWHILE:-}" in moved) sha=moved ;; merged) merged=true ;; unlabelled) label=other ;; esac
    jq -n --arg sha "$sha" --argjson draft "$DRAFT" --argjson merged "$merged" --arg label "$label" --arg body "$BODY" --arg login "$LOGIN" --arg title "${TITLE:-fix: a change}" \
      '{labels:[{name:$label}],title:$title,draft:$draft,merged:$merged,body:$body,user:{login:$login},head:{ref:"feature",sha:$sha,repo:{full_name:(env.HEAD_REPO // "upstream/project")}}}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100')
    jq -n --arg f "$FILE" '[[{filename:$f}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    [ -e "$T0_READ" ] || { echo 'the reviews were read before the wait for T0' >&2; exit 1; }
    jq -n --arg verdict "$VERDICT" --arg sha "$REVIEWED" --arg prefix "${PREFIX-Verdict: }" \
      '[[{state:"COMMENTED",commit_id:"older",body:"Verdict: no blocking findings\nIndependent agent review: a separate agent",author_association:"OWNER"},
         {state:"COMMENTED",commit_id:$sha,body:($prefix + $verdict + (if env.ATTEST == "0" then "" else "\nIndependent agent review: a separate agent" end)),author_association:"OWNER"},
         {state:"COMMENTED",commit_id:"head",body:"Verdict: no blocking findings",author_association:"NONE"}]]' ;;
  'api --paginate --slurp repos/upstream/project/issues/42/comments?per_page=100')
    jq -n --arg record "$RECORD" --arg who "${RECORD_BY:-OWNER}" --arg older "$OLDER" \
      '[[{body:$older,author_association:"OWNER"},
         {body:"a plain comment",author_association:"OWNER"}],
        [{body:$record,author_association:$who}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits?per_page=100')
    jq -n --arg m "$MESSAGE" --arg e "$EMAIL" '[[{commit:{message:$m,author:{email:$e},committer:{email:env.COMMITTER}}}]]' ;;
  'api --paginate --slurp repos/upstream/project/issues/42/events?per_page=100')
    jq -n --arg label "${EVENT_LABEL:-ready to merge}" '[[{event:"labeled",created_at:"2026-01-01T00:00:00Z",label:{name:$label}}],
      [{event:"labeled",created_at:"2026-01-02T00:00:00Z",label:{name:$label}},{event:"labeled",created_at:"2026-01-03T00:00:00Z",label:{name:"bug"}},{event:"closed",created_at:"2026-01-04T00:00:00Z"}]]' ;;
  'api repos/upstream/project/pulls/42 --jq .head.sha') echo head ;;
  'api repos/upstream/project/commits/head/check-runs?filter=all&per_page=100')
    : >"$T0_READ"
    [ "${T0:-}" != unreadable ] || { echo 'gh: Forbidden (HTTP 403)' >&2; exit 1; }
    jq -n --arg c "${T0:-success}" '{check_runs:[{id:1,name:"T0",status:"completed",conclusion:$c,app:{slug:"github-actions"},html_url:"https://example.invalid/actions/runs/5/job/6"}]}' ;;
  'api repos/upstream/project/commits/head/check-runs?per_page=100') echo '{"check_runs":[]}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >"$MERGE_ARGS"\n' >"$tmp/merge-pr.sh"
chmod +x "$tmp/bin/git" "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" MERGE_PR_SCRIPT="$tmp/merge-pr.sh" MERGE_ARGS="$tmp/args" GIT_DOWN_COUNT="$tmp/git-down" T0_READ="$tmp/t0-read"

expect() {
  local expected=$1 message=$2
  local status=0
  rm -f "$MERGE_ARGS" "$T0_READ"
  (cd "$tmp/repo" && "$root/tools/merge-ready-pr.sh" 42 --repo upstream/project --confirm) >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output" "$MERGE_ARGS" 2>/dev/null; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-ready: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}

tested=cccccccccccccccccccccccccccccccccccccccc
patch=dddddddddddddddddddddddddddddddddddddddd
export COMMITTER=noreply@github.com EMAIL=person@example.invalid MESSAGE='fix: a change' DRAFT=false LOGIN=jannelaiho BODY='Closes #7' FILE=src/a.ts VERDICT='no blocking findings' REVIEWED=head
export OLDER=$'<!-- test:pr record -->\n- Tested: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`\n- Patch: `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`'
export RECORD=$'<!-- test:pr record -->\r\n`npm run test:pr` passed.\r\n\r\n- Tested: `'$tested$'`\r\n- Patch: `'$patch$'`\r\n- Selection: `smoke`'
expect 0 "--reviewed-sha head --tested-sha $tested --tested-patch $patch --same-account-agent-review --confirm"
grep -Fq -- "--labelled-at 1767312000 " "$MERGE_ARGS"
FILE=README.md expect 0 '--labelled-at'
EVENT_LABEL=other expect 2 'merge-ready: GitHub lists no time at which the "ready to merge" label was added'
[ ! -e "$MERGE_ARGS" ]
RECORD_BY=NONE expect 0 '--tested-sha aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --tested-patch bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
RECORD=$'<!-- test:pr record -->\n- Tested: `'$tested'`' expect 0 "--tested-sha $tested --same-account-agent-review"
RECORD='- Tested: `'$tested'`' expect 0 '--tested-sha aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
DRAFT=true expect 3 'is a draft'
# A fork's head is never merged by the label or workflow path; a maintainer takes it with tools/fork-pr.sh.
HEAD_REPO=Upstream/Project expect 0 '--reviewed-sha head'
HEAD_REPO=stranger/project expect 3 'only branches of upstream/project can be merged here'
MERGED=true expect 0 'already merged; nothing to do'
MERGED=true DRAFT=true expect 0 'already merged; nothing to do'
FILE=.github/workflows/x.yml expect 3 'may not change workflows'
BODY=$'Closes #7\n- [x] `npm run test:pr` passed' OLDER= RECORD='a plain comment' expect 3 'no passing test:pr record'
BODY='- [x] `npm run test:pr` passed on the head commit' expect 3 'links no issue'
BODY=$'Fixes: #7\n- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --tested-sha'
BODY='- [x] `npm run test:pr` passed, see #7' expect 3 'links no issue'
FILE=README.md BODY='' expect 3 'links no issue'
BODY=$'Related to #7\n- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --tested-sha'
LOGIN='dependabot[bot]' BODY='- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --tested-sha'
VERDICT='blocking findings' expect 3 "latest review's verdict is blocking findings; fix them, then post a delta review"
PREFIX='**Verdict:** ' expect 0 '--reviewed-sha head --tested-sha'
for body in 'blocking findings: it says "Verdict: no blocking findings"' $'blocking findings\nVerdict: no blocking findings' '2 blocking findings' $'no blocking findings\n\nVerdict: blocking findings'; do
  VERDICT=$body expect 3 "verdict is blocking findings"
done
PREFIX='**Verdict**: ' expect 0 '--reviewed-sha head --tested-sha'
PREFIX=$'## Independent review of head\n\n> **Verdict: ' expect 0 '--reviewed-sha head --tested-sha'
PREFIX='The author claims Verdict: ' expect 3 "verdict is blocking findings"
PREFIX='**Verdict:** ' VERDICT='blocking findings' expect 3 "verdict is blocking findings"
PREFIX='Looks fine: ' REVIEWED=newest expect 0 '--reviewed-sha older --rebased-after-review'
MESSAGE=$'fix: a change\n\nCo-authored-by: Bot <bot@example.invalid>' expect 3 'Co-authored-by trailer'
MESSAGE=$'fix: a change\n\nClaude-Session: https://example.invalid/s' expect 3 'Claude-Session trailer'
EMAIL=claude@anthropic.com expect 3 'authored or committed by an agent'
EMAIL=noreply@anthropic.com expect 3 'authored or committed by an agent'
COMMITTER=noreply@anthropic.com expect 3 'authored or committed by an agent'
EMAIL=198982749+Copilot@users.noreply.github.com expect 3 'authored or committed by an agent'
EMAIL='209825114+claude[bot]@users.noreply.github.com' expect 3 'authored or committed by an agent'
FILE=README.md MESSAGE=$'docs: a change\n\nCo-authored-by: Bot <bot@example.invalid>' expect 3 'Co-authored-by trailer'
FILE=.claude/settings.json OLDER= RECORD='' expect 3 'no passing test:pr record'
REVIEWED=older expect 0 '--reviewed-sha older --rebased-after-review'
FILE=README.md BODY='Resolves #7' VERDICT='blocking findings' expect 0 '--reviewed-sha head --docs-only --confirm'
TITLE='Fix a change' expect 3 'is not a "type: summary" commit subject'
TITLE='fix(scope): a change' expect 3 'is not a "type: summary" commit subject'
TITLE='feat: ' expect 3 'is not a "type: summary" commit subject'
TITLE='fix: written by an AI' expect 3 'credits an AI as author'
TITLE='fix: made with Claude Code' expect 3 'credits an AI as author'
TITLE='fix: generated with a tool' expect 3 'credits an AI as author'
FILE=README.md TITLE='docs: tighten CLAUDE.md checks' expect 0 '--docs-only'
FILE=README.md TITLE='docs: split the agent-testing notes' expect 0 '--docs-only'
TITLE='feat: smarter AI drivers' expect 0 '--reviewed-sha head --tested-sha'
TITLE='fix: aim at the main road' expect 0 '--reviewed-sha head --tested-sha'
FILE=README.md TITLE='docs: tidy the guide' expect 0 '--docs-only'
FILE=README.md TITLE='Tidy the guide' expect 3 'is not a "type: summary" commit subject'
# One refusal lists every unmet requirement, not just the first.
BODY='no link' FILE=game/a.ts OLDER= RECORD='' VERDICT='blocking findings' expect 3 'links no issue'
grep -Fq 'no passing test:pr record' "$tmp/output"
grep -Fq 'verdict is blocking findings' "$tmp/output"
# A clean review without the independence attestation is refused with its own message.
ATTEST=0 expect 3 'lacks the line "Independent agent review'
printf '%s\n' 'PASS merge-when-ready leaves merged pull requests alone and refuses drafts, workflow changes, unlinked issues, AI trailers, missing test:pr records, outsiders and blocking verdicts, with or without bold'
export GH_RETRY_SECONDS=0 DOWN_COUNT="$tmp/down"
BROKEN=comments expect 2 'merge-ready: GitHub was down: could not read repos/upstream/project/issues/42/comments?per_page=100 (GitHub did not answer with a list)'
# the workflow comments only the last "merge-ready:" line
grep '^merge-ready: ' "$tmp/output" | tail -1 | grep -q 'GitHub was down' || {
  echo 'FAIL a later line hid the name of the failed GitHub call' >&2; exit 1; }
T0=failure expect 3 'merge-ready: the T0 check on GitHub did not pass for head (failure)'
[ ! -e "$MERGE_ARGS" ]
T0=unreadable expect 2 'merge-ready: could not read the T0 check'
[ ! -e "$MERGE_ARGS" ]
MEANWHILE=moved expect 3 'merge-ready: the head moved during the wait for the T0 check'
[ ! -e "$MERGE_ARGS" ]
MEANWHILE=unlabelled expect 3 'merge-ready: the "ready to merge" label was taken off'
[ ! -e "$MERGE_ARGS" ]
MEANWHILE=merged expect 0 'was merged during the wait'
[ ! -e "$MERGE_ARGS" ]
BROKEN=pull expect 2 'merge-ready: could not read the pull request'
for at in 'api repos/upstream/project/pulls/42' /files '/commits?' /check-runs /events /comments /reviews; do
  echo 0 >"$DOWN_COUNT"
  DOWN=2 DOWN_AT=$at expect 0 "--reviewed-sha head --tested-sha $tested --tested-patch $patch"
done
echo 0 >"$DOWN_COUNT"
DOWN=99 DOWN_AT=/reviews expect 2 'merge-ready: GitHub was down: could not read repos/upstream/project/pulls/42/reviews (gh: Service Unavailable (HTTP 503))'
[ ! -e "$MERGE_ARGS" ]
GIT_DOWN=2 expect 0 "--reviewed-sha head --tested-sha $tested"
rm -f "$GIT_DOWN_COUNT"
GIT_DOWN=99 expect 2 'merge-ready: GitHub was down: could not fetch the tested commit'
WORKTREE_RC=1 expect 1 'merge-ready: stopped by an unexpected error'
echo 'PASS a short outage is retried and a failed GitHub reply is named, never a refusal without a reason'
