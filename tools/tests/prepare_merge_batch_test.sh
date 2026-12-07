#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/repo" "$tmp/bin"

git init -q --bare "$tmp/origin.git"
git -C "$tmp/repo" init -q
git -C "$tmp/repo" config user.name Tester
git -C "$tmp/repo" config user.email test@example.invalid
git -C "$tmp/repo" remote add origin "$tmp/origin.git"
echo base >"$tmp/repo/base.txt"
echo original >"$tmp/repo/conflict.txt"
git -C "$tmp/repo" add base.txt conflict.txt
git -C "$tmp/repo" commit -q -m "initial"
base=$(git -C "$tmp/repo" rev-parse HEAD)
git -C "$tmp/repo" push -q -u origin HEAD:main
git -C "$tmp/repo" branch feature-1 "$base"
git -C "$tmp/repo" branch feature-2 "$base"
git -C "$tmp/repo" worktree add -q "$tmp/pr-1" feature-1
git -C "$tmp/repo" worktree add -q "$tmp/pr-2" feature-2
echo one >"$tmp/pr-1/one.txt"
echo one >"$tmp/pr-1/conflict.txt"
git -C "$tmp/pr-1" add one.txt conflict.txt
git -C "$tmp/pr-1" commit -q -m "one"
pr1=$(git -C "$tmp/pr-1" rev-parse HEAD)
echo two >"$tmp/pr-2/two.txt"
git -C "$tmp/pr-2" add two.txt
git -C "$tmp/pr-2" commit -q -m "two"
pr2=$(git -C "$tmp/pr-2" rev-parse HEAD)
echo main >"$tmp/repo/main.txt"
git -C "$tmp/repo" add main.txt
git -C "$tmp/repo" commit -q -m "main moved"
git -C "$tmp/repo" push -q origin HEAD:main
git -C "$tmp/repo" fetch -q origin
git -C "$tmp/repo" update-ref refs/remotes/origin/main origin/main

cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
case "$*" in
  'pr view '*)
    case "$3" in
      1) sha=$TEST_PR1 branch=feature-1 ;;
      2) sha=$TEST_PR2 branch=feature-2 ;;
      *) exit 1 ;;
    esac
    jq -n --arg sha "$sha" --arg branch "$branch" \
      '{number:0,state:"OPEN",isDraft:false,baseRefName:"main",headRefName:$branch,
        headRefOid:$sha,author:{login:"author"}}'
    ;;
  'api --paginate --slurp repos/upstream/project/pulls/'*'/commits')
    jq -n '[[{author:{login:"author"}}]]'
    ;;
  'api --paginate --slurp repos/upstream/project/pulls/'*'/reviews')
    case "$*" in
      *'/1/reviews') sha=$TEST_PR1 ;;
      *'/2/reviews') sha=$TEST_PR2 ;;
      *) exit 1 ;;
    esac
    jq -n --arg sha "$sha" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:"reviewer"},body:"Verdict: no blocking findings"}]]'
    ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" TEST_PR1="$pr1" TEST_PR2="$pr2"

output=$(
  cd "$tmp/repo"
  "$root/tools/prepare-merge-batch.sh" --repo upstream/project --confirm \
    "1:$tmp/pr-1" "2:$tmp/pr-2"
)
new1=$(git -C "$tmp/pr-1" rev-parse HEAD)
new2=$(git -C "$tmp/pr-2" rev-parse HEAD)
git -C "$tmp/pr-2" merge-base --is-ancestor "$new1" "$new2"
test -f "$tmp/pr-2/one.txt"
test -f "$tmp/pr-2/two.txt"
grep -Fq 'tools/check.sh' <<<"$output"
grep -Fq 'tools/run-e2e.sh --affected' <<<"$output"
pr2_path=$(cd "$tmp/pr-2" && pwd -P)
grep -Fq "(cd $pr2_path && tools/check.sh)" <<<"$output"
if grep -Fq '(cd  &&' <<<"$output"; then
  printf '%s\n' 'FAIL prepare printed an empty combined-head path' >&2
  exit 1
fi
grep -Fq -- "--reviewed-sha $pr1 --rebased-after-review" <<<"$output"
grep -Fq -- "--reviewed-sha $pr2 --rebased-after-review" <<<"$output"
common_dir=$(cd "$tmp/repo" && cd "$(git rev-parse --git-common-dir)" && pwd -P)
if find "$common_dir" -name 'merge-batch-*' | grep -q .; then
  printf '%s\n' 'FAIL prepare left a merge-batch manifest in git state' >&2
  exit 1
fi

git -C "$tmp/pr-1" reset -q --keep "$pr1"
git -C "$tmp/pr-2" reset -q --keep "$pr2"
echo two >"$tmp/pr-2/conflict.txt"
git -C "$tmp/pr-2" add conflict.txt
git -C "$tmp/pr-2" commit -q -m "conflict"
conflicting_pr2=$(git -C "$tmp/pr-2" rev-parse HEAD)
export TEST_PR2="$conflicting_pr2"
status=0
conflict_output=$(
  (
    cd "$tmp/repo"
    "$root/tools/prepare-merge-batch.sh" --repo upstream/project --confirm \
      "1:$tmp/pr-1" "2:$tmp/pr-2"
  ) 2>&1
) || status=$?
test "$status" = 2
grep -Fq 'no PR branch was changed' <<<"$conflict_output"
test "$(git -C "$tmp/pr-1" rev-parse HEAD)" = "$pr1"
test "$(git -C "$tmp/pr-2" rev-parse HEAD)" = "$conflicting_pr2"

printf '%s\n' 'PASS prepare stacks PR worktrees and prints one combined check run'
printf '%s\n' 'PASS prepare leaves every PR branch unchanged when a later rebase conflicts'
