#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/repo" "$tmp/bin"
git -C "$tmp/repo" init -q
git -C "$tmp/repo" -c user.name=Tester -c user.email=test@example.invalid commit -q --allow-empty -m initial
sha=$(git -C "$tmp/repo" rev-parse HEAD)
git -C "$tmp/repo" update-ref refs/remotes/origin/main "$sha"
git -C "$tmp/repo" worktree add -q -b feature "$tmp/worktree"

export REAL_GIT="$(command -v git)" TEST_SHA="$sha"
cat >"$tmp/bin/git" <<'EOF'
#!/bin/sh
case "$*" in
  *' fetch origin') exit 0 ;;
  *' ls-remote origin '*) printf '%s\t%s\n' "$TEST_SHA" ref; exit 0 ;;
  *' push '*) echo 'unexpected push' >&2; exit 1 ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
EOF
cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
case "$*" in
  'repo view --json nameWithOwner --jq .nameWithOwner') echo upstream/project ;;
  'pr view 42 --repo upstream/project --json state,baseRefName,headRefName,headRefOid,author')
    jq -n --arg sha "$TEST_SHA" '{state:"OPEN",baseRefName:"main",headRefName:"feature",headRefOid:$sha,author:{login:"author"}}' ;;
  'api repos/upstream/project/pulls/42 --jq .head.repo.full_name // ""') echo upstream/project ;;
  'pr view 42 --repo upstream/project --json files --jq .files[].path') echo src/example.ts ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits')
    jq -n --arg login "$COMMIT_AUTHOR" '[[{author: (if $login == "" then null else {login:$login} end)}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    jq -n --arg sha "$TEST_SHA" --arg login "$REVIEWER" --arg body "$REVIEW_BODY" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:$login},body:$body}]]' ;;
  'pr checks 42 --repo upstream/project --watch') exit 41 ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/git" "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" COMMIT_AUTHOR=author REVIEWER=author REVIEW_BODY='Verdict: no blocking findings'

check_gate() {
  local expected=$1
  shift
  local status=0
  (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --worktree "$tmp/worktree" --reviewed-sha "$sha" --batch-e2e-passed --confirm "$@") >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]]; then
    cat "$tmp/output" >&2
    printf 'FAIL merge review gate: expected %s, got %s\n' "$expected" "$status" >&2
    exit 1
  fi
}

check_gate 2
check_gate 2 --same-account-agent-review
REVIEW_BODY='Verdict: no blocking findings. Independent agent review: verified separately.' check_gate 41 --same-account-agent-review
REVIEWER=other check_gate 41
COMMIT_AUTHOR='' REVIEWER=other check_gate 2
mkdir "$tmp/worktree/subdir"
if (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --worktree "$tmp/worktree/subdir" --reviewed-sha "$sha" --batch-e2e-passed --confirm) >"$tmp/output" 2>&1; then
  printf '%s\n' 'FAIL merge accepted a subdirectory instead of a worktree root' >&2
  exit 1
fi
grep -Fq -- '--worktree must be a worktree root' "$tmp/output"
printf '%s\n' 'PASS independent review gate and explicit same-account agent attestation'
printf '%s\n' 'PASS merge rejects a worktree subdirectory before any GitHub writes'
