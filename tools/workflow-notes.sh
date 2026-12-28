#!/usr/bin/env bash
# Print the "Workflow notes" sections of recently merged pull requests, for the weekly sweep.
set -euo pipefail
. "$(dirname -- "$0")/merged-prs.sh"

usage() {
  cat <<'EOF2'
Gather the "Workflow notes" sections of pull requests merged recently.

Usage:
  tools/workflow-notes.sh [--repo OWNER/REPO] [--days N] [--json FILE]

Prints Markdown: one block per pull request that reported friction. A section that says "Nothing" is skipped.
--days defaults to 7. --json reads a list of {number,title,body,url} objects instead of asking GitHub (used by the tests).
EOF2
}

days=7
json=''
repo=''
while [ $# -gt 0 ]; do
  case "$1" in
    --days) days=${2:?}; shift 2 ;;
    --repo) repo=${2:?}; shift 2 ;;
    --json) json=${2:?}; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "workflow-notes: unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$json" ]; then
  repo=${repo:-${GITHUB_REPOSITORY:-$(git -C "$(dirname -- "$0")" remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#(\.git)?/?$##')}}
  now=$(date +%s)
  from=$((now - days * 86400))
  since=$(jq -nr --argjson t "$from" '$t | todate')
  json=$(mktemp)
  trap 'rm -f "$json" "$json.day" "$json.all"' EXIT
  merged_prs workflow-notes "$repo" "$from" "$now" "$json"
  echo "# Workflow notes: merged since $since"
else
  echo "# Workflow notes"
fi
echo

jq -r '.[] | [.number, .title, .url, (.body // "")] | tojson | @base64' "$json" | while read -r row; do
  line=$(printf '%s' "$row" | base64 -d)
  n=$(jq -r '.[0]' <<<"$line")
  title=$(jq -r '.[1]' <<<"$line")
  url=$(jq -r '.[2]' <<<"$line")
  body=$(jq -r '.[3]' <<<"$line" | tr -d '\r' | perl -0pe 's/<!--.*?(-->|\z)//gs')
  notes=$(printf '%s\n' "$body" | awk '/^## /{s=($0=="## Workflow notes");next} s&&NF')
  [ -n "$notes" ] || continue
  case "$(printf '%s' "$notes" | sed 's/^[-*] *//' | tr '[:upper:]' '[:lower:]' | tr -d '[:space:].')" in nothing|none|n/a) continue ;; esac
  printf -- '- **%s** ([#%s](%s))\n' "$title" "$n" "$url"
  printf '%s\n' "$notes" | sed -e 's/^[-*] //' -e 's/^/  - /'
done
