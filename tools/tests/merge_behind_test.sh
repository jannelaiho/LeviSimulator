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
  if [[ -n ${MAIN_EDIT:-} ]]; then sed -i "$MAIN_EDIT" "$tmp/seed/shared.ts"; else echo main >>"$tmp/seed/shared.ts"; fi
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

# GitHub's answers come from the bare origin: the PR head is the branch tip, merged once main contains it.
cat >"$tmp/bin/gh" <<'EOF2'
#!/bin/sh
origin="git --git-dir=$TEST_ORIGIN"
case "$*" in
  'api repos/upstream/project/pulls/42')
    head=$($origin rev-parse --verify -q feature || echo "$TEST_REVIEWED")
    jq -n --arg sha "$head" \
      '{state:"open",base:{ref:"main"},head:{ref:"feature",sha:$sha,repo:{full_name:"upstream/project"}},user:{login:"author"},body:""}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100') jq -n '[[{filename:"feature.ts"}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits') jq -n '[[{author:{login:"author"}}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    jq -n --arg sha "$TEST_REVIEWED" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:"reviewer"},body:"Verdict: no blocking findings",author_association:"OWNER"}]]' ;;
  'api repos/upstream/project/pulls/42 --jq .head.sha') $origin rev-parse feature ;;
  'api repos/upstream/project/pulls/42 --jq if .merged then "merged" else .state end')
    if $origin merge-base --is-ancestor "$($origin rev-parse --verify -q feature || echo "$TEST_REVIEWED")" main; then
      echo merged
    else
      echo open
    fi ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF2
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" TEST_ORIGIN="$tmp/origin.git"

run_merge() {
  local status=0
  (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --repo upstream/project --worktree "$tmp/merge-pr-42" \
    --reviewed-sha "$TEST_REVIEWED" --checks-passed --confirm) >"$tmp/output" 2>&1 || status=$?
  printf '%s' "$status"
}

setup feature_file
status=$(run_merge)
[[ $status == 0 ]] || { cat "$tmp/output" >&2; echo 'FAIL a branch only behind main was not merged' >&2; exit 1; }
grep -Fq 'rebased feature onto origin/main with an unchanged patch' "$tmp/output"
git --git-dir="$tmp/origin.git" log -1 --format=%s main | grep -Fxq feature
[[ $(git --git-dir="$tmp/origin.git" log -1 --format='%an %cn' main) == 'Person Person' ]] || {
  echo 'FAIL the rebased commit is not authored and committed by the person' >&2
  exit 1
}
[[ $(git --git-dir="$tmp/origin.git" log -1 --format=%s main~1) == main ]] || { echo 'FAIL main was not fast-forwarded' >&2; exit 1; }
! git --git-dir="$tmp/origin.git" rev-parse --verify -q refs/heads/feature >/dev/null || {
  echo 'FAIL the merged branch was not deleted' >&2
  exit 1
}

setup feature_conflict
main_before=$(git --git-dir="$tmp/origin.git" rev-parse main)
feature_before=$(git --git-dir="$tmp/origin.git" rev-parse feature)
status=$(run_merge)
[[ $status == 2 ]] && grep -Fq 'does not rebase onto it cleanly' "$tmp/output" || {
  cat "$tmp/output" >&2
  echo 'FAIL a conflicting branch was not refused' >&2
  exit 1
}
[[ $(git --git-dir="$tmp/origin.git" rev-parse main feature) == "$main_before"$'\n'"$feature_before" ]] || {
  echo 'FAIL a refused rebase changed main or the branch' >&2
  exit 1
}
[[ -z $(git -C "$tmp/merge-pr-42" status --porcelain) ]] || { echo 'FAIL a failed rebase was left in progress' >&2; exit 1; }

# main changing a line next to the branch's own lines leaves the branch's patch the same.
feature_nearby() {
  printf 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n' >"$tmp/seed/shared.ts"
  as_person -C "$tmp/seed" commit -q -am "longer base"
  git -C "$tmp/seed" branch -f main HEAD
  sed -i 's/^four$/FOUR/' "$tmp/seed/shared.ts"
  as_person -C "$tmp/seed" commit -q -am feature
}
MAIN_EDIT='s/^six$/SIX/' setup feature_nearby
status=$(run_merge)
[[ $status == 0 ]] || { cat "$tmp/output" >&2; echo 'FAIL a change next to the branch lines was refused' >&2; exit 1; }
printf '%s\n' 'PASS merge rebases a branch that is only behind main and refuses one that conflicts'
