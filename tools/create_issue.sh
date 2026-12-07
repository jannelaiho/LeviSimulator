#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Create a typed issue in the current repository.

Usage:
  tools/create_issue.sh --type Bug|Feature|Task --title TITLE [--body TEXT | --body-file PATH]
                        [--project OWNER/NUMBER]

--project adds the issue to that GitHub Project and sets its Status to Todo.
EOF
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 2
}

issue_type=""
title=""
body=""
body_file=""
project=""

while (($#)); do
  case "$1" in
    --type)
      (($# >= 2)) || fail "--type requires a value"
      issue_type=$2
      shift 2
      ;;
    --title)
      (($# >= 2)) || fail "--title requires a value"
      title=$2
      shift 2
      ;;
    --body)
      (($# >= 2)) || fail "--body requires a value"
      body=$2
      shift 2
      ;;
    --body-file)
      (($# >= 2)) || fail "--body-file requires a path"
      body_file=$2
      shift 2
      ;;
    --project)
      (($# >= 2)) || fail "--project requires OWNER/NUMBER"
      project=$2
      shift 2
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      fail "unknown option: $1"
      ;;
  esac
done

[[ -n "$title" ]] || fail "--title is required"
case "$issue_type" in
  Bug|Feature|Task) ;;
  *) fail "--type must be Bug, Feature, or Task" ;;
esac
[[ -z "$body_file" || -z "$body" ]] || fail "use either --body or --body-file, not both"
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ -n "$body_file" && "$body_file" != /* ]]; then
  body_file="$(pwd)/$body_file"
fi
[[ -z "$body_file" || -f "$body_file" ]] || fail "body file not found: $body_file"

project_owner=""
project_number=""
if [[ -n "$project" ]]; then
  if [[ "$project" =~ ^([^/]+)/([0-9]+)$ ]]; then
    project_owner=${BASH_REMATCH[1]}
    project_number=${BASH_REMATCH[2]}
  else
    fail "--project must be OWNER/NUMBER"
  fi
fi

command -v gh >/dev/null 2>&1 || fail "GitHub CLI (gh) is required"
cd "$repo_root"
gh auth status >/dev/null

project_id=""
status_field_id=""
todo_option_id=""
if [[ -n "$project" ]]; then
  project_id=$(gh project view "$project_number" --owner "$project_owner" --format json --jq .id)
  status_field_id=$(
    gh project field-list "$project_number" --owner "$project_owner" --format json \
      --jq '.fields[] | select(.name == "Status") | .id'
  )
  todo_option_id=$(
    gh project field-list "$project_number" --owner "$project_owner" --format json \
      --jq '.fields[] | select(.name == "Status") | .options[] | select(.name == "Todo") | .id'
  )
  [[ -n "$project_id" ]] || fail "could not find project $project"
  [[ -n "$status_field_id" && -n "$todo_option_id" ]] || fail "project $project must have a Status field with a Todo option"
fi

if [[ -n "$body_file" ]]; then
  issue_url=$(gh issue create --title "$title" --type "$issue_type" --body-file "$body_file")
else
  issue_url=$(gh issue create --title "$title" --type "$issue_type" --body "$body")
fi

printf 'Created %s issue: %s\n' "$issue_type" "$issue_url"

if [[ -n "$project" ]]; then
  item_id=$(gh project item-add "$project_number" --owner "$project_owner" --url "$issue_url" --format json --jq .id)
  gh project item-edit \
    --project-id "$project_id" \
    --id "$item_id" \
    --field-id "$status_field_id" \
    --single-select-option-id "$todo_option_id"
  printf 'Added to project %s as Todo\n' "$project"
fi
