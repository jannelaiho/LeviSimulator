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
  *' ls-remote --exit-code origin refs/heads/feature')
    [ "${RACE:-false}" = stuck ] && { printf '%s\t%s\n' "$TEST_SHA" ref; exit 0; }
    exit 2 ;;
  *' ls-remote origin refs/heads/feature')
    if [ -f "${PUSH_MARKER:-/dev/null}" ]; then
      # RACE: the branch is still there at the first check after the merge, then gone.
      [ "${RACE:-false}" != false ] && [ ! -f "$PUSH_MARKER.seen" ] && { : >"$PUSH_MARKER.seen"; printf '%s\t%s\n' "$TEST_SHA" ref; }
      exit 0
    fi
    printf '%s\t%s\n' "$TEST_SHA" ref; exit 0 ;;
  *' push origin --delete '*) [ "${RACE:-false}" != false ] && { echo 'remote ref does not exist' >&2; exit 1; }; exit 0 ;;
  *' ls-remote origin '*) printf '%s\t%s\n' "$TEST_SHA" ref; exit 0 ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
EOF
cat >"$tmp/bin/gh" <<'EOF'
#!/bin/sh
case "$*" in
  'api repos/{owner}/{repo} --jq .full_name') echo upstream/project ;;
  'api --paginate repos/upstream/project/pulls?state=open&base='*) ;;
  'api repos/upstream/project/pulls/42')
    jq -n --arg sha "$TEST_SHA" --arg body "${PR_BODY:-Closes: #7
Related to #8, fixes #9, still unresolved #10}" \
      '{state:"open",body:$body,base:{ref:"main"},head:{ref:"feature",sha:$sha,repo:{full_name:"upstream/project"}},user:{login:"author"}}' ;;
  'api -X PUT repos/upstream/project/pulls/42/merge -f merge_method=squash -f sha='*' -f commit_title=null (#42) -f commit_message=')
    if [ "${ALLOW_PUSH:-false}" = true ]; then : >"$PUSH_MARKER"; else echo 'gh: unexpected merge (HTTP 405)' >&2; exit 1; fi ;;
  'api repos/upstream/project/issues/7 --jq if .pull_request then "pr" else .state end') echo open ;;
  'api repos/upstream/project/issues/9 --jq if .pull_request then "pr" else .state end') echo closed ;;
  'api repos/upstream/project/issues/10 --jq if .pull_request then "pr" else .state end') echo open ;;
  'api -X PATCH repos/upstream/project/issues/'*) printf '%s\n' "$*" >>"$CLOSED" ;;
  'api -X PATCH repos/upstream/project/pulls/42 -f body='*) for body; do :; done; printf '%s' "${body#body=}" >"$BODY_PATCH" ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100') jq -n '[[{filename:"src/example.ts"}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits')
    jq -n --arg login "$COMMIT_AUTHOR" '[[{author: (if $login == "" then null else {login:$login} end)}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    jq -n --arg sha "$TEST_SHA" --arg login "$REVIEWER" --arg body "$REVIEW_BODY" \
      '[[{commit_id:$sha,state:"COMMENTED",user:{login:$login},body:$body,author_association:env.ASSOCIATION}]]' ;;
  'api repos/upstream/project/pulls/42 --jq .head.sha') echo "$TEST_SHA" ;;
  'api repos/upstream/project/pulls/42 --jq if .merged then "merged" else .state end')
    count=$(cat "$STATE_COUNT")
    count=$((count + 1))
    echo "$count" > "$STATE_COUNT"
    if [ "$count" -le "$OPEN_CHECKS" ]; then echo open; else echo merged; fi ;;
  'api repos/upstream/project/commits/'*'/check-runs?check_name=T0&filter=all&per_page=100')
    [ "${T0:-}" != unreadable ] || { echo 'gh: Forbidden (HTTP 403)' >&2; exit 1; }
    jq -n --arg c "${T0:-success}" '{check_runs:[{id:1,name:"T0",status:"completed",conclusion:$c,app:{slug:"github-actions"},html_url:"https://example.invalid/actions/runs/5/job/6"}]}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/git" "$tmp/bin/gh"
printf '#!/bin/sh\nexit 0\n' >"$tmp/bin/sleep"
chmod +x "$tmp/bin/sleep"
export CLOSED="$tmp/closed" ASSOCIATION=OWNER PATH="$tmp/bin:$PATH" COMMIT_AUTHOR=author REVIEWER=author REVIEW_BODY='Verdict: no blocking findings'
export STATE_COUNT="$tmp/state-count" OPEN_CHECKS=30
echo 0 >"$STATE_COUNT"

check_gate() {
  # REACHED=true means the gate passed and the squash merge itself was attempted, which the mock refuses unless allowed.
  local expected=$1 reached=false
  [[ ${REACHED:-false} == true ]] && reached=true
  shift
  local status=0
  (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --worktree "$tmp/worktree" --reviewed-sha "$sha" --checks-passed --confirm "$@") >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]]; then
    cat "$tmp/output" >&2
    printf 'FAIL merge review gate: expected %s, got %s\n' "$expected" "$status" >&2
    exit 1
  fi
  if [[ $reached == true ]] && ! grep -Fq 'GitHub refused the squash merge' "$tmp/output"; then
    cat "$tmp/output" >&2
    echo 'FAIL merge gate did not reach the squash merge' >&2
    exit 1
  fi
}

check_gate 3
check_gate 3 --same-account-agent-review
REVIEW_BODY='Verdict: no blocking findings. Independent agent review: verified separately.' REACHED=true check_gate 3 --same-account-agent-review
REVIEW_BODY='**Verdict:** no blocking findings
**Independent agent review:** a separate agent.' REACHED=true check_gate 3 --same-account-agent-review
check_gate 3 --same-account-agent-review
grep -Fq 'lacks the "Independent agent review: <who>" line' "$tmp/output"
REVIEW_BODY='Verdict: blocking findings' check_gate 3
grep -Fq 'post a delta review on the head' "$tmp/output"
REVIEWER=other REVIEW_BODY='Verdict: blocking findings, it lacks "Verdict: no blocking findings"' check_gate 3
grep -Fq 'post a delta review on the head' "$tmp/output"
ASSOCIATION=NONE REVIEWER=outsider REVIEW_BODY='Verdict: no blocking findings. Independent agent review: verified separately.' check_gate 3 --same-account-agent-review
grep -Fq 'post a delta review on the head' "$tmp/output"
REVIEWER=other REACHED=true check_gate 3
not_tried() { if grep -Fq 'squash merge' "$tmp/output"; then echo 'FAIL merge went on past the T0 check' >&2; exit 1; fi; }
T0=failure REVIEWER=other check_gate 3
not_tried
grep -Fq 'merge-pr: the T0 check on GitHub did not pass' "$tmp/output"
T0=unreadable REVIEWER=other check_gate 2
not_tried
grep -Fq 'merge-pr: could not read the T0 check' "$tmp/output"
COMMIT_AUTHOR='' REVIEWER=other check_gate 3
mkdir "$tmp/worktree/subdir"
if (cd "$tmp/repo" && "$root/tools/merge-pr.sh" 42 --worktree "$tmp/worktree/subdir" --reviewed-sha "$sha" --checks-passed --confirm) >"$tmp/output" 2>&1; then
  printf '%s\n' 'FAIL merge accepted a subdirectory instead of a worktree root' >&2
  exit 1
fi
grep -Fq -- '--worktree must be a worktree root' "$tmp/output"

export ALLOW_PUSH=true REVIEWER=other STATE_COUNT="$tmp/state-count" PUSH_MARKER="$tmp/pushed"
echo 0 >"$STATE_COUNT"
export OPEN_CHECKS=30
check_gate 2
grep -Fq -- 'did not mark the PR merged within 30 checks' "$tmp/output"
[[ -d "$tmp/worktree" ]] || { echo 'FAIL timeout removed the worktree' >&2; exit 1; }

echo 0 >"$STATE_COUNT"
rm "$PUSH_MARKER"
export OPEN_CHECKS=2
check_gate 0
[[ $(cat "$STATE_COUNT") = 3 && ! -d "$tmp/worktree" ]] || {
  echo 'FAIL delayed merge did not clean up after GitHub reported it merged' >&2
  exit 1
}
git -C "$tmp/repo" worktree add -q "$tmp/worktree" feature 2>/dev/null || git -C "$tmp/repo" worktree add -q -B feature "$tmp/worktree" "$sha"
echo 0 >"$STATE_COUNT"
rm -f "$PUSH_MARKER" "$PUSH_MARKER.seen"
RACE=true check_gate 0
grep -Fq 'was already removed' "$tmp/output"
[[ $(sort -u "$CLOSED") = 'api -X PATCH repos/upstream/project/issues/7 -f state=closed -f state_reason=completed' ]] || {
  echo 'FAIL merge did not close exactly the open issue the description closes' >&2; cat "$CLOSED" >&2; exit 1; }
git -C "$tmp/repo" worktree add -q -B feature "$tmp/worktree" "$sha"
echo 0 >"$STATE_COUNT"
rm -f "$PUSH_MARKER" "$PUSH_MARKER.seen"
RACE=stuck check_gate 2
grep -Fq 'could not delete the remote branch' "$tmp/output"
[[ -d "$tmp/worktree" ]] || { echo 'FAIL a failed delete removed the worktree' >&2; exit 1; }
echo 0 >"$STATE_COUNT"
rm -f "$PUSH_MARKER" "$PUSH_MARKER.seen"
export BODY_PATCH="$tmp/body-patch"
PR_BODY=$'Closes #7\n\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_' check_gate 0
[[ $(cat "$BODY_PATCH") = 'Closes #7' ]] || { echo 'FAIL merge did not strip the Generated by Claude Code footer' >&2; cat "$BODY_PATCH" >&2; exit 1; }
printf '%s\n' 'PASS independent review gate and explicit same-account agent attestation, bold or plain, naming the missing line'
printf '%s\n' 'PASS merge rejects a worktree subdirectory before any GitHub writes'
printf '%s\n' 'PASS merge cleanup waits for GitHub and preserves the worktree on timeout'
printf '%s\n' 'PASS merge treats a branch deleted by the cleanup workflow as removed, and stops when a delete really fails'
printf '%s\n' 'PASS merge closes the open issues the description names and strips the Generated by Claude Code footer'
