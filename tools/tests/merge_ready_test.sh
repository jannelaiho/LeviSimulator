#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/repo"
git -C "$tmp/repo" init -q
git -C "$tmp/repo" -c user.name=Tester -c user.email=test@example.invalid commit -q --allow-empty -m initial

export REAL_GIT="$(command -v git)"
cat >"$tmp/bin/git" <<'MOCK'
#!/bin/sh
case "$*" in
  *' fetch origin '*) exit 0 ;;
  *' worktree add '*) exit 0 ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
MOCK
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/upstream/project/pulls/42')
    jq -n --argjson draft "$DRAFT" --argjson merged "${MERGED:-false}" --arg body "$BODY" --arg login "$LOGIN" \
      '{draft:$draft,merged:$merged,body:$body,user:{login:$login},head:{ref:"feature",sha:"head",repo:{full_name:"upstream/project"}}}' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/files?per_page=100')
    jq -n --arg f "$FILE" '[[{filename:$f}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/reviews')
    jq -n --arg verdict "$VERDICT" --arg sha "$REVIEWED" --arg prefix "${PREFIX-Verdict: }" \
      '[[{state:"COMMENTED",commit_id:"older",body:"Verdict: no blocking findings",author_association:"OWNER"},
         {state:"COMMENTED",commit_id:$sha,body:($prefix + $verdict),author_association:"OWNER"},
         {state:"COMMENTED",commit_id:"head",body:"Verdict: no blocking findings",author_association:"NONE"}]]' ;;
  'api --paginate --slurp repos/upstream/project/pulls/42/commits?per_page=100')
    jq -n --arg m "$MESSAGE" --arg e "$EMAIL" '[[{commit:{message:$m,author:{email:$e},committer:{email:env.COMMITTER}}}]]' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >"$MERGE_ARGS"\n' >"$tmp/merge-pr.sh"
chmod +x "$tmp/bin/git" "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" MERGE_PR_SCRIPT="$tmp/merge-pr.sh" MERGE_ARGS="$tmp/args"

expect() {
  local expected=$1 message=$2
  local status=0
  rm -f "$MERGE_ARGS"
  (cd "$tmp/repo" && "$root/tools/merge-ready-pr.sh" 42 --repo upstream/project --confirm) >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output" "$MERGE_ARGS" 2>/dev/null; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-ready: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}

export COMMITTER=noreply@github.com EMAIL=person@example.invalid MESSAGE='fix: a change' DRAFT=false LOGIN=jannelaiho BODY=$'Closes #7\n\n- [x] `npm run test:pr` passed on the head commit' FILE=src/a.ts VERDICT='no blocking findings' REVIEWED=head
expect 0 '--reviewed-sha head --checks-passed --same-account-agent-review --confirm'
DRAFT=true expect 2 'is a draft'
MERGED=true expect 0 'already merged; nothing to do'
MERGED=true DRAFT=true expect 0 'already merged; nothing to do'
FILE=.github/workflows/x.yml expect 2 'may not change workflows'
BODY=$'Closes #7\n- [ ] `npm run test:pr` passed' expect 2 'tick the'
BODY='- [x] `npm run test:pr` passed on the head commit' expect 2 'links no issue'
BODY=$'Fixes: #7\n- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --checks-passed'
BODY='- [x] `npm run test:pr` passed, see #7' expect 2 'links no issue'
FILE=README.md BODY='' expect 2 'links no issue'
BODY=$'Related to #7\n- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --checks-passed'
LOGIN='dependabot[bot]' BODY='- [x] `npm run test:pr` passed' expect 0 '--reviewed-sha head --checks-passed'
VERDICT='blocking findings' expect 2 "latest review's verdict is blocking findings; fix them, then post a delta review"
PREFIX='**Verdict:** ' expect 0 '--reviewed-sha head --checks-passed'
PREFIX='**Verdict:** ' VERDICT='blocking findings' expect 2 "verdict is blocking findings"
PREFIX='Looks fine: ' REVIEWED=newest expect 0 '--reviewed-sha older --rebased-after-review'
MESSAGE=$'fix: a change\n\nCo-authored-by: Bot <bot@example.invalid>' expect 2 'Co-authored-by trailer'
EMAIL=noreply@anthropic.com expect 2 'authored or committed by an agent'
COMMITTER=noreply@anthropic.com expect 2 'authored or committed by an agent'
EMAIL=198982749+Copilot@users.noreply.github.com expect 2 'authored or committed by an agent'
FILE=README.md MESSAGE=$'docs: a change\n\nCo-authored-by: Bot <bot@example.invalid>' expect 2 'Co-authored-by trailer'
FILE=.claude/settings.json BODY='Closes #7' expect 2 'tick the'
REVIEWED=older expect 0 '--reviewed-sha older --rebased-after-review'
FILE=README.md BODY='Resolves #7' VERDICT='blocking findings' expect 0 '--reviewed-sha head --docs-only --confirm'
printf '%s\n' 'PASS merge-when-ready leaves merged pull requests alone and refuses drafts, workflow changes, unlinked issues, AI trailers, unticked checks, outsiders and blocking verdicts, with or without bold'
