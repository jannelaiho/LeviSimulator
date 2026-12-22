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

# The id of the issue-level Priority field belongs to the repository's owner, and no endpoint lists issue fields, so
# it is read from the field values of an issue that has a priority (the target issue, else the latest ones).
# PRIORITY_FIELD_ID skips the lookup.
field_id=${PRIORITY_FIELD_ID:-}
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
priority=$(printf '%s' "${args[1]}" | tr '[:upper:]' '[:lower:]')
[[ "$issue" =~ ^[0-9]+$ ]] || fail "ISSUE must be a number"
case "$priority" in
  urgent|high|medium|low) ;;
  *) fail "priority must be urgent, high, medium, or low" ;;
esac
[[ "$confirm" == true ]] || fail "setting a priority requires --confirm"
command -v gh >/dev/null 2>&1 || fail "GitHub CLI (gh) is required"

if [[ -z "$field_id" ]]; then
  candidates=$(gh api "repos/{owner}/{repo}/issues?state=all&per_page=30" --jq '.[].number') ||
    fail "could not list issues (see the gh error above)"
  for candidate in "$issue" $candidates; do
    field_id=$(gh api "repos/{owner}/{repo}/issues/$candidate/issue-field-values" \
      --jq '[.[] | select(.issue_field_name == "Priority") | .issue_field_id][0] // empty') ||
      fail "could not read the field values of issue $candidate (see the gh error above)"
    [[ -z "$field_id" ]] || break
  done
  [[ -n "$field_id" ]] || fail "no issue in this repository has a Priority yet; set PRIORITY_FIELD_ID"
fi

value="$(printf '%s' "${priority:0:1}" | tr '[:lower:]' '[:upper:]')${priority:1}"
set_to=$(printf '{"issue_field_values":[{"field_id":%s,"value":"%s"}]}' "$field_id" "$value" |
  gh api -X POST "repos/{owner}/{repo}/issues/$issue/issue-field-values" --input - \
    --jq ".[] | select(.issue_field_id == $field_id) | .single_select_option.name")
[[ "$set_to" == "$value" ]] || fail "issue $issue's Priority is \"$set_to\", not $value"
printf 'Set issue %s Priority to %s\n' "$issue" "$value"
