# Sourced by the merge scripts. gh_list URL prints every page of a GitHub list as [[...]], or fails saying which call did.
# GitHub now and then answers a list with an error object, which jq then reads as a list of strings.
gh_list() {
  gh_list_try=0
  while :; do
    if gh_list_reply=$(gh api --paginate --slurp "$1") &&
      printf '%s' "$gh_list_reply" | jq -e 'type == "array" and all(.[]; type == "array")' >/dev/null 2>&1; then
      printf '%s\n' "$gh_list_reply"
      return 0
    fi
    gh_list_try=$((gh_list_try + 1))
    [ "$gh_list_try" -lt 3 ] || break
    sleep "${GH_LIST_RETRY_SECONDS:-5}"
  done
  printf '%s: GitHub did not answer with a list: gh api %s\n' "${GH_LIST_WHO:-gh-list}" "$1" >&2
  return 2
}
