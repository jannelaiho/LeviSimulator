#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat >"$tmp/gh" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$GH_CALLS"
# set_priority.sh pipes its JSON in; a mock that exits first makes that printf die of SIGPIPE under pipefail,
# which only happens when the machine is loaded enough for the mock to win the race.
case "$*" in *"--input -"*) cat >/dev/null ;; esac
case "$1 $2" in
  "api user")
    printf '%s\n' tester
    ;;
  "api repos/{owner}/{repo}/issues")
    printf '%s\n' "https://github.com/jannelaiho/LeviSimulator/issues/999"
    ;;
  "project view")
    printf '%s\n' "PROJECT_ID"
    ;;
  "project item-add")
    ;;
  "api -X")
    case "$*" in
      *assignees*) printf '%s\n' "${GH_ASSIGNED-tester}" ;;
      *) printf '%s\n' "$GH_SET_TO" ;;
    esac
    ;;
  *)
    exit 99
    ;;
esac
MOCK
chmod +x "$tmp/gh"
export GH_CALLS="$tmp/calls"
export PATH="$tmp:$PATH"
export GH_SET_TO=Low
export PRIORITY_FIELD_ID=1 # skips set_priority.sh's field lookup, which the mock does not serve

output=$(cd "$repo_root" && tools/create_issue.sh --confirm --type Task --priority low --title "Test task" --body "Test body")
[[ "$output" == *"Created Task issue with low priority: https://github.com/jannelaiho/LeviSimulator/issues/999"* ]]
grep -Fq 'api repos/{owner}/{repo}/issues -f title=Test task -f type=Task -f body=Test body --jq .html_url' "$GH_CALLS"
grep -Fq -- 'api -X POST repos/{owner}/{repo}/issues/999/issue-field-values --input -' "$GH_CALLS"
if grep -Fq 'labels[]' "$GH_CALLS"; then printf '%s\n' 'FAIL unexpected call' >&2; exit 1; fi
if grep -Fq 'project item-add' "$GH_CALLS"; then printf '%s\n' 'FAIL unexpected call' >&2; exit 1; fi

: >"$GH_CALLS"
export GH_SET_TO=Urgent
output=$(cd "$repo_root" && tools/create_issue.sh --confirm --type Feature --priority urgent --title "Test feature" --project owner/12)
[[ "$output" == *"Added to project owner/12; configured workflows manage its status"* ]]
grep -Fq 'project view 12 --owner owner --format json --jq .id' "$GH_CALLS"
grep -Fq 'project item-add 12 --owner owner --url https://github.com/jannelaiho/LeviSimulator/issues/999' "$GH_CALLS"
if grep -Fq 'project item-edit' "$GH_CALLS"; then printf '%s\n' 'FAIL unexpected call' >&2; exit 1; fi
if grep -Fq 'project field-list' "$GH_CALLS"; then printf '%s\n' 'FAIL unexpected call' >&2; exit 1; fi

if (cd "$repo_root" && tools/create_issue.sh --confirm --type Unknown --priority low --title "Invalid type") >/dev/null 2>&1; then
  printf '%s\n' "FAIL invalid type was accepted" >&2
  exit 1
fi
for priority in '' critical; do
  if (cd "$repo_root" && tools/create_issue.sh --confirm --type Task --priority "$priority" --title "No priority") >/dev/null 2>&1; then
    printf 'FAIL priority "%s" was accepted\n' "$priority" >&2
    exit 1
  fi
done

: >"$GH_CALLS"
export GH_SET_TO=Medium
output=$(cd "$repo_root" && sh tools/create_issue.sh --confirm --type bug --priority Medium --title "Under sh" --assignee @me)
[[ "$output" == *"Created Bug issue with medium priority"*"Assigned to tester"* ]]
grep -Fq -- 'api -X POST repos/{owner}/{repo}/issues/999/assignees -f assignees[]=tester' "$GH_CALLS"
if (cd "$repo_root" && GH_ASSIGNED= tools/create_issue.sh --confirm --type Bug --priority medium --title "Not assignable" --assignee nobody) >/dev/null 2>&1; then
  printf '%s\n' "FAIL an assignee GitHub left out was reported as assigned" >&2
  exit 1
fi

export GH_SET_TO=High
if (cd "$repo_root" && tools/set_priority.sh --confirm 5 low) >/dev/null 2>&1; then
  printf '%s\n' "FAIL a Priority that did not take was reported as set" >&2
  exit 1
fi
output=$(cd "$repo_root" && tools/set_priority.sh --confirm 5 High)
[[ "$output" == "Set issue 5 Priority to High" ]]

printf '%s\n' "PASS issue creation, assignment under sh, project placement, type and priority validation"
