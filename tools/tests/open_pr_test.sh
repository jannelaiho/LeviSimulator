#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/o"
g() { git -c user.name=Tester -c user.email=test@example.invalid "$@"; }
g init -q --bare -b main "$tmp/o/r.git"
g init -q -b main "$tmp/work"
cd "$tmp/work"
printf 'a\n' >file.txt
g add file.txt && g commit -qm initial && g remote add origin "$tmp/o/r.git" && g push -q origin main
g checkout -qb feature
printf 'feature\n' >file.txt && g commit -qam 'feat: a change'

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  *${DOWN_AT:-none}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "$DOWN" ]; then echo "$count" >"$DOWN_COUNT"; echo "gh: ${DOWN_WITH:-Service Unavailable (HTTP 503)}" >&2; exit 1; fi ;;
esac
case "$(printf '%s\n' "$*" | sed 's|repos/O/R|repos/o/r|')" in
  'api user --jq .login') echo me ;;
  'api repos/o/r/pulls?state=open&head=me:feature') if [ -n "${EXISTING:-}" ]; then printf '[%s]\n' "$EXISTING" | sed "s/HEADSHA/$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)/" | jq --arg base "${PR_BASE:-main}" 'map(.base = {ref: $base})'; else echo '[]'; fi ;;
  'api repos/{owner}/{repo} --jq '*) echo o/r ;;
  'api repos/o/r --jq .clone_url') echo "$REMOTE" ;;
  'api repos/o/r/issues/'*' --jq .number') echo 7 ;;
  'api repos/o/r/pulls -f title='*) for a; do case $a in body=@*) cp "${a#body=@}" "$POSTED" ;; esac; done; echo created; [ ! -f "$POSTED" ] || sed "${STORED:-}" "$POSTED" ;;
  'api -X PATCH repos/o/r/pulls/5 '*) for a; do case $a in body=@*) cp "${a#body=@}" "$POSTED" ;; esac; done; echo updated; [ ! -f "$POSTED" ] || sed "${STORED:-}" "$POSTED" ;;
  'api --paginate --slurp repos/o/r/pulls?state=open&base=main&per_page=100')
    jq -n '[[{number: 6, title: "fix: other", head: {ref: "other", repo: {full_name: "o/r"}}, updated_at: (now | todate)},
      {number: 5, title: "mine", head: {ref: "feature", repo: {full_name: "o/r"}}, updated_at: (now | todate)}]]' ;;
  'api --paginate --slurp repos/o/r/pulls?state=open&per_page=100')
    jq -n --arg body "${OTHER_BODY:-}" '[[{number: 8, html_url: "https://github.com/o/r/pull/8", body: null}], [{number: 9, html_url: "https://github.com/o/r/pull/9", body: $body}]]' ;;
  'api --paginate --slurp repos/o/r/pulls/5/reviews?per_page=100') printf '%s\n' "${REVIEWS:-[[]]}" ;;
  'api --paginate --slurp repos/o/r/pulls/6/reviews?per_page=100')
    echo '[[{"submitted_at": "2026-12-22T10:00:00Z", "author_association": "OWNER", "body": "Verdict: no blocking findings"}]]' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export GIT_COMMITTER_NAME=Tester GIT_COMMITTER_EMAIL=test@example.invalid PATH="$tmp/bin:$PATH" REMOTE="$tmp/o/r.git" POSTED="$tmp/posted" DOWN_COUNT="$tmp/down" GH_RETRY_SECONDS=0

run() {
  local expected=$1 status=0
  shift
  "$root/tools/open-pr.sh" --confirm --repo o/r "$@" >"$tmp/out" 2>&1 || status=$?
  [[ $status -eq $expected ]] || { cat "$tmp/out" >&2; echo "FAIL open-pr: expected exit $expected, got $status" >&2; exit 1; }
}

printf '%s\n' '<!-- claude-projects-attribution: {} -->' '_Requested by **Someone**_' '' '## What changed' 'A change.' >"$tmp/body.md"
run 2 --title 'feat: a change' --body-file "$tmp/body.md"
grep -Fq -- '--issue NUMBER' "$tmp/out"
run 2 --title 'Fix a change' --body-file "$tmp/body.md" --issue 7
grep -Fq -- 'is not a "type: summary" commit subject' "$tmp/out"

# Only a 404 means the issue is missing; an outage is retried, then named, and nothing is pushed.
down() { echo 0 >"$DOWN_COUNT"; }
unpushed() { [[ -z $(git ls-remote "$REMOTE" refs/heads/feature) ]] || { echo 'FAIL pushed after a failed read' >&2; exit 1; }; }
down; DOWN=99 DOWN_AT=issues/7 run 2 --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
grep -Fq 'open-pr: GitHub was down: could not read issue #7' "$tmp/out"
! grep -Fq 'does not exist' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an outage was called a missing issue' >&2; exit 1; }
unpushed
down; DOWN=99 DOWN_AT=issues/7 DOWN_WITH='Not Found (HTTP 404)' run 2 --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
grep -Fq 'issue #7 does not exist in o/r' "$tmp/out"
unpushed
down
! DOWN=99 DOWN_AT='{owner}/{repo}' "$root/tools/open-pr.sh" --confirm --title 'feat: a change' --body-file "$tmp/body.md" --issue 7 >"$tmp/out" 2>&1 || { echo 'FAIL opened without knowing the canonical repository' >&2; exit 1; }
grep -Fq 'role: GitHub was down: could not read the canonical repository' "$tmp/out"
! grep -Fq 'git remotes' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an outage was blamed on the git remotes' >&2; exit 1; }
unpushed

down; DOWN=2 DOWN_AT=issues/7 run 0 --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
"$root/tools/open-pr.sh" --confirm --title 'feat: a change' --body-file "$tmp/body.md" --issue 7 >"$tmp/out" 2>&1 ||
  { cat "$tmp/out" >&2; echo 'FAIL open-pr without --repo' >&2; exit 1; }
[[ $(sed -n 4p "$POSTED") = 'Closes #7' && $(sed -n 1p "$POSTED") = '<!-- claude-projects-attribution: {} -->' ]] ||
  { cat "$POSTED" >&2; echo 'FAIL the issue line is not right below the attribution' >&2; exit 1; }
[[ $(git rev-parse origin/feature 2>/dev/null || git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]]

# The remote is found whatever the letter case of its address, not guessed as the first one.
mkdir -p "$tmp/case/O" && ln -s "$tmp/o/r.git" "$tmp/case/O/R.git"
g init -q --bare "$tmp/decoy.git" && g remote add a-decoy "$tmp/decoy.git" && g remote set-url origin "$tmp/case/O/R.git"
for name in o/r O/R; do
  g --git-dir="$REMOTE" update-ref -d refs/heads/feature
  run 0 --repo "$name" --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
  [[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) && -z $(git ls-remote "$tmp/decoy.git") ]] ||
    { cat "$tmp/out" >&2; echo "FAIL pushed to another remote because of the letter case of $name" >&2; exit 1; }
done
g remote remove a-decoy && g remote set-url origin "$REMOTE"

# Another open pull request that closes the same issue is named, and this one still opens. A slice on either side, or another issue, is not.
twin() {
  local expected=$1 other=$2
  shift 2
  OTHER_BODY=$other run 0 --title 'feat: a change' --body-file "$tmp/body.md" "$@"
  [[ $(grep -c 'pull/9 already closes issue #7' "$tmp/out") = "$expected" && $(grep -c 'already closes' "$tmp/out") = "$expected" ]] && grep -Fxq created "$tmp/out" ||
    { cat "$tmp/out" >&2; echo "FAIL expected $expected warnings for: $other" >&2; exit 1; }
}
twin 1 $'Text.\r\nCloses #7\r\n' --issue 7
twin 1 'Closes #3, fixes: #7 and closes #7' --issue 5 --issue 7
twin 1 'Fixes #7' --issue 7
twin 1 'Resolves: #7' --issue 7
twin 0 'Closes #7' --issue 7 --relation related
twin 0 'Related to #7' --issue 7
twin 0 'Closes #77, discloses #7' --issue 7
cp "$tmp/body.md" "$tmp/kept.md"
printf '%s\n' 'Refs #7' >>"$tmp/body.md" && twin 0 'Closes #7'
printf '%s\n' 'This also fixes #7.' >>"$tmp/kept.md" && cp "$tmp/kept.md" "$tmp/body.md" && twin 1 'Closes #7' --issue 5
down; DOWN=99 DOWN_AT='pulls?state=open&per_page' run 0 --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
grep -Fq 'could not tell whether another open pull request closes the same issue' "$tmp/out"
grep -Fxq created "$tmp/out"

# Updating: a rewritten body without the issue line keeps the open pull request's.
export EXISTING="{\"number\":5,\"html_url\":\"u\",\"head\":{\"sha\":\"$(git rev-parse HEAD)\"},\"body\":\"x\\r\\nCloses #7\\r\\n\"}"
printf '%s\n' '## What changed' 'Better words.' '- [ ] `npm run test:pr` passed' >"$tmp/body.md"
run 0 --body-file "$tmp/body.md"
[[ $(head -n 1 "$POSTED") = 'Closes #7' ]] || { cat "$POSTED" >&2; echo 'FAIL the rewritten body lost its issue line' >&2; exit 1; }
! grep -Fq 'warning' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an unexpected warning' >&2; exit 1; }

# A body that brings its own issue lines keeps them, once, below the attribution.
printf '%s\n' '_Requested by **Someone** · [project thread](https://claude.ai/code/project/p?thread=t)_' '' 'Closes #8' 'Related to #9' '' 'Text, see https://claude.ai/code/session_1.' >"$tmp/body.md"
run 0 --body-file "$tmp/body.md"
[[ $(sed -n 1p "$POSTED") = '_Requested by **Someone**_' ]] && grep -Fq 'the description carries a claude.ai link' "$tmp/out" ||
  { cat "$POSTED" "$tmp/out" >&2; echo 'FAIL a claude.ai link stays on the Requested by line, or one elsewhere is not named' >&2; exit 1; }
printf '%s\n' '_Requested by **Someone** · [project thread](https://claude.ai/code/project/p?thread=t)_' '' 'Closes #8' 'Related to #9' '' 'Text.' >"$tmp/body.md"
run 0 --body-file "$tmp/body.md"
! grep -Fq 'claude.ai' "$POSTED" "$tmp/out" || { cat "$POSTED" "$tmp/out" >&2; echo 'FAIL a link taken off the Requested by line is still named' >&2; exit 1; }
printf '%s\n' '_Requested by Someone, [thread](https://claude.ai/code/project/p?thread=t)_' '' 'Closes #8' 'Related to #9' '' 'Text.' '' '---' '_Generated by [Claude Code](https://claude.ai/code)_' >"$tmp/body.md"
run 0 --body-file "$tmp/body.md"
[[ $(sed -n 1p "$POSTED") = '_Requested by Someone_' ]] && ! grep -Fq 'carries a claude.ai link' "$tmp/out" ||
  { cat "$POSTED" "$tmp/out" >&2; echo 'FAIL a name without bold is lost with its link, or the proxy footer is named' >&2; exit 1; }
printf '%s\n' '_Requested by **Someone** · [project thread](https://claude.ai/code/project/p?thread=t)_' '' 'Closes #8' 'Related to #9' '' 'Text.' >"$tmp/body.md"
run 0 --body-file "$tmp/body.md"
[[ $(grep -c '#[89]$' "$POSTED") = 2 && $(sed -n 3p "$POSTED") = "Closes #8" ]] || { cat "$POSTED" >&2; echo 'FAIL body issue lines' >&2; exit 1; }

# A rebase that conflicts is aborted, the branch is left alone, and the file is named.
g -C "$tmp" clone -q -b main "$REMOTE" other
(cd "$tmp/other" && printf 'main\n' >file.txt && g commit -qam 'fix: main' && g push -q origin main)
before=$(git rev-parse HEAD)
run 2 --title 'chore: t'
grep -Fq '  file.txt' "$tmp/out"
grep -Fq 'nothing was pushed' "$tmp/out"
[[ $(git rev-parse HEAD) = "$before" && ! -d .git/rebase-merge && ! -d .git/rebase-apply && -z $(git status --porcelain) ]] ||
  { echo 'FAIL a conflicting rebase was left behind' >&2; exit 1; }

# A pull request that goes into another base is named, and nothing is pushed or opened beside it.
PR_BASE=stack run 2 --no-rebase
grep -Fq '#5 goes into stack, not into main' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the other base is not named' >&2; exit 1; }
PR_BASE=stack run 2 --no-rebase --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
grep -Fq '#5 goes into stack' "$tmp/out"

# --no-rebase pushes the branch as it is; a branch rewritten by hand with the same patches is pushed with a lease.
run 0 --no-rebase --title 'chore: t'
g commit -q --amend -m 'feat: a change, reworded'
run 0 --no-rebase --title 'chore: t'
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]] || { cat "$tmp/out" >&2; echo 'FAIL rewritten branch not pushed' >&2; exit 1; }

# A commit pushed from elsewhere (a suggestion applied on GitHub) is never dropped by a rewritten local branch.
(cd "$tmp/other" && g fetch -q origin feature && g checkout -q -B feature FETCH_HEAD && printf 's\n' >s.txt && g add s.txt && g commit -qm 'fix: suggestion' && g push -q origin feature)
suggested=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
export EXISTING='{"number":5,"html_url":"u","head":{"sha":"HEADSHA"},"body":"Closes #7"}'
g commit -q --amend -m 'feat: rewritten again'
run 2 --no-rebase
g fetch -q origin feature && g checkout -q FETCH_HEAD && g checkout -q feature
run 2 --no-rebase
grep -Fq 'commits that are not in HEAD' "$tmp/out"
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$suggested" ]] || { echo 'FAIL the suggestion commit was overwritten' >&2; exit 1; }
# A clean rebase that changes the patch's context (main edited a line next to the branch's) is still pushed.
g fetch -q origin feature && g rebase -q FETCH_HEAD
run 0 --no-rebase
printf 'l1\nl2\nl3\nl4\nl5\n' >ctx.txt && g add ctx.txt && g commit -qm 'feat: ctx' && run 0 --no-rebase
sed -i.bak 's/l4/branch/' ctx.txt && rm ctx.txt.bak && g commit -qam 'feat: change l4' && run 0 --no-rebase
(cd "$tmp/other" && g fetch -q origin feature && g checkout -q -B m FETCH_HEAD~1 && sed -i.bak 's/l2/main/' ctx.txt && rm ctx.txt.bak && g commit -qam 'fix: l2' && g push -q -f origin m:main)
run 0
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) && $(sed -n 2p ctx.txt) = main ]] ||
  { cat "$tmp/out" >&2; echo 'FAIL a clean rebase with new context was not pushed' >&2; exit 1; }
run 0 --no-rebase --issue 9
grep -Fq -- '--issue is ignored without --body-file' "$tmp/out"

# A push that changes the agent rules after a clean review says that the review is gone; other changes do not.
export EXISTING='{"number":5,"html_url":"u","head":{"sha":"HEADSHA"},"body":"Closes #7"}'
review() { printf '[[{"author_association":"OWNER","commit_id":"%s","body":"Verdict: %s"}]]' "$(git rev-parse HEAD)" "$1"; }
edit() { mkdir -p "$(dirname "$1")" && printf '%s\n' "$RANDOM $1" >>"$1" && g add -f "$1" && g commit -qm 'docs: a note'; }
left_behind() {
  local expected=$1
  REVIEWS=$2 run 0 --no-rebase
  [[ $(grep -c 'so it no longer counts' "$tmp/out") = "$expected" ]] ||
    { cat "$tmp/out" >&2; echo "FAIL expected $expected warnings: $3" >&2; exit 1; }
}
clean=$(review 'no blocking findings')
edit docs/notes.md; left_behind 0 "$clean" 'an ordinary document'
edit .claude/skills/look/SKILL.md; left_behind 1 "$clean" 'a skill'
clean=$(review 'no blocking findings')
edit CLAUDE.md; g push -q origin feature; left_behind 1 "$clean" 'CLAUDE.md, pushed by hand'
g revert --no-edit HEAD >/dev/null; left_behind 0 "$clean" 'an edit taken back'
blocked=$(review 'blocking findings')
edit game/AGENTS.md; left_behind 0 "$blocked" 'no clean review'
echo 0 >"$DOWN_COUNT"; DOWN=99 DOWN_AT=pulls/5/reviews left_behind 0 "$clean" 'unreadable reviews'
grep -Fq 'could not tell whether this push leaves a review behind' "$tmp/out"
unset REVIEWS

# --merge-main merges the base in with a plain push and never rewrites the branch; a conflict aborts and names the file.
(cd "$tmp/other" && printf 'x\n' >other.txt && g add other.txt && g commit -qm 'chore: other' && g push -q -f origin m:main)
before=$(git rev-parse HEAD)
GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 0 --merge-main
[[ $(git rev-parse HEAD^1) = $before && $(git cat-file -p HEAD | grep -c '^parent') = 2 && -f other.txt ]] ||
  { cat "$tmp/out" >&2; echo 'FAIL --merge-main did not merge the base in' >&2; exit 1; }
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]]
(cd "$tmp/other" && sed -i.bak 's/l4/clash/' ctx.txt && rm ctx.txt.bak && g commit -qam 'fix: l4' && g push -q -f origin m:main)
before=$(git rev-parse HEAD)
GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 2 --merge-main
grep -Fq 'ctx.txt' "$tmp/out"
[[ $(git rev-parse HEAD) = "$before" && ! -f .git/MERGE_HEAD && -z $(git status --porcelain) ]] ||
  { echo 'FAIL a conflicting --merge-main was left behind' >&2; exit 1; }

# A clash in import lines alone is joined and committed as the person; one in another file beside it still aborts.
start=$before
main_before=$(git -C "$tmp/other" rev-parse HEAD)
g commit -q --allow-empty -m 'chore: start' && printf 'import { x } from "./x";\nimport { f } from "./f";\n\nexport const a = f;\n' >imp.ts && g add imp.ts
g commit -qm 'feat: import'
(cd "$tmp/other" && g reset -q --hard HEAD~1 && printf 'import { x } from "./x";\nimport { m } from "./m";\n\nexport const b = m;\n' >imp.ts && g add imp.ts && g commit -qm 'feat: both added' && g push -q -f origin m:main)
before=$(git rev-parse HEAD)
GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 2 --merge-main
[[ $(git rev-parse HEAD) = "$before" && -z $(git status --porcelain) ]]
g reset -q --hard "$start"
(cd "$tmp/other" && g reset -q --hard HEAD~1 && printf 'import { x } from "./x";\n\nexport const a = x;\n' >imp.ts && g add imp.ts && g commit -qm 'feat: imports' && g push -q -f origin m:main)
GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 0 --merge-main
printf 'import { x } from "./x";\nimport { f } from "./f";\n\nexport const a = x;\n' >imp.ts && g commit -qam 'feat: import'
(cd "$tmp/other" && printf 'import { x } from "./x";\nimport { m } from "./m";\n\nexport const a = x;\n' >imp.ts && g commit -qam 'feat: other import' && g push -q -f origin m:main)
before=$(git rev-parse HEAD)
printf '#!/bin/sh\nexit 1\n' >.git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 2 --merge-main
grep -Fq 'joined, but the merge could not be committed' "$tmp/out"
[[ $(git rev-parse HEAD) = "$before" && ! -f .git/MERGE_HEAD && -z $(git status --porcelain) ]]
rm .git/hooks/pre-commit
mkdir -p game
(cd game && GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid run 0 --merge-main)
grep -Fq 'joined the import lines of both sides' "$tmp/out"
grep -Fxq '  imp.ts' "$tmp/out"
printf 'import { x } from "./x";\nimport { m } from "./m";\nimport { f } from "./f";\n\nexport const a = x;\n' | diff - imp.ts
[[ $(git rev-parse HEAD^1) = "$before" && $(git cat-file -p HEAD | grep -c '^parent') = 2 && $(git log -1 --format=%B) != *'#'* && ! -f .git/MERGE_HEAD && -z $(git status --porcelain) ]]
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]]
g reset -q --hard "$start"
(cd "$tmp/other" && g reset -q --hard "$main_before" && g push -q -f origin m:main)
g push -q -f origin feature

# A new description alone leaves a branch that is behind as it is; asking for the merge, or a conflict, does not.
(cd "$tmp/other" && g reset -q --hard HEAD~1 && printf 'y\n' >behind.txt && g add behind.txt && g commit -qm 'chore: behind' && g push -q -f origin m:main)
export GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid
before=$(git rev-parse HEAD)
run 0 --body-file "$tmp/body.md"
grep -Fq 'note: only the title or description changes; the branch itself is behind main' "$tmp/out" || { echo 'FAIL a branch left behind main is not mentioned' >&2; exit 1; }
[[ $(git rev-parse HEAD) = "$before" && ! -f behind.txt ]] || { echo 'FAIL a new description moved the branch' >&2; exit 1; }
(cd "$tmp/other" && sed -i.bak 's/l4/clash/' ctx.txt && rm ctx.txt.bak && g commit -qam 'fix: l4 again' && g push -q -f origin m:main)
run 2 --body-file "$tmp/body.md"
grep -Fq 'ctx.txt' "$tmp/out"
(cd "$tmp/other" && g reset -q --hard HEAD~1 && g push -q -f origin m:main)
run 0 --body-file "$tmp/body.md" --merge-main
[[ $(git rev-parse HEAD) != "$before" && -f behind.txt ]] || { echo 'FAIL --merge-main was ignored with a new description' >&2; exit 1; }

# A detached HEAD that sits at exactly one local branch is published as that branch; with none, the error names --branch.
g checkout -q --detach
run 0 --no-rebase
grep -Fq 'detached HEAD is at branch feature' "$tmp/out"
[[ $(git branch --show-current) = feature ]]
g checkout -q -b scratch && g checkout -q --detach && g branch -q scratch2
run 2 --no-rebase
grep -Fq 'pass --branch NAME' "$tmp/out"
g branch -q -D scratch scratch2 && g checkout -q feature

# A check that cannot run stops the push.
mkdir -p "$tmp/tools" && cp "$root/tools/open-pr.sh" "$root/tools/role.sh" "$root/tools/gh-list.sh" "$tmp/tools/"
printf 'x\n' >check.txt && g add check.txt && g commit -qm 'feat: check'
pushed=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
! "$tmp/tools/open-pr.sh" --confirm --repo o/r --no-rebase >"$tmp/out" 2>&1 || { echo 'FAIL pushed without the check' >&2; exit 1; }
grep -Fq 'could not check the commits' "$tmp/out"
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$pushed" ]] || { echo 'FAIL pushed without the check' >&2; exit 1; }
run 0 --no-rebase

# A commit that credits an agent is refused before the push, and the command the refusal names clears it.
printf 'agent\n' >agent.txt && g add agent.txt
g commit -qm 'feat: trailer' -m 'Claude-Session: https://example.invalid/s'
pushed=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
run 2 --no-rebase
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$pushed" ]] || { echo 'FAIL a refused commit was pushed' >&2; exit 1; }
fix=$(sed -n 's/.*Run \(tools\/agent-commits.sh fix [0-9a-f]*\), then.*/\1/p' "$tmp/out")
[[ -n $fix ]] || { cat "$tmp/out" >&2; echo 'FAIL the refusal names no fix' >&2; exit 1; }
git config user.name Tester && git config user.email test@example.invalid
(eval "$root/$fix") >/dev/null 2>&1 || { echo "FAIL the named command failed: $fix" >&2; exit 1; }
run 0 --no-rebase

# Leftover conflict markers stop the push and name the file; an underline of the same length does not.
printf 'Title\n=======\n' >notes.md && g add notes.md && g commit -qm 'docs: underline'
run 0 --no-rebase
pushed=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
printf '%s\n' '<<<<<<< HEAD' ours '=======' theirs '>>>>>>> main' >'left over.ts' && g add 'left over.ts' && g commit -qm 'feat: markers'
run 2 --no-rebase
grep -Fxq '  left over.ts' "$tmp/out" && ! grep -Fq 'notes.md' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the file with markers is not named' >&2; exit 1; }
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$pushed" ]] || { echo 'FAIL conflict markers were pushed' >&2; exit 1; }
printf '%s\n' ours theirs '>>>>>>> main' >'left over.ts' && g commit -qam 'fix: half resolved'
run 2 --no-rebase
printf '%s\n' ours '||||||| base' theirs >'left over.ts' && g commit -qam 'fix: a third resolved'
run 2 --no-rebase
printf '#!/bin/sh\ncase "$*" in *" -G"*) exit 1 ;; esac\nexec "%s" "$@"\n' "$(command -v git)" >"$tmp/bin/git" && chmod +x "$tmp/bin/git"
hash -r
run 2 --no-rebase
grep -Fq 'could not look for conflict markers' "$tmp/out"
rm "$tmp/bin/git" && hash -r
printf '%s\n' ours theirs >'left over.ts' && g commit -qam 'fix: resolved'
run 0 --no-rebase

# A file of the game that the branch changes and Biome would rewrite stops the push; without Biome the check is skipped aloud.
mkdir -p game/src places/levi/content && printf 'export const x = 1\n' >game/src/new.ts && cp game/src/new.ts places/levi/content/deer.ts && cp game/src/new.ts loose.ts
mkdir -p tools && cp game/src/new.ts tools/new.mjs && printf 'echo  x\n' >tools/new.sh && printf 'export const = ;\n' >game/src/broken.ts
printf 'node_modules\n' >.gitignore && printf 'not code\n' >game/notes.md
printf '{ "vcs": { "enabled": false } }\n' >game/biome.json
g add -A && g commit -qm 'feat: new files'
pushed=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
mkdir -p game/node_modules && ln -s "$root/game/node_modules/.bin" game/node_modules/.bin
run 2 --no-rebase
[[ $(sed -n '/not formatted:/,/nothing was pushed/p' "$tmp/out" | grep '^  ' | paste -sd' ') = '  game/src/new.ts   places/levi/content/deer.ts   tools/new.mjs' ]] && grep -q '^::error title=parse.*broken.ts' "$tmp/out" ||
  { cat "$tmp/out" >&2; echo 'FAIL the unformatted files are not named' >&2; exit 1; }
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$pushed" ]] || { echo 'FAIL an unformatted file was pushed' >&2; exit 1; }
printf 'export const x = 1;\n' | tee game/src/new.ts game/src/broken.ts tools/new.mjs >places/levi/content/deer.ts
printf 'broken\n' >game/biome.json && g commit -qam 'fix: format'
run 2 --no-rebase
grep -Fq 'the format check failed' "$tmp/out"
printf '{ "vcs": { "enabled": false } }\n' >game/biome.json && g commit -qam 'fix: settings'
run 0 --no-rebase
pushed=$(git ls-remote "$REMOTE" refs/heads/feature | cut -f1)
printf 'export const x = 1;\nexport const y = "${x}";\n' >game/src/new.ts && g commit -qam 'fix: a lint warning'
run 2 --no-rebase
grep -Fq '  game/src/new.ts:2 lint/suspicious/noTemplateCurlyInString: ' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the lint warning is not named' >&2; exit 1; }
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = "$pushed" ]] || { echo 'FAIL a lint warning was pushed' >&2; exit 1; }
printf 'export const x = 1;\n' >game/src/new.ts && g commit -qam 'fix: no warning'
run 0 --no-rebase
rm game/node_modules/.bin
printf 'export const x = 2\n' >game/src/new.ts && g commit -qam 'fix: no Biome here'
run 0 --no-rebase
grep -Fq 'the format and lint checks were skipped' "$tmp/out"
printf 'export const x = 2;\n' >game/src/new.ts && g commit -qam 'fix: format again'
ln -s "$root/game/node_modules/.bin" game/node_modules/.bin
run 0 --no-rebase

# After a push, and only then, the open pull requests that change the same files are named; not knowing them only warns.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$tmp/o/r.git.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/o/r.git
git -C "$REMOTE" update-ref refs/pull/6/head "$(git rev-parse HEAD)"
printf 'more\n' >>file.txt && g commit -qam 'fix: more'
run 0 --no-rebase
grep -Fq 'pull request 6 (fix: other) also changes: ' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the other pull request is not named' >&2; exit 1; }
! grep -Fq 'warning' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an unexpected warning' >&2; exit 1; }
run 0 --no-rebase
! grep -Fq 'also changes' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the other pull request is named again without a push' >&2; exit 1; }

# A reviewed pull request that conflicts is named without failing, from a folder below the root and through a relative path too;
# also when the branch was pushed by hand before it is opened, and not when the run only took main in.
g checkout -q -b theirs origin/main
printf 'theirs\n' >file.txt && g commit -qam 'fix: theirs'
git -C "$REMOTE" fetch -q "$tmp/work" theirs && git -C "$REMOTE" update-ref refs/pull/6/head FETCH_HEAD
g checkout -q feature
mkdir -p game/src/art && printf 'x;\n' >game/src/art/sky.ts && g add game && g commit -qm 'feat: sky'
ln -s "$root/tools" "$tmp/tools-link"
(cd game && ../../tools-link/open-pr.sh --confirm --repo o/r --no-rebase) >"$tmp/out" 2>&1 || { cat "$tmp/out" >&2; echo 'FAIL from a folder below the root' >&2; exit 1; }
early() {
  for text in 'pull request 6 (fix: other) also changes: file.txt' 'pull/6 goes first' 'settle this before the review' "game/src/art/sky.ts can change an art style's shaders" 'game/src/art/sky.ts changes how the game looks'; do
    grep -Fq "$text" "$tmp/out" || { cat "$tmp/out" >&2; echo "FAIL not said: $text" >&2; exit 1; }
  done
}
early
printf '%s\n' 'Text.' >"$tmp/body.md"
EXISTING= run 0 --no-rebase --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
early
(cd "$tmp/other" && printf 'z\n' >third.txt && g add third.txt && g commit -qm 'chore: third' && g push -q -f origin HEAD:main)
run 0 --merge-main
[[ -f third.txt ]] && ! grep -Eq 'goes first|also changes|shaders' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL taking main in repeats the warnings' >&2; exit 1; }
again() {
  grep -Fq 'game/src/art/sky.ts changes how the game looks' "$tmp/out" && grep -Eq 'No sheets of [0-9a-f]+:' "$tmp/out" ||
    { cat "$tmp/out" >&2; echo "FAIL $1: the pictures are not asked for again" >&2; exit 1; }
}
again 'taking main in'
run 0 --no-rebase
again 'a run without a push'
! grep -Eq 'goes first|also changes|shaders' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL a run without a push repeats the other warnings' >&2; exit 1; }

# What is done for the change as it is now is not asked again: a later commit of tests keeps it, a missing sheet or newer drawn code does not.
finished() {
  node --input-type=module -e '
    const { looksMark, noteShadersPassed, shadersMark, sheetName, STYLES } = await import(process.argv[1]);
    const [repo, base] = process.argv.slice(2);
    noteShadersPassed(repo, shadersMark(repo, base, "HEAD"));
    for (const style of STYLES) console.log(`![s](https://github.com/o/r/blob/pr-assets/pr/x/${sheetName(style, looksMark(repo, base, "HEAD")).replace(".jpg", "-0123456789.jpg")}?raw=true)`);
  ' "$root/game/tests/helpers/doneFor.mjs" "$PWD" "$(git merge-base origin/main HEAD)"
}
described() { jq -nc --rawfile body "$tmp/body.md" '{number: 5, html_url: "https://github.com/o/r/pull/5", head: {sha: "HEADSHA"}, body: $body}'; }
asks() {
  local text
  for text in "can change an art style's shaders" 'changes how the game looks'; do
    grep -Fq "$text" "$tmp/out" || { cat "$tmp/out" >&2; echo "FAIL $1: not asked: $text" >&2; exit 1; }
  done
}
silent() { ! grep -Eq 'shaders|how the game looks|pictures' "$tmp/out" || { cat "$tmp/out" >&2; echo "FAIL $1: asked again" >&2; exit 1; }; }
finished >"$tmp/sheets"
{ echo 'Text.'; cat "$tmp/sheets"; } >"$tmp/body.md"
printf 'more\n' >>file.txt && g commit -qam 'fix: more text'
run 0 --no-rebase --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
silent 'the new description has both sheets'
! grep -Fq 'does not show' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an intact picture was called broken' >&2; exit 1; }
for existing in "$EXISTING" ''; do
  EXISTING=$existing STORED='/sheet-kunta/s/!\(.*\](\)\(.*\))/\1`` \2 ``)/' run 0 --no-rebase --title 'feat: a change' --body-file "$tmp/body.md" --issue 7
  [[ $(grep -c 'does not show' "$tmp/out") = 1 ]] && grep -Fq "GitHub: $(tail -n 1 "$tmp/sheets")" "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL a broken picture was not named' >&2; exit 1; }
done
printf 'more\n' >>file.txt && g commit -qam 'fix: more text'
EXISTING=$(described) run 0 --no-rebase
silent 'the open description has both sheets'
mkdir -p game/src/world && printf 'export const open = (hour) => hour > 9;\n' >game/src/world/rules.ts && g add game/src/world/rules.ts && g commit -qm 'fix: opening hour'
EXISTING=$(described) run 0 --no-rebase
silent 'a commit of rules that draw nothing'
printf 'y;\n' >>game/src/art/sky.ts && g commit -qam 'fix: sky'
EXISTING=$(described) run 0 --no-rebase
asks 'the sky changed after the pictures'
grep -Fq 'the sheets in the description are not of the change as it is now' "$tmp/out"
finished | head -n 1 >"$tmp/body.md"
printf 'more\n' >>file.txt && g commit -qam 'fix: more text'
EXISTING=$(described) run 0 --no-rebase
grep -Fq 'changes how the game looks: before the review' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL one sheet passed for both' >&2; exit 1; }
! grep -Fq 'shaders' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL a passed shader check is asked for again' >&2; exit 1; }
why=$(grep -o 'No sheets of [0-9a-f]*:' "$tmp/out")
{ echo '## Screenshots'; echo; echo "$why nothing drawn changes."; } >"$tmp/body.md"
printf 'more\n' >>file.txt && g commit -qam 'fix: more again'
EXISTING=$(described) run 0 --no-rebase
silent 'the description says why there are no sheets'
printf 'z;\n' >>game/src/art/sky.ts && g commit -qam 'fix: sky again'
EXISTING=$(described) run 0 --no-rebase
grep -Fq 'changes how the game looks' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL an old reason passed for a new change' >&2; exit 1; }
printf 'more\n' >>file.txt && g commit -qam 'fix: still more'
down; DOWN=99 DOWN_AT='pulls?state=open&base=main' run 0 --no-rebase
grep -Fq 'could not tell which open pull requests change the same files' "$tmp/out"
grep -Fq 'could not tell whether another pull request goes first' "$tmp/out"
git -C "$REMOTE" update-ref -d refs/pull/6/head
printf 'and more\n' >>file.txt && g commit -qam 'fix: even more'
run 0 --no-rebase
grep -Fq 'shared-files: GitHub has no head for pull request 6, so it is left out' "$tmp/out"
! grep -Fq 'could not tell' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL a missing head was called an outage' >&2; exit 1; }

# A branch whose remote copy went away with its merge starts again under the same name, though the checkout still tracks the old one.
rm game/node_modules/.bin
g push -q origin :feature && g update-ref refs/remotes/origin/feature "$(git rev-parse HEAD)"
g fetch -q origin main && g reset -q --hard FETCH_HEAD && printf 'next\n' >next.txt && g add next.txt && g commit -qm 'feat: next'
printf '%s\n' 'Text.' >"$tmp/body.md"
EXISTING= run 0 --title 'feat: next' --body-file "$tmp/body.md" --issue 7
[[ $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]] || { cat "$tmp/out" >&2; echo 'FAIL a restarted branch was not pushed' >&2; exit 1; }

# GitHub can report the old head for a while after a push by hand: that is not someone else's move.
lagging() { printf '{"number":5,"html_url":"u","head":{"sha":"%s"},"body":"Closes #7"}' "$1"; }
remote_head() { git ls-remote "$REMOTE" refs/heads/feature | cut -f1; }
by_hand() { printf '%s\n' "$1" >>next.txt && g commit -qam "fix: $1" && g push -q origin feature; }
refused() {
  local head
  head=$(remote_head)
  EXISTING=$(lagging "$seen") run 2 --no-rebase
  grep -Fq 'the remote branch moved' "$tmp/out" && [[ $(remote_head) = "$head" ]] || { cat "$tmp/out" >&2; echo "FAIL pushed over $1" >&2; exit 1; }
}
seen=$(git rev-parse HEAD)
by_hand hand
EXISTING=$(lagging "$seen") run 0 --no-rebase
printf 'after\n' >>next.txt && g commit -qam 'fix: and one more'
EXISTING=$(lagging "$seen") run 0 --no-rebase
[[ $(remote_head) = $(git rev-parse HEAD) ]]
# Through another remote of the same repository, as in a checkout that has two.
g remote add a-twin "$REMOTE"
seen=$(git rev-parse HEAD)
printf 'twin\n' >>next.txt && g commit -qam 'fix: twin' && g push -q origin feature
EXISTING=$(lagging "$seen") run 0 --no-rebase
g remote remove a-twin
seen=$(git rev-parse HEAD)
g commit -q --amend -m 'fix: amended by hand' && g push -q -f origin feature
printf 'on top\n' >>next.txt && g commit -qam 'fix: on top'
EXISTING=$(lagging "$seen") run 0 --no-rebase
# A new description right after it still leaves the branch alone, though main has moved on.
seen=$(git rev-parse HEAD)
by_hand described
(cd "$tmp/other" && g fetch -q origin main && g checkout -q -B m FETCH_HEAD && printf 'ahead\n' >ahead.txt && g add ahead.txt && g commit -qm 'chore: ahead' && g push -q origin m:main)
before=$(git rev-parse HEAD)
EXISTING=$(lagging "$seen") run 0 --body-file "$tmp/body.md"
[[ $(git rev-parse HEAD) = "$before" && $(remote_head) = "$before" ]] || { cat "$tmp/out" >&2; echo 'FAIL a new description rewrote a branch pushed by hand' >&2; exit 1; }
# A head that someone else moved, back or forward, still stops it.
seen=$(git rev-parse HEAD)
by_hand one && by_hand two
git -C "$REMOTE" update-ref refs/heads/feature "$(git rev-parse HEAD~1)"
refused 'a commit taken off the branch'
g push -q -f origin feature
(cd "$tmp/other" && g fetch -q origin feature && g checkout -q -B theirs FETCH_HEAD && printf 't\n' >theirs.txt && g add theirs.txt && g commit -qm 'fix: theirs' && g push -q origin theirs:feature)
g fetch -q origin feature
refused "someone else's commit"
g merge -q --ff-only origin/feature
printf 'mine\n' >>next.txt && g commit -qam 'fix: mine'
refused "a commit that was fetched but not pushed from here"
g push -q origin feature

# A shallow clone in which the branch and a newer main share no commit gets the full history, whether main is merged in or rebased onto.
(cd "$tmp/other" && g fetch -q origin main && g checkout -q -B m FETCH_HEAD && printf 'moved\n' >moved.txt && g add moved.txt && g commit -qm 'chore: moved' && g push -q origin m:main)
main_sha=$(git ls-remote "$REMOTE" refs/heads/main | cut -f1)
for way in --merge-main --title; do
  g clone -q --depth 1 --no-single-branch -b feature "file://$REMOTE" "$tmp/shallow$way" && cd "$tmp/shallow$way"
  printf 'cut\n' >"cut$way.txt" && g add . && g commit -qm 'feat: cut'
  if git merge-base HEAD origin/main; then echo 'FAIL the shallow clone still has a common commit' >&2; exit 1; fi
  before=$(git rev-parse HEAD)
  if [[ $way = --merge-main ]]; then run 0 --merge-main; else run 0 --title 'feat: next'; fi
  [[ $(git rev-parse --is-shallow-repository) = false && -f moved.txt && $(git rev-parse HEAD) != "$before" ]] ||
    { cat "$tmp/out" >&2; echo "FAIL $way did not take main in from a shallow clone" >&2; exit 1; }
  [[ $(git merge-base HEAD "$main_sha") = "$main_sha" && $(git ls-remote "$REMOTE" refs/heads/feature | cut -f1) = $(git rev-parse HEAD) ]]
  (cd "$tmp/other" && printf '%s\n' "$way" >>moved.txt && g commit -qam 'chore: moved on' && g push -q origin m:main)
  main_sha=$(git ls-remote "$REMOTE" refs/heads/main | cut -f1)
done

# A fork's own commits are unknown to the base's repository, so the cut is filled from the fork; a clone that stays shallow stops before the merge.
g clone -q --bare "$REMOTE" "$tmp/fork.git"
g clone -q -b feature "$tmp/fork.git" "$tmp/forker" && cd "$tmp/forker"
for name in one two; do printf '%s\n' "$name" >"$name.txt" && g add . && g commit -qm "feat: $name"; done
g push -q origin feature
g clone -q --depth 1 --no-single-branch -b feature "file://$tmp/fork.git" "$tmp/cut" && g clone -q "file://$tmp/cut" "$tmp/still" && cd "$tmp/still"
[[ $(git rev-parse --is-shallow-repository) = true ]]
before=$(git rev-parse HEAD)
EXISTING= run 2 --merge-main --title 'feat: next' --body-file "$tmp/body.md" --issue 7
grep -Fq 'no remote gave its full history' "$tmp/out"
[[ $(git rev-parse HEAD) = "$before" && -z $(git status --porcelain) ]]
cd "$tmp/cut"
EXISTING= run 0 --merge-main --title 'feat: next' --body-file "$tmp/body.md" --issue 7
[[ $(git rev-parse --is-shallow-repository) = false && $(git merge-base HEAD "$main_sha") = "$main_sha" && $(git rev-parse HEAD^1) = "$before" ]] ||
  { cat "$tmp/out" >&2; echo 'FAIL the cut in a fork was not filled from the fork' >&2; exit 1; }

printf '%s\n' 'PASS open-pr opens or updates, names another pull request for the same issue, keeps the issue line below the attribution, aborts a conflicting rebase cleanly, works from a shallow clone, never drops a remote commit and refuses agent commits, leftover conflict markers, unformatted files and lint warnings'
