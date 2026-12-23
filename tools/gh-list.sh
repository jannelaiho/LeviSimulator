# Sourced by the merge and test record scripts, which set GH_LIST_WHO to their name.
# github_retry WHAT COMMAND... runs a gh or git command (or a function that runs one) and prints its output. While GitHub is down
# (a 5xx answer or a broken connection) it tries again with growing pauses, about 2.5 minutes in all. It ends a failure with one line
# "<who>: ... could not WHAT" and returns 75 when GitHub was down, 1 when GitHub answered and refused.
# Only for a command that may safely run twice: when the answer is lost, the first one may have worked. GITHUB_TRY counts the attempts.
github_retry() {
  github_what=$1
  shift
  GITHUB_TRY=1
  github_pause=${GH_RETRY_SECONDS:-5}
  while :; do
    github_file=$(mktemp "${TMPDIR:-/tmp}/github-retry.XXXXXX") || return 1
    # The file is removed before the command starts, so a signal cannot leave it. 8 writes it and 9 reads it from its own offset.
    {
      rm -f "$github_file"
      github_status=0
      github_out=$("$@" 2>&8) || github_status=$?
      github_said=$(cat <&9)
    } 8>"$github_file" 9<"$github_file" || return 1
    if [ "$github_status" = 0 ]; then
      [ -z "$github_said" ] || printf '%s\n' "$github_said" >&2
      [ -z "$github_out" ] || printf '%s\n' "$github_out"
      return 0
    fi
    github_why=$(printf '%s\n' "$github_said" | grep -E -m 1 'HTTP [0-9]{3}|returned error|^fatal:' ||
      printf '%s\n' "$github_said" | sed -n '/[^[:space:]]/{p;q;}')
    if ! github_down "$github_said"; then
      [ -z "$github_said" ] || printf '%s\n' "$github_said" >&2
      printf '%s: could not %s (%s)\n' "${GH_LIST_WHO:-gh-list}" "$github_what" "${github_why:-no reason given}" >&2
      return 1
    fi
    if [ "$GITHUB_TRY" -ge 6 ]; then
      printf '%s: GitHub was down: could not %s (%s)\n' "${GH_LIST_WHO:-gh-list}" "$github_what" "$github_why" >&2
      return 75
    fi
    printf '%s: no answer from GitHub (%s); trying again in %s s\n' "${GH_LIST_WHO:-gh-list}" "$github_why" "$github_pause" >&2
    sleep "$github_pause"
    github_pause=$((github_pause * 2))
    GITHUB_TRY=$((GITHUB_TRY + 1))
  done
}

# github_down TEXT: whether the error text is an outage. A 4xx is an answer, whatever else the text says.
github_down() {
  ! printf '%s\n' "$1" | grep -Eq "HTTP 4[0-9]{2}|returned error: 4[0-9]{2}|find remote ref|not our ref|x509:" &&
    printf '%s\n' "$1" | grep -Eiq 'HTTP 5[0-9]{2}|(returned error:|response) 5[0-9]{2}|: (Bad Gateway|Service Unavailable|Gateway Timeout)$|error connecting to|could not resolve host|failed to connect|connection (reset|refused|lost|closed)|unreachable|broken pipe|timed out|(i/o|handshake|gateway) timeout|Client\.Timeout|deadline exceeded|(: |unexpected |early )EOF|empty reply from server|SSL_ERROR_SYSCALL|GnuTLS recv error|tls: |hung up unexpectedly|GOAWAY|not closed cleanly|RPC failed|stream error|unexpected end of JSON|looking for beginning of value|did not answer with a list'
}

# gh_list URL prints every page of a GitHub list as [[...]].
# GitHub now and then answers a list with an error object, which jq then reads as a list of strings.
gh_list() {
  github_retry "read $1" gh_list_once "$1"
}
gh_list_once() {
  gh_list_reply=$(gh api --paginate --slurp "$1") || return 1
  printf '%s' "$gh_list_reply" | jq -e 'type == "array" and all(.[]; type == "array")' >/dev/null 2>&1 || {
    printf 'GitHub did not answer with a list\n' >&2
    return 1
  }
  printf '%s\n' "$gh_list_reply"
}

# links_issue PR_JSON: every pull request but Dependabot's links its issue, with the words tools/open-pr.sh writes: Closes #N, or
# Related to #N when it does not complete it. merge-pr.sh closes the Closes/Fixes/Resolves ones.
links_issue() {
  printf '%s\n' "$1" | jq -e '.user.login == "dependabot[bot]" or ((.body // "")
    | test("(^|[^[:alnum:]_])(close[sd]?|fix(e[sd])?|resolve[sd]?|related to|refs):?[ \\t]+#[0-9]+"; "i"))' >/dev/null
}

# pulls_with_head REPO N...: the numbers whose head GitHub can give. One without is named, since one missing head makes git fetch none of them.
pulls_with_head() {
  heads_repo=$1
  shift
  [ "$#" -gt 0 ] || return 0
  heads=$(github_retry 'list the heads of the open pull requests' git ls-remote "https://github.com/$heads_repo.git" \
    $(printf 'refs/pull/%s/head ' "$@")) || return $?
  for n in "$@"; do
    if printf '%s\n' "$heads" | cut -f 2 | grep -Fqx "refs/pull/$n/head"; then
      printf '%s\n' "$n"
    else
      printf '%s: GitHub has no head for pull request %s, so it is left out\n' "${GH_LIST_WHO:-gh-list}" "$n" >&2
    fi
  done
}

# same_repo A B: whether both name the same OWNER/REPO. GitHub ignores letter case, and some cloud sessions are given the name in lower case.
# from_repo is the same for a pull request in jq.
same_repo() {
  [ "$(printf %s "$1" | tr A-Z a-z)" = "$(printf %s "$2" | tr A-Z a-z)" ]
}
SAME_REPO_JQ='def from_repo($r): (.head.repo.full_name // "" | ascii_downcase) == ($r | ascii_downcase);'

# doc_path PATH: a Markdown file that is not an agent rule. Changing one, or resolving a conflict in it, keeps the review and the test:pr record.
doc_path() {
  case "$1" in
    CLAUDE.md|AGENTS.md|*/CLAUDE.md|*/AGENTS.md|.claude/*|*/.claude/*|docs/agent-*.md) return 1 ;;
    *.md) return 0 ;;
  esac
  return 1
}

# jq functions for a review of GitHub's list. verdict: "clean" only when every line that starts with "Verdict:" says so, once
# Markdown emphasis, quote and list marks are gone; null for a review without the word, "blocking" for every other. by_maintainer: who counts.
REVIEW_JQ='
def verdict: (.body // "") | gsub("[*_`\r]"; "") | if contains("Verdict:") | not then null
  elif [split("\n")[] | select(test("^[\\s>#-]*Verdict:"))] | length > 0 and all(.[]; test("^[\\s>#-]*Verdict:\\s*no blocking findings")) then "clean" else "blocking" end;
def by_maintainer: .author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR";
'
