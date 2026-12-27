#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/o"
export GIT_AUTHOR_NAME=Tester GIT_AUTHOR_EMAIL=test@example.invalid GIT_COMMITTER_NAME=Tester GIT_COMMITTER_EMAIL=test@example.invalid
git init -q --bare -b main "$tmp/o/r.git"
git init -q -b main "$tmp/up"
git -C "$tmp/up" commit -q --allow-empty -m one
git -C "$tmp/up" remote add origin "$tmp/o/r.git"
git -C "$tmp/up" -c push.negotiate=false push -q origin main

# As a cloud session: two remotes for the one repository, spelled differently.
git clone -q "$tmp/o/r.git" "$tmp/work"
git -C "$tmp/work" remote add github "$tmp/o/R"
git -C "$tmp/work" update-ref refs/remotes/github/main "$(git -C "$tmp/work" rev-parse HEAD)"
ln -s r.git "$tmp/o/R"

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api user --jq .login') echo me ;;
  'api user --jq [.login, (.id | tostring), (.name // "")] | @tsv') printf 'me\t1\tMe Myself\n' ;;
  'api repos/{owner}/{repo} --jq '*) echo o/r ;;
  'api repos/o/r --jq .clone_url') echo "$REMOTE" ;;
  'api repos/o/r/pulls?state=all&head=me:claude/task&per_page=100') printf '%s\n' "${PULLS:-[]}" ;;
  'api repos/o/r/pulls?state=all&head=o:claude/task&per_page=100') printf '%s\n' "${OWNER_PULLS:-[]}" ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" REMOTE="$tmp/o/r.git" GH_RETRY_SECONDS=0
unset CLAUDE_CODE_REMOTE

cd "$tmp/work"
run() {
  local expected=$1 status=0
  shift
  "$root/tools/start-branch.sh" "$@" >"$tmp/out" 2>&1 || status=$?
  [[ $status -eq $expected ]] || { cat "$tmp/out" >&2; echo "FAIL start-branch $*: expected exit $expected, got $status" >&2; exit 1; }
}
said() { grep -Fq -- "$1" "$tmp/out" || { cat "$tmp/out" >&2; echo "FAIL start-branch did not say: $1" >&2; exit 1; }; }
advance_main() {
  git -C "$tmp/up" commit -q --allow-empty -m "$1"
  git -C "$tmp/up" -c push.negotiate=false push -q origin main
  newest=$(git -C "$tmp/up" rev-parse main)
}
at() { [[ $(git rev-parse "$1") == "$2" ]] || { echo "FAIL $1 is $(git rev-parse "$1"), expected $2" >&2; exit 1; }; }

run 2
said 'name the branch'
run 2 main
said 'not a task branch'

advance_main two
run 0 claude/task
said 'claude/task starts from main of o/r'
at HEAD "$newest"
at origin/main "$newest"
at github/main "$newest"
[[ $(git branch --show-current) == claude/task ]] || { echo 'FAIL the branch is not checked out' >&2; exit 1; }
echo 'PASS a new branch starts from the newest main, and every remote of the repository has it'

git commit -q --allow-empty -m 'feat: work'
work=$(git rev-parse HEAD)
advance_main three
run 2 claude/task
said 'in no merged pull request'
at claude/task "$work"
PULLS='[{"number": 5, "state": "open", "merged_at": null, "head": {"sha": "'$work'"}}]' run 2 claude/task
said 'still has the open pull request #5'
at claude/task "$work"
OWNER_PULLS='[{"number": 7, "state": "open", "merged_at": null, "head": {"sha": "'$work'"}}]' run 2 claude/task
said 'still has the open pull request #7'
echo 'PASS a branch with unmerged work is left alone'

work_commit() {
  printf '%s\n' "$1" >"$1.txt" && git add "$1.txt" && git commit -qm "feat: $1"
}
pull_head() {
  git -c push.negotiate=false push -q origin "$2:refs/pull/$1/head"
}
merged_pull() {
  printf '[{"number": %s, "state": "closed", "merged_at": "%s", "head": {"sha": "%s"}}]' "$1" "${3:-2026-12-27T10:00:00Z}" "$2"
}

pull_head 5 "$work"
work_commit later
later=$(git rev-parse HEAD)
PULLS=$(merged_pull 5 "$work") run 2 claude/task
said 'has a commit that is not in its merged pull request #5'
said 'feat: later'
at claude/task "$later"
git reset -q --hard "$work"
PULLS=$(merged_pull 5 "$work") run 0 claude/task
at claude/task "$newest"
at github/main "$newest"
echo 'PASS a branch whose pull request merged starts again, and a commit that never got into it is kept'

work_commit second
second=$(git rev-parse HEAD)
git update-ref refs/remotes/github/claude/task "$second"
advance_main four
git fetch -q origin main
git checkout -q --detach FETCH_HEAD
git cherry-pick "$second" >/dev/null
rebased=$(git rev-parse HEAD)
pull_head 6 "$rebased"
git checkout -q claude/task
work_commit pushed-late
late=$(git rev-parse HEAD)
git update-ref refs/remotes/github/claude/task "$late"
PULLS=$(merged_pull 6 "$rebased" 2099-01-01T00:00:00Z) run 2 claude/task
said 'has a commit that is not in its merged pull request #6'
at claude/task "$late"
git reset -q --hard "$second"
PULLS="$(merged_pull 5 "$work")$(merged_pull 6 "$rebased" 2026-12-27T11:00:00Z)" run 0 claude/task
at claude/task "$newest"
! git rev-parse -q --verify refs/remotes/github/claude/task >/dev/null || { echo 'FAIL the deleted remote branch is still remembered' >&2; exit 1; }
echo 'PASS a branch that the merge rebased starts again, but not with a commit pushed after the merge'

git reset -q --hard "$second"
git merge -q --no-commit --no-ff "$newest" >/dev/null 2>&1
printf 'only in the merge\n' >second.txt && git add second.txt && git commit -qm 'merge with a change of its own'
merge=$(git rev-parse HEAD)
PULLS=$(merged_pull 6 "$rebased") run 2 claude/task
said 'has a commit that is not in its merged pull request #6'
said 'merge with a change of its own'
at claude/task "$merge"
git reset -q --hard "$second"
git merge -q --no-edit --no-ff "$newest" >/dev/null
PULLS=$(merged_pull 6 "$rebased") run 0 claude/task
git reset -q --hard "$work"
PULLS="$(merged_pull 5 "$work")$(merged_pull 6 "$rebased" 2026-12-27T11:00:00Z)" run 0 claude/task
at claude/task "$newest"
echo 'PASS a merge commit with a change of its own is kept, a plain merge of main is not, and an older merged head still counts'

work_commit contributor
mine=$(git rev-parse HEAD)
git update-ref refs/remotes/origin/claude/task "$mine"
OWNER_PULLS=$(merged_pull 6 "$rebased") run 2 claude/task
said 'has a commit that is not in its merged pull request #6'
at claude/task "$mine"
git update-ref -d refs/remotes/origin/claude/task
git reset -q --hard "$newest"
echo 'PASS a merged pull request of the owner from a branch of the same name does not cover a contributor'"'"'s commits'

git checkout -q --detach
git commit -q --allow-empty -m 'feat: on no branch'
loose=$(git rev-parse HEAD)
run 2 claude/task
said 'HEAD is detached at a commit that is on no branch'
at HEAD "$loose"
git checkout -q claude/task
mkdir -p sub "$(git rev-parse --git-path rebase-merge)"
(cd sub && run 2 claude/task)
said 'a rebase is in progress'
rmdir "$(git rev-parse --git-path rebase-merge)" sub
echo 'PASS a commit on no branch and a rebase in progress stop it, from a subfolder too'

git commit -q --allow-empty -m 'feat: thrown away'
advance_main five
run 0 claude/task --discard
at claude/task "$newest"
printf 'x\n' >tracked.txt && git add tracked.txt && git commit -qm 'feat: tracked' && printf 'y\n' >tracked.txt
run 2 claude/task --discard
said 'uncommitted changes'
echo 'PASS --discard drops commits, and uncommitted changes stop it'

git checkout -q -- tracked.txt
mkdir tools
cp "$root/tools/start-branch.sh" "$root/tools/gh-list.sh" "$root/tools/role.sh" "$root/tools/set-git-identity.sh" tools/
git config user.name Claude && git config user.email noreply@anthropic.com
CLAUDE_CODE_REMOTE=true sh tools/start-branch.sh claude/next >"$tmp/out" 2>&1 || { cat "$tmp/out" >&2; echo 'FAIL start-branch in a cloud session' >&2; exit 1; }
[[ $(git config user.email) == 1+me@users.noreply.github.com && $(git config user.name) == 'Me Myself' ]] ||
  { cat "$tmp/out" >&2; echo "FAIL the identity is $(git config user.name) <$(git config user.email)>" >&2; exit 1; }
echo 'PASS a cloud session whose identity is the agent'"'"'s gets the person'"'"'s'
