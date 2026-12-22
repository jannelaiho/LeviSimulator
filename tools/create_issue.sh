#!/usr/bin/env bash
# `sh tools/create_issue.sh` runs dash in cloud sessions, which has no pipefail: run under bash instead.
if [ -z "${BASH_VERSION:-}" ]; then exec bash "$0" "$@"; fi
set -euo pipefail

usage() {
  cat <<'EOF'
Create an issue with a type and a priority in the current repository.

Usage:
  tools/create_issue.sh --confirm --type Bug|Feature|Task --priority urgent|high|medium|low --title TITLE
                        [--body TEXT | --body-file PATH] [--assignee LOGIN|@me] [--project OWNER/NUMBER]

--priority sets the issue's Priority field (tools/set_priority.sh), which the project board shows.

--assignee assigns the new issue (@me: the signed-in GitHub user), which moves it to In Progress on the board.

--project adds the issue to that GitHub Project (a user or an organization may own it; it needs GraphQL, so it fails in cloud sessions: leave it out there); its configured workflows manage Status.
EOF
}

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 2
}

issue_type=""
priority=""
title=""
body=""
body_file=""
project=""
assignee=""
confirm=false

while (($#)); do
  case "$1" in
    --confirm)
      confirm=true
      shift
      ;;
    --type)
      (($# >= 2)) || fail "--type requires a value"
      issue_type=$2
      shift 2
      ;;
    --priority)
      (($# >= 2)) || fail "--priority requires a value"
      priority=$2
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
    --assignee)
      (($# >= 2)) || fail "--assignee requires a login or @me"
      assignee=$2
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
priority=$(printf '%s' "$priority" | tr '[:upper:]' '[:lower:]')
issue_type=$(printf '%s' "$issue_type" | tr '[:upper:]' '[:lower:]')
case "$issue_type" in bug) issue_type=Bug ;; feature) issue_type=Feature ;; task) issue_type=Task ;; esac
case "$issue_type" in
  Bug|Feature|Task) ;;
  *) fail "--type must be Bug, Feature, or Task" ;;
esac
case "$priority" in
  urgent|high|medium|low) ;;
  *) fail "--priority must be urgent, high, medium, or low" ;;
esac
[[ -z "$body_file" || -z "$body" ]] || fail "use either --body or --body-file, not both"
[[ "$confirm" == true ]] || fail "creating an issue requires --confirm"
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
login=$(gh api user --jq .login)
[[ "$assignee" != "@me" ]] || assignee=$login

if [[ -n "$project" ]]; then
  project_err=$(mktemp)
  project_id=$(gh project view "$project_number" --owner "$project_owner" --format json --jq .id 2>"$project_err") ||
    fail "could not read project $project ($(cat "$project_err")). Project calls use GraphQL, which is blocked in cloud sessions, and need a token with the project scope; leave --project out there"
  rm -f "$project_err"
  [[ -n "$project_id" && "$project_id" != null ]] || fail "could not find project $project"
fi

if [[ -n "$body_file" ]]; then
  issue_url=$(gh api 'repos/{owner}/{repo}/issues' -f title="$title" -f type="$issue_type" \
    -F body=@"$body_file" --jq .html_url)
else
  issue_url=$(gh api 'repos/{owner}/{repo}/issues' -f title="$title" -f type="$issue_type" \
    -f body="$body" --jq .html_url)
fi

"$repo_root/tools/set_priority.sh" --confirm "${issue_url##*/}" "$priority" >/dev/null ||
  fail "created $issue_url but could not set its Priority; set it there or with tools/set_priority.sh, do not file it again"
printf 'Created %s issue with %s priority: %s\n' "$issue_type" "$priority" "$issue_url"

if [[ -n "$assignee" ]]; then
  # GitHub answers 201 and leaves out a login it cannot assign, so check the assignees it returns.
  assigned=$(gh api -X POST "repos/{owner}/{repo}/issues/${issue_url##*/}/assignees" -f "assignees[]=$assignee" \
    --jq '.assignees[].login') || assigned=""
  grep -qixF -- "$assignee" <<<"$assigned" ||
    fail "created $issue_url but could not assign it to $assignee; assign it there, do not file it again"
  printf 'Assigned to %s\n' "$assignee"
fi

if [[ -n "$project" ]]; then
  gh project item-add "$project_number" --owner "$project_owner" --url "$issue_url" >/dev/null
  printf 'Added to project %s; configured workflows manage its status\n' "$project"
fi
