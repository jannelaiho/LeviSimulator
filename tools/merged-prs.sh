# Sourced by the tools that list merged pull requests; needs bash, gh and jq.
# merged_prs WHO REPO FROM FILE writes every pull request merged from FROM (seconds since 1970) until now to FILE, as a list of
# {number,title,body,url} ordered by number. When GitHub leaves some out, it says so in WHO's name and returns 1.
# GitHub's search returns at most 1000 results, fewer than a busy week merges, so it asks for one day at a time.
merged_prs() {
  local who=$1 repo=$2 from=$3 file=$4 now to range total got
  now=$(date +%s)
  : >"$file.all"
  while [ "$from" -lt "$now" ]; do
    to=$((from + 86400 < now ? from + 86400 : now))
    range=$(jq -nr --argjson from "$from" --argjson to "$to" '"\($from | todate)..\($to | todate)"') || return 1
    gh api -X GET search/issues --paginate -f per_page=100 -f q="repo:$repo is:pr is:merged merged:$range" >"$file.day" || return 1
    total=$(jq -s 'map(.total_count) | max // 0' "$file.day") || return 1
    got=$(jq -s 'map(.items[]) | length' "$file.day") || return 1
    jq -se 'length > 0 and all(.incomplete_results | not)' "$file.day" >/dev/null && [ "$got" -ge "$total" ] || {
      echo "$who: GitHub gave an incomplete list ($got of $total) of the pull requests merged $range" >&2
      return 1
    }
    jq '.items[] | {number, title, body, url: .html_url}' "$file.day" >>"$file.all" || return 1
    from=$to
  done
  jq -s 'unique_by(.number)' "$file.all" >"$file"
}
