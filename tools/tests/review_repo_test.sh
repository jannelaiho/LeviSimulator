#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >>"$GH_CALLS"
case "$*" in
  'api repos/upstream/project/pulls/42 --jq .head.sha') echo abcdef1234567 ;;
  'api repos/upstream/project/pulls/42 --jq .head.ref') echo some-branch ;;
  'api repos/upstream/project/pulls/42 --jq .base.ref') echo "${BASE_REF:-main}" ;;
  'api repos/upstream/project/compare/parent-branch...abcdef1234567 --jq .merge_base_commit.sha') echo "${COMPARED:-}" ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100') echo '[[]]' ;;
  'api repos/upstream/project/pulls/42')
    printf '%s\n' '{"html_url":"u","base":{"ref":"main"},"head":{"ref":"feature","sha":"abcdef1234567"}}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    echo '[[{"state":"COMMENTED","commit_id":"old","body":"Verdict: blocking findings"}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/43/files?per_page=100') cat "$BIG" ;;
  'api repos/upstream/project/pulls/43')
    printf '%s\n' '{"html_url":"u","base":{"ref":"main"},"head":{"ref":"feature","sha":"abcdef1234567"}}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/43/reviews') echo '[[]]' ;;
  'api repos/upstream/project/pulls/42/reviews --input - --jq .html_url') cat >"$POSTED"; echo review-link ;;
  'api repos/{owner}/{repo} --jq '*) echo upstream/project ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/gh"
export REVIEW_PR_RETRY_DELAY=0 PATH="$tmp/bin:$PATH" GH_CALLS="$tmp/calls" POSTED="$tmp/posted" BIG="$tmp/big.json"
printf '%s\n' '{"commit_id":"abcdef1234567","event":"COMMENT","body":"## Independent review of abcdef1\n\nVerdict: no blocking findings\nIndependent agent review: a separate agent"}' >"$tmp/review.json"
handoff=$("$root/tools/review-pr.sh" handoff 42 --repo upstream/project)
grep -Fq 'Follow-up review after old' <<<"$handoff"
grep -Fq 'git diff old abcdef1234567' <<<"$handoff"
grep -Fq '"## Independent review of abcdef1234567"' <<<"$handoff"
grep -Fq 'Verdict: no blocking findings' <<<"$handoff"
re=$("$root/tools/review-pr.sh" handoff 42 --repo upstream/project --re-review)
grep -Fq 'Follow-up review after old' <<<"$re"
defaulted=$("$root/tools/review-pr.sh" handoff 42)
grep -Fq 'Follow-up review after old' <<<"$defaulted"
[[ $("$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.json" --confirm) == review-link ]]
grep -Fq 'api repos/upstream/project/pulls/42' "$GH_CALLS"
grep -Fq 'api repos/upstream/project/pulls/42/reviews' "$GH_CALLS"
printf '%s\n' '## Independent review of abcdef1234567' '' 'Verdict: no blocking findings, see `run()`' 'Independent agent review: a separate agent' >"$tmp/review.md"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.md" --confirm
jq -e '.commit_id == "abcdef1234567" and .event == "COMMENT" and (.body | contains("see `run()`"))' "$POSTED" >/dev/null
printf '%s\n' '{"commit_id": "abcdef1234567", "body": "broken' 'line"}' >"$tmp/broken.json"
! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/broken.json" --confirm 2>"$tmp/err"
grep -Fq 'is not valid JSON' "$tmp/err"
printf '%s\n' 'Verdict: no blocking findings' >"$tmp/bare.md"
! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/bare.md" --confirm 2>"$tmp/err"
grep -Fq 'Independent agent review' "$tmp/err"
printf '%s\n' '## Independent review of 1111111' '' 'Verdict: blocking findings' 'Independent agent review: a separate agent' >"$tmp/stale.md"
! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/stale.md" --confirm 2>"$tmp/err"
grep -Fq 'pull request head is now' "$tmp/err"
printf '%s\n' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/nohash.md"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/nohash.md" --confirm 2>"$tmp/err"
jq -e '.commit_id == "abcdef1234567" and (.body | startswith("## Independent review of abcdef1234567\n\nVerdict: no blocking findings\n"))' "$POSTED" >/dev/null
printf '%s\n' '{"commit_id":"abcdef1234567","event":"COMMENT","body":"Verdict: no blocking findings\nIndependent agent review: a separate agent","comments":[{"path":"a","line":1}]}' >"$tmp/nohash.json"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/nohash.json" --confirm 2>"$tmp/err"
jq -e '(.body | startswith("## Independent review of abcdef1234567\n\nVerdict:")) and .comments[0].line == 1' "$POSTED" >/dev/null
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.json" --confirm
jq -e '.body | startswith("## Independent review of abcdef1\n\nVerdict:")' "$POSTED" >/dev/null
printf '%s\n' '## Independent review of <hash>' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/placeholder.md"
! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/placeholder.md" --confirm 2>"$tmp/err"
grep -Fq 'does not name a commit' "$tmp/err"
for heading in '## Independent review: 1111111' '## Independent re-review of 1111111' '## Delta review of 1111111' '> ## Independent review of 1111111' 'Reviewed commit 1111111' 'Follow-up review of 1111111' 'Independent review: 1111111' 'Reviewed: `1111111`' '## 1111111' '<h2>Independent review of 1111111</h2>' 'Head: 1111111AB'; do
  printf '%s\n' "$heading" '' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/stale-words.md"
  : >"$POSTED"
  ! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/stale-words.md" --confirm 2>"$tmp/err" || { echo "FAIL posted: $heading" >&2; exit 1; }
  [[ ! -s $POSTED ]]
done
{ cat "$tmp/nohash.md"; echo '**Checked:** abcdef1'; } >"$tmp/names-head.md"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/names-head.md" --confirm 2>"$tmp/err"
for order in '1111111 abcdef1' 'abcdef1 1111111'; do
  { cat "$tmp/nohash.md"; echo "Checked $order"; } >"$tmp/names-both.md"
  : >"$POSTED"
  "$root/tools/review-pr.sh" post 42 --repo upstream/project --body-file "$tmp/names-both.md" --confirm 2>"$tmp/err"
  jq -e '.body | startswith("## Independent review of abcdef1234567\n")' "$POSTED" >/dev/null
done
# A review of a stacked pull request records the commit it was compared with; one against main records nothing.
compared=0123456789abcdef0123456789abcdef01234567
for file in nohash.md nohash.json; do
  BASE_REF=parent-branch COMPARED=$compared "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/$file" --confirm 2>"$tmp/err"
  jq -e --arg line "<!-- reviewed against: $compared -->" '.body | rtrimstr("\n") | endswith("\n" + $line)' "$POSTED" >/dev/null
done
{ cat "$tmp/nohash.md"; printf '<!-- reviewed against: %s -->\n' "$compared"; } >"$tmp/copied.md"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/copied.md" --confirm 2>"$tmp/err"
jq -e '.body | contains("reviewed against") | not' "$POSTED" >/dev/null
! BASE_REF=parent-branch "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/nohash.md" --confirm 2>"$tmp/err"
grep -Fq 'did not name the commit' "$tmp/err"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/stale.md" --confirm --force >/dev/null
# A pull request with thousands of long file names must not overflow the argument limit.
jq -n '[[range(0;4000) | {filename: ("game/src/" + ("d" * 80) + "/" + tostring + ".ts"), additions: 1, deletions: 0}]]' >"$tmp/big.json"
"$root/tools/review-pr.sh" handoff 43 --repo upstream/project | grep -Fq 'Initial independent review of abcdef1234567'
if "$root/tools/review-pr.sh" handoff 43 --repo upstream/project --re-review 2>"$tmp/re.err"; then exit 1; fi
grep -Fq -- '--re-review needs an earlier review' "$tmp/re.err"
printf '%s\n' 'PASS review handoff and submission target upstream explicitly, and a Markdown review is posted on the head, with its heading added when missing'
