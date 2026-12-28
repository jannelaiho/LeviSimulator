#!/usr/bin/env bash
# Print a playtest checklist: what merged since the last published release and was not tried by hand.
if [ -z "${BASH_VERSION:-}" ]; then exec bash "$0" "$@"; fi
set -euo pipefail
. "$(dirname -- "$0")/merged-prs.sh"

usage() {
  cat <<'EOF2'
Gather the "Not verified" sections of pull requests merged since the last published release.

Usage:
  tools/playtest-list.sh [--repo OWNER/REPO] [--since DATE_OR_TIME] [--json FILE]

Prints Markdown: one block per pull request that left something untested, with what it changed and what
nobody checked. The coordinator posts it once a day, with --since a day ago. --since overrides the last release time
and takes a date (2026-12-23, everything from the start of that day, UTC) or a time (2026-12-23T14:30:00Z, after it);
--json reads a list of {number,title,body,url} objects instead of asking GitHub (used by the tests).
EOF2
}

since=''
json=''
repo=''
while [ $# -gt 0 ]; do
  case "$1" in
    --since) since=${2:?}; shift 2 ;;
    --repo) repo=${2:?}; shift 2 ;;
    --json) json=${2:?}; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "playtest-list: unknown option: $1" >&2; exit 2 ;;
  esac
done

# GitHub takes anything after a space as a search word and answers with a short list instead of an error.
if [ -n "$since" ] && [[ ! $since =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}Z)?$ ]]; then
  echo "playtest-list: --since takes a date (2026-12-23) or a UTC time (2026-12-23T14:30:00Z), not: $since" >&2
  exit 2
fi

if [ -z "$json" ]; then
  repo=${repo:-${GITHUB_REPOSITORY:-$(git -C "$(dirname -- "$0")" remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#(\.git)?/?$##')}}
  if [ -z "$since" ]; then
    since=$(gh api "repos/$repo/releases?per_page=100" \
      --jq '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .published_at')
  fi
  [ -n "$since" ] && [ "$since" != null ] || { echo "playtest-list: no published release found" >&2; exit 1; }
  # A date takes in its whole day; a time, such as a release's, leaves out what merged in that very second.
  case "$since" in
    *T*) from=$(jq -nr --arg since "$since" '$since | fromdate + 1') ;;
    *) from=$(jq -nr --arg since "$since" '"\($since)T00:00:00Z" | fromdate') ;;
  esac
  json=$(mktemp)
  trap 'rm -f "$json" "$json.day" "$json.all"' EXIT
  merged_prs playtest-list "$repo" "$from" "$(date +%s)" "$json"
  echo "# Playtest checklist: merged since $since"
else
  echo "# Playtest checklist"
fi
echo

# Per PR: the first "What changed" line, then the Not verified lines. "Nothing" means fully tried.
jq -r '.[] | [.number, .title, .url, (.body // "")] | tojson | @base64' "$json" | while read -r row; do
  line=$(printf '%s' "$row" | base64 -d)
  n=$(jq -r '.[0]' <<<"$line")
  title=$(jq -r '.[1]' <<<"$line")
  url=$(jq -r '.[2]' <<<"$line")
  body=$(jq -r '.[3]' <<<"$line")
  body=$(printf '%s\n' "$body" | tr -d '\r' | perl -0pe 's/<!--.*?(-->|\z)//gs')
  changed=$(printf '%s\n' "$body" | awk '/^## /{s=($0=="## What changed");next} s&&NF{print;exit}')
  nv=$(printf '%s\n' "$body" | awk '/^## /{s=($0=="## Not verified");next} s&&NF')
  [ -n "$nv" ] || continue
  case "$(printf '%s' "$nv" | sed 's/^[-*] *//' | tr '[:upper:]' '[:lower:]' | tr -d '[:space:].')" in nothing|none|n/a) continue ;; esac
  printf -- '- **%s** ([#%s](%s))\n' "$title" "$n" "$url"
  [ -z "$changed" ] || printf '  - Try: %s\n' "$changed"
  printf '%s\n' "$nv" | sed -e 's/^[-*] //' -e 's/^/  - Check: /'
done
