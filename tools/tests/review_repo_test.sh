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
  'api repos/upstream/project/pulls/42 --jq .head.sha') echo "${HEAD_SHA:-abcdef1234567}" ;;
  'api repos/upstream/project/pulls/42 --jq .head.ref') echo some-branch ;;
  'api --paginate --slurp repos/upstream/project/pulls?state=open&base=main&per_page=100') echo '[[]]' ;;
  'api repos/upstream/project/pulls/42 --jq .base.ref') echo "${BASE_REF:-main}" ;;
  'api repos/upstream/project/compare/parent-branch...abcdef1234567 --jq .merge_base_commit.sha') echo "${COMPARED:-}" ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100') echo '[[]]' ;;
  'api repos/upstream/project/pulls/42')
    sha=abcdef1234567
    [ -z "${LAG:-}" ] || [ "$(grep -cx 'api repos/upstream/project/pulls/42' "$GH_CALLS")" -gt "$LAG" ] || sha=0ld0000
    printf '{"html_url":"u","state":"%s","base":{"ref":"main"},"head":{"ref":"claude/a#b","sha":"%s","repo":{"full_name":"fork/project"}}}\n' "${STATE:-open}" "$sha" ;;
  'api repos/fork/project/git/ref/heads/claude/a%23b --jq .object.sha') [ -z "${NO_REF:-}" ] || exit 1; echo abcdef1234567 ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    [ -z "${REVIEWS:-}" ] || { printf '%s\n' "$REVIEWS"; exit; }
    printf '[[{"state":"COMMENTED","commit_id":"%s","author_association":"OWNER","body":"Verdict: blocking findings"}]]\n' "${REVIEWED_SHA:-old}" ;;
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
# Right after a push the pull request can still show the head before it.
: >"$GH_CALLS"
caught=$(LAG=2 "$root/tools/review-pr.sh" handoff 42 --repo upstream/project)
grep -Fq '"## Independent review of abcdef1234567"' <<<"$caught"
: >"$GH_CALLS"
if LAG=9 REVIEWED_SHA=0ld0000 "$root/tools/review-pr.sh" handoff 42 --repo upstream/project >"$tmp/lag.out" 2>"$tmp/lag.err"; then
  echo 'FAIL a handoff was given for a head older than the push' >&2; exit 1
fi
[[ ! -s $tmp/lag.out ]]
grep -Fq 'the branch is at abcdef1234567 but the pull request still shows 0ld0000' "$tmp/lag.err"
NO_REF=1 "$root/tools/review-pr.sh" handoff 42 --repo upstream/project >/dev/null 2>"$tmp/lag.err"
grep -Fq 'could not check' "$tmp/lag.err"
: >"$GH_CALLS"
STATE=closed "$root/tools/review-pr.sh" handoff 42 --repo upstream/project >/dev/null
! grep -Fq 'git/ref' "$GH_CALLS" || exit 1
re=$("$root/tools/review-pr.sh" handoff 42 --repo upstream/project --re-review)
grep -Fq 'Follow-up review after old' <<<"$re"
stranger=$(REVIEWS='[[{"state":"COMMENTED","commit_id":"old","author_association":"OWNER","body":"Verdict: blocking findings"},
  {"state":"COMMENTED","commit_id":"abcdef1234567","author_association":"NONE","body":"Verdict: no blocking findings"}]]' \
  "$root/tools/review-pr.sh" handoff 42 --repo upstream/project)
grep -Fq 'Follow-up review after old' <<<"$stranger" || { echo 'FAIL a review by a stranger shortened the next review' >&2; exit 1; }
printf '%s\n' '## Independent review of abcdef1234567' '> Verdict: blocking findings' '' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/two.md"
if "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/two.md" --confirm 2>"$tmp/two.err"; then
  echo 'FAIL a review with two verdicts was posted' >&2; exit 1
fi
grep -Fq 'lines that disagree' "$tmp/two.err"
defaulted=$("$root/tools/review-pr.sh" handoff 42)
grep -Fq 'Follow-up review after old' <<<"$defaulted"
[[ $("$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.json" --confirm) == review-link ]]
grep -Fq 'api repos/upstream/project/pulls/42' "$GH_CALLS"
grep -Fq 'api repos/upstream/project/pulls/42/reviews' "$GH_CALLS"
printf '%s\n' '## Independent review of abcdef1234567' '' 'Verdict: no blocking findings, see `run()`' 'Independent agent review: a separate agent' >"$tmp/review.md"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/review.md" --confirm
jq -e '.commit_id == "abcdef1234567" and .event == "COMMENT" and (.body | contains("see `run()`"))' "$POSTED" >/dev/null
refused() {
  : >"$POSTED"
  ! "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$1" --confirm 2>"$tmp/err" || { echo "FAIL posted: $(cat "$1")" >&2; exit 1; }
  [[ ! -s $POSTED ]]
}
printf '%s\n' '{"commit_id": "abcdef1234567", "body": "broken' 'line"}' >"$tmp/broken.json"
refused "$tmp/broken.json"
grep -Fq 'is not valid JSON' "$tmp/err"
printf '%s\n' 'Verdict: no blocking findings' >"$tmp/bare.md"
refused "$tmp/bare.md"
grep -Fq 'Independent agent review' "$tmp/err"
printf '%s\n' '## Independent review of 1111111' '' 'Verdict: blocking findings' 'Independent agent review: a separate agent' >"$tmp/stale.md"
refused "$tmp/stale.md"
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
refused "$tmp/placeholder.md"
grep -Fq 'does not name a commit' "$tmp/err"
for heading in '## Independent review: 1111111' '## Independent re-review of 1111111' '## Delta review of 1111111' '> ## Independent review of 1111111' 'Reviewed commit 1111111' 'Follow-up review of 1111111' 'Independent review: 1111111' 'Reviewed: `1111111`' '## 1111111' '<h2>Independent review of 1111111</h2>' 'Head: 1111111AB'; do
  printf '%s\n' "$heading" '' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/stale-words.md"
  refused "$tmp/stale-words.md"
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
BASE_REF=parent-branch refused "$tmp/nohash.md"
grep -Fq 'did not name the commit' "$tmp/err"
"$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$tmp/stale.md" --confirm --force >/dev/null
# A review of the branch before main was merged in is accepted on the new head, and only then.
repo=$tmp/repo
git init -q -b main "$repo"
cd "$repo"
git config user.name t
git config user.email t@example.com
save() { git add -A && git commit -qm "$1" && git rev-parse HEAD; }
{ seq 1 40; seq 11 40; } >a.txt
echo b >b.txt
save base >/dev/null
git checkout -q -b some-branch
sed -i.bak '20s/.*/twenty/' a.txt && rm a.txt.bak
reviewed=$(save change)
git checkout -q main
sed -i.bak 's/^2$/two/' a.txt && rm a.txt.bak
save 'main moves' >/dev/null
git update-ref refs/remotes/origin/main HEAD
git checkout -q some-branch
git merge -q --no-edit main
merged=$(git rev-parse HEAD)
accepts() {
  : >"$POSTED"
  HEAD_SHA=$1 "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$2" --confirm >/dev/null 2>"$tmp/err" ||
    { echo "FAIL refused $2:" >&2; cat "$tmp/err" >&2; exit 1; }
  jq -e --arg sha "$1" '.commit_id == $sha' "$POSTED" >/dev/null
}
refuses() {
  : >"$POSTED"
  if HEAD_SHA=$1 "$root/tools/review-pr.sh" post 42 --repo upstream/project --review-file "$2" --confirm >/dev/null 2>"$tmp/err"; then
    echo "FAIL accepted $2 on $1" >&2
    exit 1
  fi
  [[ ! -s $POSTED ]]
  grep -Fq "$3" "$tmp/err" || { echo "FAIL refused $2 without \"$3\":" >&2; cat "$tmp/err" >&2; exit 1; }
}
printf '%s\n' "## Independent review of ${reviewed:0:9}" '' 'Verdict: no blocking findings' 'Independent agent review: a separate agent' >"$tmp/before-main.md"
accepts "$merged" "$tmp/before-main.md"
grep -Fq "the review is of $reviewed; the head $merged only took in main" "$tmp/err"
jq -Rs --arg sha "$reviewed" '{commit_id: $sha, event: "COMMENT", body: ., comments: [{path: "b.txt", line: 1}]}' "$tmp/before-main.md" >"$tmp/before-main.json"
accepts "$merged" "$tmp/before-main.json"
jq '.comments[0].path = "a.txt"' "$tmp/before-main.json" >"$tmp/moved-lines.json"
refuses "$merged" "$tmp/moved-lines.json" 'line numbers may be off'
REVIEWED_SHA=$merged refuses "$merged" "$tmp/before-main.md" 'already has a review of its own'
verdicts() {
  for verdict; do jq -n --arg sha "${verdict%% *}" --arg v "${verdict#* }" '{state: "COMMENTED", commit_id: $sha, author_association: (env.BY // "OWNER"), body: ("**Verdict**: " + ($v | split("|") | if .[1] then "\(.[0])\n## Independent review of \(.[1][0:9])" else .[0] end))}'; done | jq -sc '[.]'
}
found='blocking findings'
later=$(git commit-tree -p "$merged" -m "main moves again" "$merged^{tree}")
before=$(git rev-parse "$reviewed^")
REVIEWS=$(verdicts "$reviewed no $found" "$reviewed $found") refuses "$merged" "$tmp/before-main.md" 'the latest review found blocking problems'
REVIEWS=$(verdicts "$reviewed no $found" "$merged $found") refuses "$later" "$tmp/before-main.md" 'the latest review found blocking problems'
REVIEWS=$(verdicts "$merged $found") refuses "$later" "$tmp/before-main.md" 'the latest review found blocking problems'
REVIEWS=$(verdicts "$merged no $found|$reviewed" "$reviewed $found") refuses "$later" "$tmp/before-main.md" 'the latest review found blocking problems'
quoted="$found: it lacks the line Verdict: no $found"
REVIEWS=$(verdicts "$reviewed no $found" "$merged $quoted") refuses "$later" "$tmp/before-main.md" 'the latest review found blocking problems'
REVIEWS=$(verdicts "$merged $found" | jq -c --argjson late "$(BY=NONE verdicts "$merged no $found")" '. + $late') refuses "$later" "$tmp/before-main.md" 'the latest review found blocking problems'
REVIEWS=$(verdicts "$merged $found") refuses "$merged" "$tmp/before-main.md" 'already has a review of its own'
REVIEWS=$(verdicts "$reviewed $found" "$reviewed no $found") accepts "$merged" "$tmp/before-main.md"
REVIEWS=$(verdicts "$reviewed $found") accepts "$merged" "$tmp/before-main.md"
REVIEWS=$(verdicts "$before $found") accepts "$merged" "$tmp/before-main.md"
BASE_REF=parent-branch refuses "$merged" "$tmp/before-main.md" 'pull request head is now'
echo more >>b.txt
refuses "$(save 'a change nobody reviewed')" "$tmp/before-main.md" 'pull request head is now'
git checkout -q -b rewritten origin/main
sed -i.bak '20s/.*/twenty/' a.txt && rm a.txt.bak
refuses "$(save 'the same change, not on top of the reviewed commit')" "$tmp/before-main.md" 'pull request head is now'
git checkout -q -B some-branch "$reviewed"
git merge -q --no-commit --no-ff main
sed -i.bak -e '20s/.*/20/' -e '50s/.*/twenty/' a.txt && rm a.txt.bak
refuses "$(save 'a merge that moves the reviewed line to a twin place')" "$tmp/before-main.md" 'pull request head is now'
git checkout -q -B some-branch "$reviewed"
git merge -q --no-commit --no-ff main
echo slipped >>b.txt
refuses "$(save 'a merge that also changes something')" "$tmp/before-main.md" 'pull request head is now'
cd "$root"

# A pull request with thousands of long file names must not overflow the argument limit.
jq -n '[[range(0;4000) | {filename: ("game/src/" + ("d" * 80) + "/" + tostring + ".ts"), additions: 1, deletions: 0}]]' >"$tmp/big.json"
"$root/tools/review-pr.sh" handoff 43 --repo upstream/project | grep -Fq 'Initial independent review of abcdef1234567'
if "$root/tools/review-pr.sh" handoff 43 --repo upstream/project --re-review 2>"$tmp/re.err"; then exit 1; fi
grep -Fq -- '--re-review needs an earlier review' "$tmp/re.err"
printf '%s\n' 'PASS review handoff and submission target upstream explicitly, and a Markdown review is posted on the head, with its heading added when missing'
