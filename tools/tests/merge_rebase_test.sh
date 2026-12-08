#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/repo" "$tmp/bin"
git -C "$tmp/repo" init -q
git -C "$tmp/repo" config user.name Tester
git -C "$tmp/repo" config user.email test@example.invalid
echo base >"$tmp/repo/example.ts"
git -C "$tmp/repo" add example.ts
git -C "$tmp/repo" commit -q -m initial
base=$(git -C "$tmp/repo" rev-parse HEAD)
git -C "$tmp/repo" branch feature "$base"
git -C "$tmp/repo" worktree add -q "$tmp/worktree" feature
echo feature >"$tmp/worktree/feature.ts"
git -C "$tmp/worktree" add feature.ts
git -C "$tmp/worktree" commit -q -m feature
reviewed=$(git -C "$tmp/worktree" rev-parse HEAD)
echo main >"$tmp/repo/main.ts"
git -C "$tmp/repo" add main.ts
git -C "$tmp/repo" commit -q -m main
main=$(git -C "$tmp/repo" rev-parse HEAD)
git -C "$tmp/repo" update-ref refs/remotes/origin/main "$main"
git -C "$tmp/worktree" rebase "$main" >/dev/null
head=$(git -C "$tmp/worktree" rev-parse HEAD)

export REAL_GIT
REAL_GIT="$(command -v git)"
cat >"$tmp/bin/git" <<'EOF'
#!/bin/sh
case "$*" in
  *' fetch origin') exit 0 ;;
  *' ls-remote origin refs/heads/main') printf '%s\t%s\n' "$TEST_MAIN" ref; exit 0 ;;
  *' ls-remote origin refs/heads/feature') printf '%s\t%s\n' "$TEST_HEAD" ref; exit 0 ;;
  *push*) exit 41 ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
EOF
cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
case "$*" in
  'repo view --json nameWithOwner --jq .nameWithOwner') echo upstream/project ;;
  'pr view 42 --repo upstream/project --json state,baseRefName,headRefName,headRefOid,author')
    jq -n --arg sha "$TEST_HEAD" \
      '{state:"OPEN",baseRefName:"main",headRefName:"feature",headRefOid:$sha,author:{login:"author"}}' ;;
  'api repos/upstream/project/pulls/42 --jq .head.repo.full_name // ""') echo upstream/project ;;
  'pr view 42 --repo upstream/project --json files --jq .files[].path') echo feature.ts ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits')
    jq -n '[[{author:{login:"author"}}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    jq -n --arg sha "$TEST_REVIEWED" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:"reviewer"},body:"Verdict: no blocking findings"}]]' ;;
  'pr view 42 --repo upstream/project --json headRefOid --jq .headRefOid') echo "$TEST_HEAD" ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/git" "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" TEST_HEAD="$head" TEST_REVIEWED="$reviewed" TEST_MAIN="$main"

run_merge() {
  local status=0
  (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 \
    --worktree "$tmp/worktree" --reviewed-sha "$reviewed" \
    --batch-e2e-passed --confirm "$@") >"$tmp/output" 2>&1 || status=$?
  printf '%s' "$status"
}

status=$(run_merge)
test "$status" = 2
grep -Fq 'reviewed SHA does not match the current PR head' "$tmp/output"
status=$(run_merge --rebased-after-review)
test "$status" = 41

echo changed >>"$tmp/worktree/feature.ts"
git -C "$tmp/worktree" add feature.ts
git -C "$tmp/worktree" commit -q -m "change after review"
TEST_HEAD=$(git -C "$tmp/worktree" rev-parse HEAD)
export TEST_HEAD
status=$(run_merge --rebased-after-review)
test "$status" = 2
grep -Fq 'current PR patch differs from the reviewed patch' "$tmp/output"

printf '%s\n' 'PASS merge accepts only a patch-equivalent rebase after review'
