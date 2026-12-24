#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
# Like the merge workflow's runner, the checkout has no git identity of its own.
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$tmp/gitconfig"
: >"$GIT_CONFIG_GLOBAL"
as_person() {
  GIT_AUTHOR_NAME=Person GIT_AUTHOR_EMAIL=1+person@users.noreply.github.com \
    GIT_COMMITTER_NAME=Person GIT_COMMITTER_EMAIL=1+person@users.noreply.github.com git "$@"
}

# The test reruns the merge from a fresh "origin" each time: main has moved on since the branch was made.
setup() {
  rm -rf "$tmp/origin.git" "$tmp/seed" "$tmp/repo" "$tmp/merge-pr-42"
  git init -q --bare -b main "$tmp/origin.git"
  git init -q -b main "$tmp/seed"
  printf 'one\ntwo\nthree\n' >"$tmp/seed/shared.ts"
  as_person -C "$tmp/seed" add shared.ts
  as_person -C "$tmp/seed" commit -q -m base
  as_person -C "$tmp/seed" checkout -q -b feature
  "$@"
  as_person -C "$tmp/seed" checkout -q main
  if [[ -n ${MAIN_EDIT:-} ]]; then sed -i.bak "$MAIN_EDIT" "$tmp/seed/shared.ts" && rm "$tmp/seed/shared.ts.bak"; else echo main >>"$tmp/seed/shared.ts"; fi
  as_person -C "$tmp/seed" commit -q -am main
  git -C "$tmp/seed" push -q "$tmp/origin.git" main feature
  git clone -q "$tmp/origin.git" "$tmp/repo"
  git -C "$tmp/repo" fetch -q origin feature:feature
  git -C "$tmp/repo" worktree add -q "$tmp/merge-pr-42" feature
  TEST_REVIEWED=$(git -C "$tmp/repo" rev-parse feature)
  export TEST_REVIEWED
}
feature_file() {
  echo feature >"$tmp/seed/feature.ts"
  as_person -C "$tmp/seed" add feature.ts
  as_person -C "$tmp/seed" commit -q -m feature
}
feature_conflict() {
  printf 'one\ntwo\nthree\nfeature\n' >"$tmp/seed/shared.ts"
  as_person -C "$tmp/seed" commit -q -am feature
}

# GitHub's answers come from the bare origin. The squash merge is made the way GitHub makes it: the branch's
# changes merged into main as one new commit, refused on a conflict.
cat >"$tmp/bin/gh" <<'EOF2'
#!/bin/sh
origin="git --git-dir=$TEST_ORIGIN"
pr_head=${TEST_HEAD_REF:-refs/heads/feature}
case "$*" in
  'api repos/upstream/project/pulls/42')
    head=$($origin rev-parse --verify -q "$pr_head" || echo "$TEST_REVIEWED")
    jq -n --arg sha "$head" \
      '{state:"open",title:"fix: add the feature",base:{ref:"main"},head:{ref:"feature",sha:$sha,repo:{full_name:(env.HEAD_REPO // "upstream/project")}},user:{login:"author"},body:""}' ;;
  'api -X PUT repos/upstream/project/pulls/42/merge -f merge_method=squash -f sha='*' -f commit_title=fix: add the feature (#42) -f commit_message=')
    echo put >>"$TEST_PUTS"
    first=false
    [ "$(wc -l <"$TEST_PUTS")" -gt 1 ] || first=true
    outage() { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
    if [ -n "${TEST_BASE_MOVES:-}" ] && [ "$(wc -l <"$TEST_PUTS")" -le "$TEST_BASE_MOVES" ]; then
      bash "$LAND_DURING" >&2
      [ -z "${TEST_THEN:-}" ] || : >"$TEST_MERGED$TEST_THEN"
      echo 'gh: Base branch was modified. Review and try the merge again. (HTTP 405)' >&2
      exit 1
    fi
    case "${TEST_OUTAGE:-}:$first" in
      long:*|short:true) outage ;;
      closed:true) : >"$TEST_MERGED.closed"; outage ;;
      moved:true)
        moved=$(GIT_AUTHOR_NAME=Person GIT_AUTHOR_EMAIL=1+person@users.noreply.github.com \
          GIT_COMMITTER_NAME=Person GIT_COMMITTER_EMAIL=1+person@users.noreply.github.com \
          $origin commit-tree 'feature^{tree}' -p feature -m moved)
        $origin update-ref refs/heads/feature "$moved"
        outage ;;
    esac
    [ "$8" = "sha=$($origin rev-parse "$pr_head")" ] || { echo 'gh: Head branch was modified (HTTP 409)' >&2; exit 1; }
    [ ! -f "$TEST_MERGED" ] || { echo 'gh: Pull Request is not mergeable (HTTP 405)' >&2; exit 1; }
    tree=$($origin merge-tree --write-tree main "$pr_head") || { echo "gh: Merge conflict (HTTP 405)" >&2; exit 1; }
    commit=$(GIT_AUTHOR_NAME=Person GIT_AUTHOR_EMAIL=1+person@users.noreply.github.com \
      GIT_COMMITTER_NAME=Web GIT_COMMITTER_EMAIL=noreply@github.com \
      $origin commit-tree "$tree" -p main -m 'fix: add the feature (#42)')
    $origin update-ref refs/heads/main "$commit"
    : >"$TEST_MERGED"
    case "${TEST_OUTAGE:-}:$first" in lost:true|stale:true) outage ;; esac ;;
  'api --paginate repos/upstream/project/pulls?state=open&base=feature&per_page=100 --jq .[].number') echo "${TEST_STACKED:-}" ;;
  'api -X PATCH repos/upstream/project/pulls/43 -f base=main')
    [ "${TEST_RETARGET:-ok}" = ok ] || { echo 'gh: Validation Failed (HTTP 422)' >&2; exit 1; }
    $origin rev-parse --verify -q refs/heads/feature >/dev/null && : >"$TEST_MERGED.retargeted" ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100') jq -n '[[{filename:"feature.ts"}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits') jq -n '[[{author:{login:"author"}}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    if [ -e "${LAND_LATE:-/nonexistent}" ]; then bash "$LAND_LATE" >&2 && rm "$LAND_LATE"; fi
    jq -n --arg sha "$TEST_REVIEWED" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:"reviewer"},body:"Verdict: no blocking findings",author_association:"OWNER"}]]' ;;
  'api repos/upstream/project/pulls/42 --jq .head.sha') $origin rev-parse "$pr_head" ;;
  'api repos/upstream/project/pulls/42 --jq if .merged then "merged" else .state end')
    if [ "${TEST_OUTAGE:-}" = stale ] && [ "$(echo read >>"$TEST_PUTS.reads"; wc -l <"$TEST_PUTS.reads")" -le 3 ]; then echo open; exit 0; fi
    if [ -f "$TEST_MERGED" ]; then echo merged; elif [ -f "$TEST_MERGED.closed" ]; then echo closed; else echo open; fi ;;
  'api repos/upstream/project/commits/'*'/check-runs?filter=all&per_page=100')
    echo '{"check_runs":[{"id":1,"name":"T0","status":"completed","conclusion":"success","app":{"slug":"github-actions"},"html_url":"https://example.invalid/t0"}]}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF2
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_RETRY_SECONDS=0 TEST_ORIGIN="$tmp/origin.git" TEST_MERGED="$tmp/merged" TEST_PUTS="$tmp/puts"

run_merge() {
  local status=0 args=(${LABELLED_AT:+--labelled-at "$LABELLED_AT"})
  rm -f "$TEST_MERGED" "$TEST_MERGED.closed" "$TEST_PUTS" "$TEST_PUTS.reads"
  (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --repo upstream/project --worktree "$tmp/merge-pr-42" \
    --reviewed-sha "$TEST_REVIEWED" --checks-passed ${args[@]+"${args[@]}"} --confirm) >"$tmp/output" 2>&1 || status=$?
  printf '%s' "$status"
}

setup feature_file
status=$(run_merge)
[[ $status == 0 ]] || { cat "$tmp/output" >&2; echo 'FAIL a branch only behind main was not merged' >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" log -1 --format=%s main) == 'fix: add the feature (#42)' ]] || {
  echo 'FAIL main did not get the pull request title with its number' >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" rev-list --count main) == 3 ]] || { echo 'FAIL the merge was not one commit on main' >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" log -1 --format=%b main) == '' ]] || { echo 'FAIL the squash commit has a body' >&2; exit 1; }
! git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature >/dev/null || {
  echo 'FAIL the merged branch was not deleted' >&2
  exit 1
}

setup feature_file
status=$(HEAD_REPO=Upstream/Project run_merge)
[[ $status == 0 ]] && ! git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature >/dev/null &&
  ! git -C "$tmp/repo" rev-parse --verify -q refs/heads/feature >/dev/null || {
  cat "$tmp/output" >&2; echo 'FAIL a branch was taken for a fork because of the letter case of the repository name' >&2; exit 1; }

setup feature_file
git --git-dir="$tmp/origin.git" update-ref refs/pull/42/head "$TEST_REVIEWED"
git -C "$tmp/merge-pr-42" checkout -q -b fork-pr-42
own_feature=$(as_person -C "$tmp/repo" commit-tree 'origin/main^{tree}' -p origin/main -m 'own feature')
git -C "$tmp/repo" push -q --force origin "$own_feature:refs/heads/feature"
git -C "$tmp/repo" update-ref refs/heads/feature "$own_feature"
status=$(HEAD_REPO=stranger/project TEST_HEAD_REF=refs/pull/42/head run_merge)
[[ $status == 0 ]] && grep -Fq 'left fork branch stranger/project/feature' "$tmp/output" || {
  cat "$tmp/output" >&2; echo "FAIL a fork's pull request was not merged from its own head" >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" show main:feature.ts) == feature ]] || {
  echo "FAIL main did not get the fork's change" >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature) == "$own_feature" &&
  $(git -C "$tmp/repo" rev-parse --verify -q refs/heads/feature) == "$own_feature" ]] || {
  cat "$tmp/output" >&2; echo "FAIL merging a fork changed the repository's own branch of the same name" >&2; exit 1; }
! git -C "$tmp/repo" rev-parse --verify -q refs/heads/fork-pr-42 >/dev/null || {
  cat "$tmp/output" >&2; echo "FAIL the local branch made for the fork's pull request was not deleted" >&2; exit 1; }

setup feature_file
git --git-dir="$tmp/origin.git" update-ref refs/pull/42/head "$TEST_REVIEWED"
status=$(HEAD_REPO=stranger/project TEST_HEAD_REF=refs/pull/42/head run_merge)
[[ $status == 0 && $(git -C "$tmp/repo" rev-parse --verify -q refs/heads/feature) == "$TEST_REVIEWED" ]] || {
  cat "$tmp/output" >&2; echo "FAIL merging a fork deleted a local branch that was not made for it" >&2; exit 1; }

setup feature_file
rm -f "$TEST_MERGED.retargeted"
status=$(TEST_STACKED=43 run_merge)
[[ $status == 0 && -f $TEST_MERGED.retargeted ]] || { cat "$tmp/output" >&2; echo 'FAIL a stacked pull request was not moved to main while its base branch still existed' >&2; exit 1; }
! git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature >/dev/null || {
  echo 'FAIL the branch stayed although its stacked pull request had moved' >&2; exit 1; }

setup feature_file
status=$(TEST_STACKED=43 TEST_RETARGET=refused run_merge)
[[ $status == 2 ]] && grep '^merge-pr: ' "$tmp/output" | tail -1 | grep -Fq 'kept the remote branch feature' || {
  cat "$tmp/output" >&2; echo 'FAIL a stacked pull request that could not move was not reported' >&2; exit 1; }
git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature >/dev/null || {
  echo 'FAIL the branch was deleted under a stacked pull request' >&2; exit 1; }

setup feature_conflict
main_before=$(git --git-dir="$tmp/origin.git" rev-parse main)
feature_before=$(git --git-dir="$tmp/origin.git" rev-parse feature)
status=$(run_merge)
[[ $status == 3 ]] && grep -Fq 'GitHub refused the squash merge' "$tmp/output" || {
  cat "$tmp/output" >&2
  echo 'FAIL a conflicting branch was not refused' >&2
  exit 1
}
[[ $(wc -l <"$TEST_PUTS") -eq 1 ]] || { echo 'FAIL a conflict was sent to GitHub again' >&2; exit 1; }
[[ $(git --git-dir="$tmp/origin.git" rev-parse main feature) == "$main_before"$'\n'"$feature_before" ]] || {
  echo 'FAIL a refused merge changed main or the branch' >&2
  exit 1
}
# A short outage at the merge itself. "lost" merges and loses the answer: the next attempt must not send a second merge.
outage() {
  local mode=$1 expected=$2 puts=$3 commits=$4 message=$5 count
  setup feature_file
  status=$(TEST_OUTAGE=$mode run_merge)
  count=$(git --git-dir="$tmp/origin.git" rev-list --count main)
  [[ $status == "$expected" && $(wc -l <"$TEST_PUTS") -eq $puts && $count == "$commits" ]] && grep -Fq "$message" "$tmp/output" || {
    cat "$tmp/output" >&2
    echo "FAIL outage at the merge ($mode): status $status, $(wc -l <"$TEST_PUTS") merge requests, $count commits on main" >&2
    exit 1
  }
}
outage short 0 2 3 'Squash-merged PR #42'
outage lost 0 1 3 'Squash-merged PR #42'
# GitHub still says open for a while after a merge whose answer was lost, and refuses the second request.
outage stale 0 2 3 'Squash-merged PR #42'
outage long 2 6 2 'merge-pr: the squash merge request failed: GitHub was down: could not squash-merge'
outage moved 3 2 2 'GitHub refused the squash merge'
outage closed 2 1 2 'the pull request is now closed'
printf '%s\n' 'PASS merge rides out an outage at the merge request without merging twice, a moved head or a closed pull request'

# land AT FILE LINE: another pull request changes FILE on main at AT, after the merge checkout was made.
land() {
  mkdir -p "$(dirname "$tmp/seed/$2")"
  printf '%s\n' "$3" >"$tmp/seed/$2"
  as_person -C "$tmp/seed" add "$2"
  GIT_COMMITTER_DATE="@$1 +0000" as_person -C "$tmp/seed" commit -q -m "land $2"
  git -C "$tmp/seed" push -q "$tmp/origin.git" main
}
feature_shared() {
  printf 'zero\none\ntwo\nthree\n' >"$tmp/seed/shared.ts"
  mkdir -p "$tmp/seed/docs"
  echo feature >"$tmp/seed/docs/note.md"
  as_person -C "$tmp/seed" add .
  as_person -C "$tmp/seed" commit -q -m feature
}
# Every case has the label at T, 1000 s ahead of the commits setup makes.
T=$(($(date +%s) + 1000))
labelled() {
  local expected=$1 message=$2 case=$3
  status=$(LABELLED_AT=$T run_merge)
  [[ $status == "$expected" ]] && grep -Fq -- "$message" "$tmp/output" || {
    cat "$tmp/output" >&2; echo "FAIL main moved after the label: $case (status $status)" >&2; exit 1; }
  [[ $expected == 0 || ! -e $TEST_PUTS ]] || { echo "FAIL $case still asked GitHub to merge" >&2; exit 1; }
}
setup feature_shared
land $((T + 5)) shared.ts $'one\ntwo\nthree\nmain\nlater'
land $((T + 6)) other.ts other
labelled 3 'merge-pr: main changed the same files after the label was added: shared.ts (commit' 'the same file, a commit below the newest'
setup feature_shared
land $((T - 5)) shared.ts $'one\ntwo\nthree\nmain\nlater'
labelled 3 'shared.ts (commit' 'the same file while the label was being added'
setup feature_shared
land $((T - 60)) shared.ts $'one\ntwo\nthree\nmain\nlater'
labelled 0 'Squash-merged PR #42' 'the same file before the label'
setup feature_shared
land $((T + 5)) other.ts other
labelled 0 'Squash-merged PR #42' 'another file'
setup feature_shared
feature_docs() {
  mkdir -p "$tmp/seed/docs"
  echo feature >"$tmp/seed/docs/note.md"
  as_person -C "$tmp/seed" add .
  as_person -C "$tmp/seed" commit -q -m feature
}
land $((T + 5)) docs/note.md feature
labelled 0 'Squash-merged PR #42' 'the same document'
setup feature_docs
land $((T + 5)) docs/other.md other
labelled 0 'Squash-merged PR #42' 'documents on both sides'
setup feature_shared
land $((T + 5)) shared.ts $'one\ntwo\nthree\nmain\nlater'
land $((T - 60)) other.ts other
labelled 3 'shared.ts (commit' 'the same file below a commit with an older date'
setup feature_shared
land $((T - 5)) shared.ts $'one\ntwo\nthree\nmain\nlater'
as_person -C "$tmp/merge-pr-42" fetch -q origin
as_person -C "$tmp/merge-pr-42" merge -q -m 'merge main' origin/main
git -C "$tmp/merge-pr-42" push -q origin feature
TEST_REVIEWED=$(git -C "$tmp/merge-pr-42" rev-parse HEAD)
labelled 0 'Squash-merged PR #42' 'a commit that the branch already holds'
setup feature_shared
LAND_LATE="$tmp/late.sh"
export LAND_LATE
{ declare -f as_person land; declare -p tmp T; echo "land \$((T + 5)) shared.ts \$'one\\ntwo\\nthree\\nmain\\nlater'"; } >"$LAND_LATE"
labelled 3 'shared.ts (commit' 'the same file during the checks of the merge itself'
[[ ! -e $LAND_LATE ]] || { echo 'FAIL the late commit never landed' >&2; exit 1; }
unset LAND_LATE
printf '%s\n' 'PASS merge refuses a branch when main changed the same code file after the label'

# GitHub refuses a merge while another one lands. The merge asks again, unless the other one changed the same file.
export LAND_DURING="$tmp/during.sh"
# during MOVES FILE EXPECTED PUTS MESSAGE CASE: FILE changes on main at each of the first MOVES merge requests.
during() {
  setup feature_shared
  { declare -f as_person land; declare -p tmp T; echo "land \$((T + 5)) $2 \"\$(date +%s%N)\""; } >"$LAND_DURING"
  status=$(TEST_BASE_MOVES=$1 LABELLED_AT=${LABELLED-$T} run_merge)
  [[ $status == "$3" && $(wc -l <"$TEST_PUTS") -eq $4 ]] && grep -Fq -- "$5" "$tmp/output" || {
    cat "$tmp/output" >&2; echo "FAIL main moved during the merge: $6 (status $status, $(wc -l <"$TEST_PUTS") merge requests)" >&2; exit 1; }
}
during 1 other.ts 0 2 'Squash-merged PR #42' 'once'
during 3 other.ts 0 4 'Squash-merged PR #42' 'three times'
during 4 other.ts 3 4 'because main kept moving; nothing conflicts' 'again and again'
during 1 shared.ts 3 1 'main changed the same files after the label was added: shared.ts (commit' 'the same file'
LABELLED= during 1 shared.ts 3 1 'main changed the same files after the label was added: shared.ts (commit' 'the same file, merged by hand'
TEST_THEN=.closed during 1 other.ts 3 1 'GitHub refused the squash merge' 'the pull request was closed meanwhile'
printf '%s\n' 'PASS merge asks again when main moved during the merge'

printf '%s\n' 'PASS merge squashes a branch that is only behind main and refuses one that conflicts'
