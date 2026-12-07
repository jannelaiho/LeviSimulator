#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -f "$tmp/gh" "$tmp/calls" "$tmp/output"; rmdir "$tmp"' EXIT

cat >"$tmp/gh" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$GH_CALLS"
case "$1 $2" in
  "auth status")
    ;;
  "issue create")
    printf '%s\n' "https://github.com/jannelaiho/LeviSimulator/issues/999"
    ;;
  "project view")
    printf '%s\n' "PROJECT_ID"
    ;;
  "project field-list")
    if [[ "$*" == *"Todo"* ]]; then
      printf '%s\n' "TODO_OPTION_ID"
    else
      printf '%s\n' "STATUS_FIELD_ID"
    fi
    ;;
  "project item-add")
    printf '%s\n' "ITEM_ID"
    ;;
  "project item-edit")
    ;;
  *)
    exit 99
    ;;
esac
MOCK
chmod +x "$tmp/gh"
export GH_CALLS="$tmp/calls"
export PATH="$tmp:$PATH"

output=$(cd "$repo_root" && tools/create_issue.sh --type Task --title "Test task" --body "Test body")
[[ "$output" == *"Created Task issue: https://github.com/jannelaiho/LeviSimulator/issues/999"* ]]
grep -Fq 'issue create --title Test task --type Task --body Test body' "$GH_CALLS"
! grep -Fq 'project item-add' "$GH_CALLS"

: >"$GH_CALLS"
output=$(cd "$repo_root" && tools/create_issue.sh --type Feature --title "Test feature" --project owner/12)
[[ "$output" == *"Added to project owner/12 as Todo"* ]]
grep -Fq 'project item-add 12 --owner owner --url https://github.com/jannelaiho/LeviSimulator/issues/999 --format json --jq .id' "$GH_CALLS"
grep -Fq 'project item-edit --project-id PROJECT_ID --id ITEM_ID --field-id STATUS_FIELD_ID --single-select-option-id TODO_OPTION_ID' "$GH_CALLS"

if (cd "$repo_root" && tools/create_issue.sh --type Unknown --title "Invalid type") >/dev/null 2>&1; then
  printf '%s\n' "FAIL invalid type was accepted" >&2
  exit 1
fi

printf '%s\n' "PASS issue creation, project placement, and type validation"
