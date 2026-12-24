#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/hub/up"
hub=$tmp/hub/up/project.git
git init -q --bare "$hub"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Tester
git config user.email test@example.invalid
printf 'a\nb\nc\nd\ne\nf\ng\n' >list.ts
echo one >other.ts
git add -A
git commit -q -m base
base=$(git rev-parse HEAD)
git push -q "$hub" HEAD:refs/heads/main

# pull NUMBER SED-SCRIPT FILE pushes a pull request that makes that edit on the base.
pull() {
  git checkout -q --detach "$base"
  sed -i.bak "$2" "$3" && rm "$3.bak"
  git commit -q -am "pull $1"
  git -c push.negotiate=false push -q -f "$hub" "HEAD:refs/pull/$1/head"
}
pull 1 's/b/ONE/' list.ts
pull 2 's/b/TWO/' list.ts
pull 3 's/f/THREE/' list.ts
git checkout -q -b mine "$base"
sed -i.bak 's/b/MINE/' list.ts && rm list.ts.bak
git commit -q -am mine

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in *"${DOWN_AT:-no such call}"*) echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1 ;; esac
case "$*" in
  'api --paginate --slurp repos/up/project/pulls?state=open&base=main&per_page=100')
    jq -n --arg other "${OTHER_REPO:-up/project}" --argjson age "${AGE:-60}" --argjson mine "${MINE:-9}" '
      [[{number: $mine, head: {ref: (env.MINE_REF // "mine"), repo: {full_name: (env.MINE_REPO // "up/project")}}, updated_at: (now | todate)}],
       [(1, 2, 3) | {number: ., draft: (env.DRAFT == "\(.)"), head: {ref: "branch-\(.)", repo: {full_name: $other}}, updated_at: (now - $age | todate)}]]' ;;
  'api --paginate --slurp repos/up/project/pulls/'*'/reviews?per_page=100')
    n=${4#*pulls/}
    cat "$REVIEWS/${n%%/*}" 2>/dev/null || echo '[[]]' ;;
  'api --paginate --slurp repos/up/project/pulls/9/reviews' | 'api --paginate --slurp repos/up/project/pulls/9/files?per_page=100') echo '[[]]' ;;
  'api repos/up/project/pulls/9') jq -n '{base: {ref: (env.BASE // "main")}, head: {ref: "mine", sha: "abcdef1234567"}, html_url: "u"}' ;;
  'api --paginate --slurp repos/up/project/issues/'[123]'/comments?per_page=100')
    n=${4#*issues/}
    cat "$REVIEWS/comments-${n%%/*}" 2>/dev/null || printf '%s\n' "${COMMENTS:-[[]]}" ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" REVIEWS="$tmp/reviews" GH_RETRY_SECONDS=0
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$tmp/hub/.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/
mkdir "$REVIEWS"

# reviews NUMBER TIME VERDICT [TIME VERDICT]...
reviews() {
  local n=$1
  shift
  for ((; $# > 0; )); do
    jq -n --arg at "${DAY:-2026-12-22}T$1:00Z" --arg verdict "$2" --arg by "${BY:-OWNER}" '{submitted_at: $at, author_association: $by, body: "**Verdict:** \($verdict)"}'
    shift 2
  done | jq -s '[.]' >"$REVIEWS/$n"
}
order() {
  local expected=$1 message=$2 status=0
  (cd "${DIR:-.}" && "$root/tools/merge-order.sh" --repo up/project ${PR:+--pr "$PR"}) >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || { [ -n "$message" ] && ! grep -Fq -- "$message" "$tmp/output"; } || { [ -z "$message" ] && grep -Eqv '^merge-order: note: |^  https://' "$tmp/output"; } || [ -n "$(git for-each-ref refs/merge-order)" ]; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-order: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}

# Without a clean review of its own it is told of the others without one, once each; test:pr comes after the review.
order 0 'none has a clean review yet'
grep -Fxq '  https://github.com/up/project/pull/1: list.ts' "$tmp/output"
grep -Fxq '  https://github.com/up/project/pull/2: list.ts' "$tmp/output"
[ "$(grep -c '^  https://' "$tmp/output")" = 2 ]
reviews 9 09:30 'no blocking findings'
order 0 ''
[ ! -s "$tmp/output" ]
rm "$REVIEWS/9"
reviews 1 10:00 'no blocking findings'
reviews 3 09:00 'no blocking findings'
order 3 'https://github.com/up/project/pull/1 goes first (reviewed clean at 2026-12-22T10:00:00Z)'
grep -Fxq '  list.ts' "$tmp/output"
[ "$(grep -c 'goes first' "$tmp/output")" = 1 ]
AGE=9000 order 0 ''
OTHER_REPO=stranger/project order 0 ''
OTHER_REPO=Up/Project MINE_REPO=Up/Project order 3 'pull/1 goes first'

# A draft without a record whose last commit and review are both old holds nobody up; it is still named.
at() { jq -nr --argjson ago "$1" 'now - $ago | todate[11:16]'; }
today=$(jq -nr 'now | todate[:10]')
still='pull/1 was reviewed first and conflicts with this one, but it is a draft without a test:pr record'
record() { jq -n --arg by "$1" '[[{author_association: $by, body: "<!-- test:pr record -->\nx"}]]'; }
order 3 'pull/1 goes first'
export MERGE_ORDER_DRAFT_SECONDS=0
order 3 'pull/1 goes first'
DRAFT=1 order 0 "$still"
grep -Fxq '  list.ts' "$tmp/output"
DRAFT=1 COMMENTS=$(record NONE) order 0 "$still"
DRAFT=1 COMMENTS=$(record OWNER) order 3 'pull/1 goes first'
DRAFT=1 DOWN_AT=issues/1/comments order 3 'pull/1 goes first'
unset MERGE_ORDER_DRAFT_SECONDS
DRAFT=1 order 3 'pull/1 goes first'
old=$(git --git-dir="$hub" rev-parse refs/pull/1/head)
aged=$(GIT_COMMITTER_DATE='2026-12-22T09:00:00Z' git commit-tree -p "$base" -m aged "$old^{tree}")
git -c push.negotiate=false push -q -f "$hub" "$aged:refs/pull/1/head"
DRAFT=1 order 0 "$still"
DAY=$today reviews 1 "$(at 60)" 'no blocking findings'
DRAFT=1 order 3 'pull/1 goes first'
reviews 1 08:00 'no blocking findings'
first_review=$(cat "$REVIEWS/1")
DAY=$today reviews 1 "$(at 60)" 'no blocking findings'
jq -s '[map(.[0][0])]' <(echo "$first_review") "$REVIEWS/1" >"$tmp/both" && mv "$tmp/both" "$REVIEWS/1"
DRAFT=1 order 3 'pull/1 goes first (reviewed clean at 2026-12-22T08:00:00Z)'
reviews 1 10:00 'no blocking findings'

# --pr judges that pull request, whatever is checked out.
git -c push.negotiate=false push -q -f "$hub" "mine:refs/pull/9/head"
git checkout -q --detach "$base"
PR=9 order 3 'pull/1 goes first'
PR=3 order 0 ''
MINE_REPO=stranger/project PR=9 order 0 'pull request 9 is not an open one on main from a branch of up/project, so it waits for nobody'
PR=8 order 0 'pull request 8 is not an open one on main from a branch of up/project, so it waits for nobody'
handoff() { "$root/tools/review-pr.sh" handoff 9 --repo up/project >"$tmp/handoff" 2>"$tmp/output"; }
handoff
grep -Fq 'pull/1 goes first' "$tmp/output"
grep -Fxq '  https://github.com/up/project/pull/2: list.ts' "$tmp/output"
grep -Fxq '  list.ts' "$tmp/output"
grep -Fq 'settle this before the review' "$tmp/output"
grep -Fq 'Initial independent review of abcdef1234567' "$tmp/handoff"
BASE=parent handoff
[ ! -s "$tmp/output" ]
DOWN_AT='pulls?state=open' handoff
grep -Fq 'could not tell whether another pull request goes first' "$tmp/output"
PR=x order 2 'must be a pull request number'
git checkout -q mine

reviews 9 09:30 'no blocking findings'
order 0 ''
reviews 9 10:30 'no blocking findings'
order 3 'pull/1 goes first'
reviews 9 10:00 'no blocking findings'
order 3 'pull/1 goes first'
reviews 2 10:00 'blocking findings' 11:00 'no blocking findings' 12:00 'blocking findings'
rm "$REVIEWS/1" "$REVIEWS/9"
order 0 ''
reviews 2 10:00 'blocking findings' 11:00 'no blocking findings' 12:00 'no blocking findings'
order 3 'pull/2 goes first (reviewed clean at 2026-12-22T11:00:00Z)'
BY=NONE reviews 2 08:00 'no blocking findings'
order 0 ''
reviews 2 08:00 'blocking findings: it lacks "Verdict: no blocking findings"'
order 0 ''

# One that conflicts with main cannot merge yet, so it holds nobody up.
reviews 1 08:00 'no blocking findings'
order 3 'pull/1 goes first'
git checkout -q --detach "$base"
sed -i.bak 's/b/MAIN/' list.ts && rm list.ts.bak
git commit -q -am main
git push -q "$hub" HEAD:refs/heads/main
git checkout -q mine
order 3 'this branch conflicts with main in:'
grep -Fxq '  list.ts' "$tmp/output"
! grep -Fq 'goes first' "$tmp/output" || exit 1
git merge -q -X ours -m 'merge main' "$(git --git-dir="$hub" rev-parse main)"
order 0 ''
git reset -q --hard HEAD^
DOWN_AT='pulls?state=open' order 75 'GitHub was down'
git push -q -f "$hub" "$base:refs/heads/main"
DOWN_AT=/reviews order 75 'GitHub was down'
DOWN_AT=pulls/1/reviews order 75 'GitHub was down'
MINE_REF=elsewhere order 0 'mine has no open pull request on main in up/project, so it waits for nobody'

# One whose merge git cannot try is not "no conflict", and does not hide another one that goes first.
unrelated=$(git commit-tree -m unrelated "$base^{tree}")
git -c push.negotiate=false push -q -f "$hub" "$unrelated:refs/pull/2/head"
order 3 'pull/1 goes first'
grep -Fq 'git could not try the merge' "$tmp/output"
rm "$REVIEWS/1"
order 2 'git could not try the merge'
git --git-dir="$hub" update-ref -d refs/pull/2/head
order 0 'GitHub has no head for pull request 2, so it is left out'

# A conflict in documents alone only warns; an agent rule, or a code file beside them, still stops the run.
git --git-dir="$hub" update-ref refs/heads/main "$base"
git checkout -q --detach "$base"
mkdir docs
for f in notes.md docs/agent-notes.md; do printf 'a\nb\nc\n' >"$f"; done
git add -A && git commit -q -m documents
base=$(git rev-parse HEAD)
git push -q "$hub" HEAD:refs/heads/main
for n in 2 3; do git -c push.negotiate=false push -q -f "$hub" "$base:refs/pull/$n/head"; done
reviews 1 08:00 'no blocking findings'
edit() {
  local text=$1
  shift
  for f; do sed -i.bak "s/b/$text/" "$f" && rm "$f.bak"; done
  git commit -q -am "$text"
}
clash() {
  git checkout -q --detach "$base"
  edit THEIRS "$@"
  git -c push.negotiate=false push -q -f "$hub" "HEAD:refs/pull/1/head"
  git checkout -q -B mine "$base"
  edit MINE "$@"
}
clash notes.md
order 0 'warning: pull request https://github.com/up/project/pull/1 was reviewed first and conflicts with this one in documents'
grep -Fxq '  notes.md' "$tmp/output"
git checkout -q --detach "$base"
edit CODE list.ts
git -c push.negotiate=false push -q -f "$hub" "HEAD:refs/pull/3/head"
git checkout -q mine
edit MINE list.ts
reviews 3 09:00 'no blocking findings'
order 3 'pull/3 goes first'
grep -Fq 'pull/1 was reviewed first and conflicts with this one in documents' "$tmp/output"
rm "$REVIEWS/3"
clash notes.md list.ts
order 3 'pull/1 goes first'
clash docs/agent-notes.md
order 3 'pull/1 goes first'
clash notes.md
git push -q "$hub" "$(git --git-dir="$hub" rev-parse refs/pull/1/head):refs/heads/main"
order 0 'warning: this branch conflicts with main in documents'
clash notes.md list.ts
git push -q -f "$hub" "$(git --git-dir="$hub" rev-parse refs/pull/1/head):refs/heads/main"
order 3 'this branch conflicts with main in:'

# One that waits itself holds nobody up: 2 waits for 1, and 3 for 2. Mine conflicts with 2 alone, then 3 alone, then with 1 and 2.
git checkout -q --detach "$base"
mkdir game
seq -f 'line%g.' 20 >game/chain.ts
git add -A && git commit -q -m chain
base=$(git rev-parse HEAD)
git push -q -f "$hub" HEAD:refs/heads/main
pull 1 's/line2\./ONE/' game/chain.ts
pull 2 's/line2\./TWO/; s/line8\./TWO/' game/chain.ts
pull 3 's/line8\./THREE/; s/line14\./THREE/' game/chain.ts
chain() {
  git checkout -q -B mine "$base"
  sed -i.bak "$1" game/chain.ts && rm game/chain.ts.bak
  git commit -q -am mine
}
reviews 1 08:00 'no blocking findings'
reviews 2 09:00 'no blocking findings'
reviews 3 10:00 'no blocking findings'
passes_2='pull/2 was reviewed first and conflicts with this one, but it waits itself for https://github.com/up/project/pull/1, so it stops no test run'
chain 's/line8\./MINE/'
order 3 'pull/3 goes first'
grep -Fq "$passes_2" "$tmp/output"
rm "$REVIEWS/3"
order 0 "$passes_2"
DIR=game order 0 "$passes_2"
grep -Fxq '  game/chain.ts' "$tmp/output"
! grep -Fq 'goes first' "$tmp/output" || exit 1
reviews 9 09:30 'no blocking findings'
order 0 "$passes_2"
reviews 9 08:30 'no blocking findings'
order 0 ''
rm "$REVIEWS/9"

# Two that block each other keep the review order, whichever was opened first.
reviews 1 09:30 'no blocking findings'
order 3 'pull/2 goes first'
reviews 1 08:00 'no blocking findings'

# The first of the chain counts by the usual rules: reviewed clean, no draft that stands still, no conflict with main.
reviews 1 08:00 'blocking findings'
order 3 'pull/2 goes first'
reviews 1 08:00 'no blocking findings'
DRAFT=1 MERGE_ORDER_DRAFT_SECONDS=0 order 3 'pull/2 goes first'
record OWNER >"$REVIEWS/comments-1"
DRAFT=1 MERGE_ORDER_DRAFT_SECONDS=0 order 0 "$passes_2"
rm "$REVIEWS/comments-1"
fresh_1=$(git --git-dir="$hub" rev-parse refs/pull/1/head)
aged=$(GIT_COMMITTER_DATE='2026-12-22T07:00:00Z' git commit-tree -p "$base" -m aged "$fresh_1^{tree}")
git -c push.negotiate=false push -q -f "$hub" "$aged:refs/pull/1/head"
first_review=$(cat "$REVIEWS/1")
DAY=$today reviews 1 "$(at 60)" 'no blocking findings'
jq -s '[map(.[0][0])]' <(echo "$first_review") "$REVIEWS/1" >"$tmp/both" && mv "$tmp/both" "$REVIEWS/1"
DRAFT=1 order 0 "$passes_2"
reviews 1 08:00 'no blocking findings'
DRAFT=1 order 3 'pull/2 goes first'
git checkout -q --detach "$base"
sed -i.bak 's/line2\./MAIN/' game/chain.ts && rm game/chain.ts.bak
git commit -q -am main
blocked_main=$(git rev-parse HEAD)
pull 1 's/line2\./ONE/; s/line5\./ONE/' game/chain.ts
pull 2 's/line5\./TWO/; s/line8\./TWO/' game/chain.ts
git checkout -q mine
order 0 "$passes_2"
git push -q "$hub" "$blocked_main:refs/heads/main"
order 3 'pull/2 goes first'
git push -q -f "$hub" "$base:refs/heads/main"
pull 2 's/line2\./TWO/; s/line8\./TWO/' game/chain.ts
git checkout -q mine

# The first clean review decides, also when a later one followed.
reviews 1 08:00 'no blocking findings' 09:30 'no blocking findings'
order 0 "$passes_2"
reviews 1 08:00 'no blocking findings'

# One with a test:pr record can merge at any moment, so it goes first after all, and 3 waits for it.
record OWNER >"$REVIEWS/comments-2"
order 3 'pull/2 goes first'
reviews 3 10:00 'no blocking findings'
chain 's/line14\./MINE/'
order 0 'but it waits itself for https://github.com/up/project/pull/2,'
chain 's/line8\./MINE/'
rm "$REVIEWS/3"
record NONE >"$REVIEWS/comments-2"
order 0 "$passes_2"
rm "$REVIEWS/comments-2"

# So does one that changes nothing under game/, since no browser tests hold it; what main gained since does not count.
git checkout -q --detach "$base"
seq -f 'line%g.' 20 >tool.sh
mkdir game/tests
echo test >game/tests/old-unit.mjs
git add -A && git commit -q -m tool
tool_base=$(git rev-parse HEAD)
chain_base=$base
base=$tool_base
git push -q "$hub" "$base:refs/heads/main"
pull 1 's/line2\./ONE/' tool.sh
git checkout -q --detach "$base"
sed -i.bak 's/line2\./TWO/; s/line8\./TWO/' tool.sh && rm tool.sh.bak
echo test >game/tests/tool-unit.mjs
git add -A && git commit -q -m 'pull 2'
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/2/head
git checkout -q --detach "$base"
echo more >game/more.ts
echo more >game/tests/more-unit.mjs
git add -A && git commit -q -m more
git push -q "$hub" HEAD:refs/heads/main
git checkout -q -B mine "$base"
sed -i.bak 's/line8\./MINE/' tool.sh && rm tool.sh.bak
git commit -q -am mine
order 3 'pull/2 goes first'

# A conflict in documents alone makes nobody wait.
base=$chain_base
git push -q -f "$hub" "$base:refs/heads/main"
git checkout -q --detach "$base"
sed -i.bak 's/b/ONE/' notes.md && rm notes.md.bak
git commit -q -am 'pull 1'
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/1/head
git checkout -q --detach "$base"
sed -i.bak 's/b/TWO/' notes.md && rm notes.md.bak
sed -i.bak 's/line8\./TWO/' game/chain.ts && rm game/chain.ts.bak
git commit -q -am 'pull 2'
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/2/head
chain 's/line8\./MINE/'
order 3 'pull/2 goes first'
pull 1 's/line2\./ONE/' game/chain.ts
pull 2 's/line2\./TWO/; s/line8\./TWO/' game/chain.ts
git checkout -q mine

# An agent rule is no document, wherever the script is started.
git checkout -q --detach "$base"
edit THEIRS docs/agent-notes.md
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/3/head
git checkout -q -B mine "$base"
edit MINE docs/agent-notes.md
reviews 3 10:00 'no blocking findings'
DIR=game order 3 'pull/3 goes first'
rm "$REVIEWS/3"
pull 3 's/line8\./THREE/; s/line14\./THREE/' game/chain.ts

# One reviewed later than the first cannot hold it up, so its neighbours are not asked about.
chain 's/line2\./MINE/'
reviews 9 08:30 'no blocking findings'
DOWN_AT=pulls/3/reviews order 3 'pull/1 goes first'
! grep -Fq 'could not tell' "$tmp/output" || exit 1
rm "$REVIEWS/9"
chain 's/line8\./MINE/'

# A conflict in import lines alone makes nobody wait, wherever the script is started and however it is named.
git checkout -q --detach "$base"
printf 'import { x } from "./x";\n\nexport const a = x;\n' >game/imports.ts
git add -A && git commit -q -m imports
chain_base=$base
base=$(git rev-parse HEAD)
git push -q "$hub" "$base:refs/heads/main"
saved=$(git --git-dir="$hub" for-each-ref --format='update %(refname) %(objectname)' refs/pull)
imports() {
  git checkout -q "${@:3}" "$base"
  sed -i.bak "$2" game/imports.ts && rm game/imports.ts.bak
  git commit -q -am "$1"
}
name() { echo "1a\\
import { $1 } from \"./$1\";"; }
imports 'pull 1' "$(name one)" --detach
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/1/head
git push -q "$hub" --delete refs/pull/2/head refs/pull/3/head
imports mine "$(name mine)" -B mine
joined='pull/1 was reviewed first and conflicts with this one in import lines, which stops no test run'
order 0 "$joined"
grep -Fxq '  game/imports.ts' "$tmp/output"
mv "$REVIEWS/1" "$tmp/review-1"
order 0 'no head for pull request 3'
! grep -Fq 'pull/1' "$tmp/output" || { echo 'FAIL the note names a clash in import lines' >&2; exit 1; }
mv "$tmp/review-1" "$REVIEWS/1"
DIR=game order 0 "$joined"
(cd game && ln -s "$root/tools" ../linked && sh ../linked/merge-order.sh --repo up/project) >"$tmp/output" 2>&1
rm linked
grep -Fq "$joined" "$tmp/output"
git push -q "$hub" "$(git --git-dir="$hub" rev-parse refs/pull/1/head):refs/heads/main"
order 0 'warning: this branch conflicts with main in import lines'
git push -q -f "$hub" "$base:refs/heads/main"
sed -i.bak 's/b/MINE/' notes.md && rm notes.md.bak && git commit -q -am notes
git checkout -q --detach "$(git --git-dir="$hub" rev-parse refs/pull/1/head)"
sed -i.bak 's/b/ONE/' notes.md && rm notes.md.bak && git commit -q -am notes
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/1/head
git checkout -q mine
order 0 'conflicts with this one in documents and import lines'
sed -i.bak 's/a = x/a = -x/' game/imports.ts && rm game/imports.ts.bak && git commit -q -am code
order 0 'conflicts with this one in documents and import lines'
git checkout -q --detach "$(git --git-dir="$hub" rev-parse refs/pull/1/head)"
sed -i.bak 's/a = x/a = 1/' game/imports.ts && rm game/imports.ts.bak && git commit -q -am code
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/1/head
git checkout -q mine
order 3 'pull/1 goes first'
printf '%s\n' "$saved" | git --git-dir="$hub" update-ref --stdin
base=$chain_base
git push -q -f "$hub" "$base:refs/heads/main"
chain 's/line8\./MINE/'

# When it cannot be told whether the first one waits, it goes first.
git checkout -q --detach "$base"
printf 'import { x } from "./x";\n\nexport const a = x;\n' >game/imports.ts
git add -A && git commit -q -m imports
imports_base=$(git rev-parse HEAD)
git push -q "$hub" "$imports_base:refs/heads/main"
kept_1=$(git --git-dir="$hub" rev-parse refs/pull/1/head)
kept_2=$(git --git-dir="$hub" rev-parse refs/pull/2/head)
base=$imports_base
imports 'pull 1' "$(name one)" --detach
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/1/head
imports 'pull 2' "$(name two)" --detach
sed -i.bak 's/line8\./TWO/' game/chain.ts && rm game/chain.ts.bak && git commit -q -am chain
git -c push.negotiate=false push -q -f "$hub" HEAD:refs/pull/2/head
chain 's/line8\./MINE/'
order 3 'pull/2 goes first'
printf '#!/bin/sh\necho "node is broken" >&2\nexit 2\n' >"$tmp/bin/node" && chmod +x "$tmp/bin/node"
order 3 'pull/2 goes first'
grep -Fq 'could not tell whether the ones below wait' "$tmp/output"
rm "$tmp/bin/node"
hash -r
git --git-dir="$hub" update-ref refs/pull/1/head "$kept_1"
git --git-dir="$hub" update-ref refs/pull/2/head "$kept_2"
base=$chain_base
git push -q -f "$hub" "$base:refs/heads/main"
chain 's/line8\./MINE/'
for call in pulls/1/reviews issues/2/comments; do
  DOWN_AT=$call order 3 'pull/2 goes first'
  grep -Fq 'could not tell whether the ones below wait for another pull request themselves' "$tmp/output"
done

unsure='could not tell whether the ones below wait for another pull request themselves'
head_3=$(git --git-dir="$hub" rev-parse refs/pull/3/head)
git -c push.negotiate=false push -q -f "$hub" "$unrelated:refs/pull/3/head"
order 3 "$unsure"
grep -Fq 'pull/2 goes first' "$tmp/output"
git -c push.negotiate=false push -q -f "$hub" "$head_3:refs/pull/3/head"
DRAFT=1 MERGE_ORDER_DRAFT_SECONDS=30m order 3 "$unsure"

# 3 goes before mine because 2, which would hold it up, waits for 1 itself; 1 goes first when mine conflicts with it too.
reviews 3 10:00 'no blocking findings'
chain 's/line14\./MINE/'
order 3 'pull/3 goes first'
reviews 1 08:00 'blocking findings'
order 0 'pull/3 was reviewed first and conflicts with this one, but it waits itself for https://github.com/up/project/pull/2,'
reviews 1 08:00 'no blocking findings'
rm "$REVIEWS/3"
chain 's/line2\./MINE/'
order 3 'pull/1 goes first'
grep -Fq "$passes_2" "$tmp/output"

# A run stopped by a signal removes its refs too. TERM only: nohup and background jobs start a test with HUP or INT ignored.
real_git=$(command -v git)
cat >"$tmp/bin/git" <<MOCK
#!/bin/sh
"$real_git" "\$@" || exit
[ "\$1" != fetch ] || kill -TERM "\$PPID"
MOCK
chmod +x "$tmp/bin/git"
hash -r
mkdir "$tmp/stopped"
TMPDIR=$tmp/stopped order 143 ''
[ -z "$(ls -A "$tmp/stopped")" ] || { echo 'FAIL a stopped run leaves its temp file' >&2; exit 1; }
rm "$tmp/bin/git"
hash -r

echo 'PASS merge-order names the conflicting pull requests that were reviewed clean first, those that can merge, and only warns of a draft that stands still and of one that waits itself'
