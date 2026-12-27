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
  'api repos/{owner}/{repo} --jq '*) echo o/r ;;
  'api repos/o/r --jq .clone_url') echo "$REMOTE" ;;
  'api repos/o/r/pulls?state=all&head=me:claude/task&per_page=100') printf '%s\n' "${PULLS:-[]}" ;;
  'api repos/o/r/pulls?state=all&head=o:claude/task&per_page=100') printf '%s\n' "${OWNER_PULLS:-[]}" ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" REMOTE="$tmp/o/r.git" GH_RETRY_SECONDS=0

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

merged='[{"number": 5, "state": "closed", "merged_at": "2026-12-27T10:00:00Z", "head": {"sha": "'$work'"}}]'
git commit -q --allow-empty -m 'feat: later work'
later=$(git rev-parse HEAD)
PULLS=$merged run 2 claude/task
said 'made after its pull request merged, or never pushed'
at claude/task "$later"
git reset -q --hard "$work"
echo dirty >file.txt && git add file.txt && git commit -qm 'chore: a file' && git reset -q --hard "$work"
PULLS=$merged run 0 claude/task
at claude/task "$newest"
at github/main "$newest"
echo 'PASS a branch whose pull request merged starts again from the newest main'

# The merge workflow rebased the branch before merging: the merged head is not the local one, but the push is remembered.
git commit -q --allow-empty -m 'feat: second'
second=$(git rev-parse HEAD)
git update-ref refs/remotes/github/claude/task "$second"
advance_main four
PULLS='[{"number": 6, "state": "closed", "merged_at": "2099-01-01T00:00:00Z", "head": {"sha": "0000000000000000000000000000000000000001"}}]' run 0 claude/task
at claude/task "$newest"
! git rev-parse -q --verify refs/remotes/github/claude/task >/dev/null || { echo 'FAIL the deleted remote branch is still remembered' >&2; exit 1; }
echo 'PASS a pushed branch that the merge rebased starts again, and its deleted remote branch is forgotten'

git commit -q --allow-empty -m 'feat: pushed after the merge'
after=$(git rev-parse HEAD)
git update-ref refs/remotes/github/claude/task "$after"
PULLS='[{"number": 6, "state": "closed", "merged_at": "2026-12-27T11:00:00Z", "head": {"sha": "'$second'"}}]' run 2 claude/task
said 'made after its pull request merged, or never pushed'
at claude/task "$after"
git update-ref -d refs/remotes/github/claude/task
git reset -q --hard "$newest"
echo 'PASS a commit pushed after the merge is kept'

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
