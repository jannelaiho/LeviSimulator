#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Set an issue's Priority field in the current repository.

Usage:
  tools/set_priority.sh --confirm ISSUE urgent|high|medium|low

Priority is the repository's issue-level field, which the project board shows as its Priority column.
USAGE
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 2
}

# The id of the issue-level Priority field. There is no repository endpoint that lists issue fields, so it was read
# from GET repos/OWNER/REPO/issues/N/issue-field-values on an issue that had a priority.
field_id=${PRIORITY_FIELD_ID:-50993446}
confirm=false
args=()
while (($#)); do
  case "$1" in
    --confirm) confirm=true; shift ;;
    --help|-h) usage; exit 0 ;;
    -*) fail "unknown option: $1" ;;
    *) args+=("$1"); shift ;;
  esac
done
((${#args[@]} == 2)) || fail "expected ISSUE and PRIORITY"
issue=${args[0]}
priority=${args[1]}
[[ "$issue" =~ ^[0-9]+$ ]] || fail "ISSUE must be a number"
case "$priority" in
  urgent|high|medium|low) ;;
  *) fail "priority must be urgent, high, medium, or low" ;;
esac
[[ "$confirm" == true ]] || fail "setting a priority requires --confirm"
command -v gh >/dev/null 2>&1 || fail "GitHub CLI (gh) is required"

value="$(printf '%s' "${priority:0:1}" | tr '[:lower:]' '[:upper:]')${priority:1}"
set_to=$(printf '{"issue_field_values":[{"field_id":%s,"value":"%s"}]}' "$field_id" "$value" |
  gh api -X POST "repos/{owner}/{repo}/issues/$issue/issue-field-values" --input - \
    --jq ".[] | select(.issue_field_id == $field_id) | .single_select_option.name")
[[ "$set_to" == "$value" ]] || fail "issue $issue's Priority is \"$set_to\", not $value"
printf 'Set issue %s Priority to %s\n' "$issue" "$value"
