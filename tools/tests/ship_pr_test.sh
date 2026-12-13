#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"

# The mock records every write in $CALLS. After the label is added, the pull request merges (OUTCOME=merge), gets
# the workflow's refusal comment (OUTCOME=refuse) or nothing happens (OUTCOME=silent).
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
labelled() { grep -q '^label$' "$CALLS"; }
case "$*" in
  'api repos/up/project/pulls/7')
    jq -n --argjson merged "${ALREADY_MERGED:-false}" --argjson draft "$DRAFT" --arg label "$LABEL" \
      '{state:"open",merged:$merged,draft:$draft,labels:([$label] | map(select(. != "")) | map({name:.}))}' ;;
  'api repos/up/project/pulls/7 --jq .merged')
    if labelled && [ "$OUTCOME" = merge ]; then echo true; else echo false; fi ;;
  'api --paginate --slurp repos/up/project/issues/7/comments?per_page=100')
    if labelled && [ "$OUTCOME" = refuse ]; then
      jq -n --arg refusal "${REFUSAL:-Not merged: no passing test:pr record}" '[[{id:10,user:{login:"github-actions[bot]"},body:"Not merged: an old refusal"},
               {id:11,body:"<!-- test:pr record -->\n- Tested: `abc`\n- Selection: `smoke`",html_url:"https://example.invalid/r"},
               {id:12,user:{login:"github-actions[bot]"},body:$refusal}]]'
    elif [ -n "${NO_RECORD:-}" ]; then
      jq -n '[[]]'
    else
      jq -n '[[{id:10,user:{login:"github-actions[bot]"},body:"Not merged: an old refusal"},
               {id:11,body:"<!-- test:pr record -->\n- Tested: `abc`\n- Selection: `smoke`",html_url:"https://example.invalid/r"}]]'
    fi ;;
  'api --paginate --slurp repos/up/project/pulls/7/files?per_page=100') jq -n '[[{filename:"tools/ship-pr.sh"}]]' ;;
  'api -X POST repos/up/project/pulls/7/ccr/ready_for_review') echo ready >>"$CALLS" ;;
  'api -X DELETE repos/up/project/issues/7/labels/ready%20to%20merge') echo unlabel >>"$CALLS" ;;
  'api repos/up/project/issues/7/labels -f labels[]=ready to merge') echo label >>"$CALLS" ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" SHIP_PR_POLL=0

ship() {
  local expected=$1 message=$2 status=0
  shift 2
  : >"$CALLS"
  "$root/tools/ship-pr.sh" 7 --repo up/project "$@" >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL ship-pr: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
}

export DRAFT=true LABEL= OUTCOME=merge
ship 2 'merging requires --confirm'
ship 0 'MERGED pull request 7' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'ready label' ]
grep -Fq '  - Selection: `smoke`' "$tmp/output"
DRAFT=false LABEL='ready to merge' ship 0 'MERGED' --confirm
[ "$(paste -sd' ' "$CALLS")" = 'unlabel label' ]
OUTCOME=refuse ship 1 'Not merged: no passing test:pr record' --confirm
! grep -Fq 'an old refusal' "$tmp/output"
grep -Fq 'NOT MERGED: pull request 7 was refused' "$tmp/output"
OUTCOME=silent ship 1 'no answer from the merge workflow within 0 s' --confirm --timeout 0
# A refusal about main moving retries only from the pull request's own branch (the mock reports none), so here it just fails.
OUTCOME=refuse REFUSAL='Not merged: GitHub refused the squash merge; rebase it' ship 1 'NOT MERGED' --confirm
NO_RECORD=1 ship 0 'warning: no test:pr record on this pull request' --confirm
ALREADY_MERGED=true ship 0 'already merged' --confirm
[ ! -s "$CALLS" ]
ship 2 'whole number' --confirm --timeout soon

printf '%s\n' 'PASS ship-pr marks ready, relabels once, and reports the merge, the refusal or the timeout'
