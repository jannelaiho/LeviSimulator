#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -f "$tmp/gh" "$tmp/calls" "$tmp/output"; rmdir "$tmp"' EXIT

cat >"$tmp/gh" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$GH_CALLS"
case "$1 $2" in
  "api user")
    ;;
  "api repos/{owner}/{repo}/issues")
    printf '%s\n' "https://github.com/jannelaiho/LeviSimulator/issues/999"
    ;;
  "project view")
    printf '%s\n' "PROJECT_ID"
    ;;
  "project item-add")
    ;;
  *)
    exit 99
    ;;
esac
MOCK
chmod +x "$tmp/gh"
export GH_CALLS="$tmp/calls"
export PATH="$tmp:$PATH"

output=$(cd "$repo_root" && tools/create_issue.sh --confirm --type Task --priority low --title "Test task" --body "Test body")
[[ "$output" == *"Created Task issue with low priority: https://github.com/jannelaiho/LeviSimulator/issues/999"* ]]
grep -Fq 'api repos/{owner}/{repo}/issues -f title=Test task -f type=Task -f labels[]=priority: low -f body=Test body --jq .html_url' "$GH_CALLS"
! grep -Fq 'project item-add' "$GH_CALLS"

: >"$GH_CALLS"
output=$(cd "$repo_root" && tools/create_issue.sh --confirm --type Feature --priority urgent --title "Test feature" --project owner/12)
[[ "$output" == *"Added to project owner/12; configured workflows manage its status"* ]]
grep -Fq 'project view 12 --owner owner --format json --jq .id' "$GH_CALLS"
grep -Fq 'project item-add 12 --owner owner --url https://github.com/jannelaiho/LeviSimulator/issues/999' "$GH_CALLS"
! grep -Fq 'project item-edit' "$GH_CALLS"
! grep -Fq 'project field-list' "$GH_CALLS"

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

printf '%s\n' "PASS issue creation, project placement, type and priority validation"
