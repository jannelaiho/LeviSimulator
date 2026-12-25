#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Prepare an independent-review handoff or post a review written by the reviewer.

Usage:
  tools/review-pr.sh handoff PR [--repo OWNER/REPO] [--previous-reviewed-sha SHA] [--re-review]
  tools/review-pr.sh post PR [--repo OWNER/REPO] --review-file PATH --confirm [--force]

--review-file is either the review as JSON ({"commit_id": "<head sha>", "event": "COMMENT", "body": "...",
"comments": [...]}, for findings on lines) or just the summary as Markdown, which is posted as a COMMENT on the
current head (--body-file is another name for it). Write it to a file with a quoted heredoc (<<'EOF') so backticks are not run by the shell.
The review must carry the lines "Verdict: no blocking findings" (or "Verdict: blocking findings") and
"Independent agent review: <who>", each on its own line; post refuses it otherwise.
A review without the heading "## Independent review of <hash>" gets it for the pull request's current head,
unless it is Markdown that names other commits and not that head. A heading that is there must name that head (7 or more hex digits);
post refuses a review written for an older commit, because the merge gate reads the latest review. A review of an
older commit of the branch is accepted, and the output says so, when only main was merged in since: the change against
main is then the same (as tools/open-pr.sh leaves a claude/… branch), and the head has no review of its own and the
latest review did not find problems in the same commit or a later one. --force skips that check, for a review that really covers the head although its heading names another commit.
--repo defaults to the canonical repository (tools/role.sh --print-repo: the upstream when the checkout is a fork).
A review of a pull request based on another branch than main gets a last line naming the commit it was compared with,
which lets tools/merge-pr.sh keep the review after the parent is merged.
A successful post prints the link to the review.
Reviews are always posted as COMMENT events. This tool does not make review judgments.
--re-review is for a fix delta: the handoff fails unless an earlier review exists, then scopes the review to the
commits since it. Without the flag a follow-up is detected the same way.
A review whose heading names a commit other than the head is rechecked up to 3 times, REVIEW_PR_RETRY_DELAY seconds
(default 4) apart, in case a push has not shown yet, before it is refused.
handoff rechecks the same way while the pull request's head differs from the tip of its branch, and fails if it stays so.
For a follow-up, the handoff identifies the previous reviewed commit and limits
the review scope to that delta while requiring the old blocking findings to be rechecked.
The handoff warns when the pull request conflicts with main or with a reviewed one that merges first (tools/merge-order.sh):
settle that before the review, since resolving the conflict afterwards needs another one.
EOF
}

fail() {
  printf 'review-pr: %s\n' "$*" >&2
  exit 2
}

GH_LIST_WHO=review-pr
. "$(dirname "$0")/gh-list.sh"

default_repo() {
  [ -n "$repo" ] || repo=$(sh "$(dirname "$0")/role.sh" --print-repo) ||
    fail "the canonical repository could not be read (see above); pass --repo OWNER/REPO, or run this again if GitHub was down"
  case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
}

# only_main_since REVIEWED HEAD: REVIEWED is an ancestor of HEAD, and replaying its change on the main that HEAD holds gives
# exactly HEAD's files. Patch ids would not do: they ignore where in a file a line sits. Prints REVIEWED in full.
only_main_since() {
  old=$(git rev-parse -q --verify "$1^{commit}" 2>/dev/null) || return 1
  git merge-base --is-ancestor "$old" "$2" 2>/dev/null || return 1
  old_base=$(git merge-base origin/main "$old" 2>/dev/null) || return 1
  new_base=$(git merge-base origin/main "$2" 2>/dev/null) || return 1
  replayed=$(git merge-tree --write-tree --merge-base="$old_base" "$new_base" "$old" 2>/dev/null) || return 1
  [ "$replayed" = "$(git rev-parse "$2^{tree}")" ] || return 1
  printf '%s\n' "$old"
}

mode=${1-}
[ -n "$mode" ] || {
  usage
  exit 2
}
shift

case "$mode" in
  handoff)
    [ "$#" -ge 1 ] || fail "handoff requires a pull request number"
    pr=$1
    shift
    repo=
    previous=
    re_review=false
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --repo)
          [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
          repo=$2
          shift 2
          ;;
        --re-review)
          re_review=true
          shift
          ;;
        --previous-reviewed-sha)
          [ "$#" -ge 2 ] || fail "--previous-reviewed-sha requires a commit hash"
          previous=$2
          shift 2
          ;;
        *)
          fail "unknown option: $1"
          ;;
      esac
    done
    default_repo
    tries=0
    delay=${REVIEW_PR_RETRY_DELAY:-4}
    while :; do
      pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || exit 2
      # The head of a pull request can trail a push for minutes; the branch's own ref does not.
      ref=$(printf '%s\n' "$pr_json" | jq -r 'select(.state == "open" and .head.repo != null)
        | "repos/\(.head.repo.full_name)/git/ref/heads/\(.head.ref | @uri | gsub("%2F"; "/"))"')
      [ -n "$ref" ] || break
      tip=$(github_retry 'read the branch' gh api "$ref" --jq .object.sha) || {
        echo 'review-pr: warning: could not check that the pull request head is the newest push' >&2
        break
      }
      head_sha=$(printf '%s\n' "$pr_json" | jq -r .head.sha)
      [ "$tip" != "$head_sha" ] || break
      [ "$tries" -lt 3 ] || fail "the branch is at $tip but the pull request still shows $head_sha as its head; run this again when GitHub has caught up"
      tries=$((tries + 1))
      sleep "$delay"
    done
    # The file list of a large pull request overflows the argument limit, so jq reads it from a file.
    files_file=$(mktemp)
    trap 'rm -f "$files_file"' EXIT
    gh_list "repos/$repo/pulls/$pr/files?per_page=100" >"$files_file" || exit 2
    pr_json=$(printf '%s\n' "$pr_json" | jq --slurpfile files "$files_file" \
      '{title, url: .html_url, state, baseRefName: .base.ref, headRefName: .head.ref, headRefOid: .head.sha,
        files: [$files[0][][] | {path: .filename, additions, deletions}]}')
    head_sha=$(printf '%s\n' "$pr_json" | jq -r .headRefOid)
    if [ -z "$previous" ]; then
      reviews=$(gh_list "repos/$repo/pulls/$pr/reviews") || exit 2
      previous=$(printf '%s\n' "$reviews" | jq -r \
        "$REVIEW_JQ"'[.[][] | select(.state == "COMMENTED" and by_maintainer and verdict != null and ((.commit_id // "") != ""))][-1].commit_id // ""')
    fi
    [ "$re_review" != true ] || [ -n "$previous" ] ||
      fail "--re-review needs an earlier review with a Verdict line on PR $pr; run without --re-review for an initial review"
    printf '%s\n' "$pr_json"
    printf '\nStart the review file with the heading "## Independent review of %s". It needs the lines "Verdict: no blocking findings" (or "Verdict: blocking findings") and "Independent agent review: <who>".\n' "$head_sha"
    if [ -n "$previous" ] && [ "$previous" != "$head_sha" ]; then
      printf '\nFollow-up review after %s.\n' "$previous"
      printf 'Review `git diff %s %s` and recheck every unresolved blocking finding.\n' \
        "$previous" "$head_sha"
      printf 'Read enough surrounding code to verify each changed fix; do not rereview unchanged files.\n'
    elif [ "$previous" = "$head_sha" ]; then
      printf '\nThe latest review already names the current head %s.\n' "$head_sha"
      printf 'Do not create another review unless the scope or evidence changed.\n'
    else
      printf 'Fetch the base first (git fetch %s %s) and diff against FETCH_HEAD, not a local origin/%s that may be stale: git diff FETCH_HEAD...%s\n' \
        "$(printf '%s\n' "$pr_json" | jq -r '.url | sub("/pull/[0-9]+$"; "") + ".git"')" "$(printf '%s\n' "$pr_json" | jq -r .baseRefName)" \
        "$(printf '%s\n' "$pr_json" | jq -r .baseRefName)" "$head_sha"
      printf '\nInitial independent review of %s; review the full PR diff.\n' "$head_sha"
    fi
    if [ "$(printf '%s\n' "$pr_json" | jq -r .baseRefName)" = main ]; then
      status=0
      sh "$(dirname "$0")/merge-order.sh" --repo "$repo" --pr "$pr" >&2 || status=$?
      case "$status" in
        0) ;;
        3) echo 'review-pr: warning: settle this before the review: resolving the conflict afterwards needs another one' >&2 ;;
        *) echo 'review-pr: warning: could not tell whether another pull request goes first' >&2 ;;
      esac
    fi
    ;;
  post)
    [ "$#" -ge 1 ] || fail "post requires a pull request number"
    pr=$1
    shift
    confirm=false
    force=false
    review_file=
    repo=
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --confirm)
          confirm=true
          shift
          ;;
        --force)
          force=true
          shift
          ;;
        --review-file|--body-file)
          [ "$#" -ge 2 ] || fail "$1 requires a path"
          review_file=$2
          shift 2
          ;;
        --repo)
          [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
          repo=$2
          shift 2
          ;;
        -h|--help)
          usage
          exit 0
          ;;
        *)
          fail "unknown option: $1"
          ;;
      esac
    done
    [ "$confirm" = true ] || fail "posting a review requires --confirm; run: tools/review-pr.sh post $pr --repo ${repo:-OWNER/REPO} --review-file ${review_file:-PATH} --confirm"
    [ -n "$review_file" ] || fail "--review-file is required; run: tools/review-pr.sh post $pr --repo ${repo:-OWNER/REPO} --review-file PATH --confirm"
    default_repo
    if [ "${review_file#/}" = "$review_file" ]; then
      review_file="$PWD/$review_file"
    fi
    [ -f "$review_file" ] || fail "review file not found: $review_file"
    # The merge gate reads these two lines word for word, so a review without them is refused here instead of later.
    if [ "$(sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/^\(.\).*/\1/p;q;}' "$review_file")" = '{' ]; then
      # Broken JSON is reported below, with its own message.
      review_text=$(jq -r '.body // ""' "$review_file" 2>/dev/null) || review_text=$(printf 'Verdict: blocking findings\nIndependent agent review: unparsed')
    else
      review_text=$(cat "$review_file")
    fi
    review_text=$(printf '%s\n' "$review_text" | tr -d '*_')
    missing=
    printf '%s\n' "$review_text" | grep -Eq '^[[:space:]]*Verdict: (no )?blocking findings' ||
      missing="$missing a line \"Verdict: no blocking findings\" (or \"Verdict: blocking findings\");"
    printf '%s\n' "$review_text" | grep -Eq '^[[:space:]]*Independent agent review: ..' ||
      missing="$missing a line \"Independent agent review: <who reviewed>, with no part in writing this change.\";"
    [ -z "$missing" ] || fail "the review needs$missing see the template in the review skill"
    if printf '%s\n' "$review_text" | grep -Eq '^[[:space:]]*Verdict: no blocking findings' &&
      [ "$(printf '%s\n' "$review_text" | jq -Rrs "$REVIEW_JQ"'{body: .} | verdict')" != clean ]; then
      fail "the review has Verdict: lines that disagree, which the merge tools read as blocking; keep only its own"
    fi
    head_sha=$(github_retry 'read the pull request head' gh api "repos/$repo/pulls/$pr" --jq .head.sha) || exit 2
    lower_text=$(printf '%s\n' "$review_text" | tr 'A-Z' 'a-z')
    has_heading=false
    ! printf '%s\n' "$lower_text" | grep -Eq '^[[:space:]>]*#+.*review|^[[:space:]>]*([a-z-]+ ){0,3}review(ed)? (of|commit) ' || has_heading=true
    # A push can take a few seconds to show on the pull request; wait for the head the review names.
    named=$(printf '%s\n' "$lower_text" | sed -n 's/^[[:space:]]*#*[[:space:]]*independent review of `\{0,1\}\([0-9a-f]\{7,40\}\).*/\1/p' | head -n 1)
    base_ref=$(github_retry 'read the pull request base' gh api "repos/$repo/pulls/$pr" --jq .base.ref) || exit 2
    covers=
    tries=0
    delay=${REVIEW_PR_RETRY_DELAY:-4}
    while [ -n "$named" ] && [ "$force" != true ] && [ "$tries" -lt 3 ]; do
      case "$head_sha" in "$named"*) break ;; esac
      [ "$base_ref" != main ] || ! covers=$(only_main_since "$named" "$head_sha") || break
      tries=$((tries + 1))
      sleep "$delay"
      head_sha=$(github_retry 'read the pull request head' gh api "repos/$repo/pulls/$pr" --jq .head.sha) || exit 2
    done
    # The merge gate reads the latest review, so a review written for an older commit and posted late would override a newer one.
    if [ "$force" != true ]; then
      if [ "$(sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/^\(.\).*/\1/p;q;}' "$review_file")" = '{' ]; then
        jq -e 'type == "object"' "$review_file" >/dev/null 2>&1 || fail "$review_file starts with { but is not valid JSON"
      fi
      reviewed=$named
      [ -n "$reviewed" ] || [ "$has_heading" = false ] ||
        fail "the heading of the review does not name a commit as \"## Independent review of <hash>\"; the head is $head_sha. If the review covers it, write that heading or leave the heading out and it is added"
      # A Markdown review carries no commit_id, so without a heading any other commit it names may be the one it covers.
      if [ -z "$reviewed" ] && [ "$(sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/^\(.\).*/\1/p;q;}' "$review_file")" != '{' ]; then
        other=
        for hash in $(printf '%s\n' "$lower_text" | grep -v '^<!-- reviewed against: ' | tr -c '0-9a-z' '\n' | grep -Ex '[0-9a-f]{7,40}' || true); do
          case "$head_sha" in
            "$hash"*) other=; break ;;
            *) other=${other:-$hash} ;;
          esac
        done
        [ -z "$other" ] ||
          fail "the review has no heading and names $other, not the pull request head $head_sha; if it covers the head, start it with \"## Independent review of $head_sha\""
      fi
      [ "$base_ref" != main ] || [ -z "$named" ] || covers=$(only_main_since "$named" "$head_sha") || covers=
      case "$head_sha" in
        "$reviewed"*) covers= ;;
        *) [ -n "$covers" ] || fail "the review is for $reviewed but the pull request head is now $head_sha; review the new head, or pass --force if it still covers it" ;;
      esac
    fi
    if [ -n "$covers" ]; then
      reviews=$(gh_list "repos/$repo/pulls/$pr/reviews") || exit 2
      # clash is "head" when the head has a review of its own, "again" when a clean review of this commit was followed by a blocking one of
      # it, or the commit on which the latest review found problems.
      clash=$(printf '%s\n' "$reviews" | jq -r --arg head "$head_sha" --arg covers "$covers" "$REVIEW_JQ"'
        [.[][] | select(by_maintainer and verdict != null)
          | ((([(.body // "") | gsub("[*_]"; "") | match("independent review of `?([0-9a-f]{7,40})"; "i").captures[0].string][0]) // "none") | ascii_downcase) as $named
          | {sha: .commit_id, clean: (verdict == "clean"),
             same: (.commit_id == $covers or ($covers | startswith($named)))}]
        | if any(.[]; .sha == $head) then "head"
          elif length == 0 or .[-1].clean then ""
          elif .[-1].sha != $covers then .[-1].sha
          elif any(.[]; .clean and .same) then "again"
          else "" end') || fail "could not read the earlier reviews"
      case "$clash" in
        head) fail "the head $head_sha already has a review of its own, which this one of the older $covers would override; pass --force if it should" ;;
        '') ;;
        *) [ "$clash" != again ] && ! git merge-base --is-ancestor "$covers" "$clash" 2>/dev/null || fail "the latest review found blocking problems, and this one of the older $covers would override it; review the head $head_sha, or pass --force if the findings are settled" ;;
      esac
      printf 'review-pr: the review is of %s; the head %s only took in main since and makes the same change, so it is accepted\n' "$covers" "$head_sha" >&2
    fi
    # The review is posted on the pushed head; commits only on this machine were not reviewed, and a plain git push
    # to a pull request's branch has silently not arrived before.
    local_branch=$(git branch --show-current 2>/dev/null || true)
    pr_branch=$(gh api "repos/$repo/pulls/$pr" --jq .head.ref 2>/dev/null || true)
    if [ "$local_branch" = "$pr_branch" ] && [ "$(git rev-parse HEAD 2>/dev/null)" != "$head_sha" ]; then
      printf 'review-pr: warning: local HEAD is not the pull request head %s; the review is posted on that head. Push with tools/open-pr.sh if the local commits are meant to be reviewed.\n' "$head_sha" >&2
    fi
    heading=
    if [ "$has_heading" = false ]; then
      heading="## Independent review of $head_sha"
      printf 'review-pr: added the heading "%s"\n' "$heading" >&2
    fi
    # The merge gate compares a stacked pull request with what the reviewer saw, so record the base when it is not main.
    record=
    if [ "$base_ref" != main ]; then
      record=$(github_retry 'compare the head with its base' gh api "repos/$repo/compare/$base_ref...$head_sha" --jq .merge_base_commit.sha) || exit 2
      printf '%s\n' "$record" | grep -Eq '^[0-9a-f]{40}$' || fail "GitHub did not name the commit the head and $base_ref share"
      record="<!-- reviewed against: $record -->"
    fi
    complete='def complete: split("\n") | map(select(startswith("<!-- reviewed against: ") | not)) | join("\n")
      | (if $heading == "" then . else $heading + "\n\n" + . end)
      | (if $record == "" then . else sub("\\s*$"; "") + "\n\n" + $record + "\n" end);'
    # A file that starts with { is JSON; one that does not parse is refused, never posted as text.
    if [ "$(sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/^\(.\).*/\1/p;q;}' "$review_file")" = '{' ]; then
      jq -e 'type == "object"' "$review_file" >/dev/null 2>&1 || fail "$review_file starts with { but is not valid JSON"
      jq -e --arg sha "$head_sha" --arg covers "$covers" '.event == "COMMENT" and (.commit_id == $sha or ($covers != "" and .commit_id == $covers))' "$review_file" >/dev/null ||
        fail "the JSON review must have \"event\": \"COMMENT\" and \"commit_id\": \"$head_sha\" (the current head)"
      if [ -n "$covers" ]; then
        jq -r '.comments // [] | .[].path' "$review_file" | sort -u | while IFS= read -r path; do
          git diff --quiet "$covers" "$head_sha" -- ":(top,literal)$path" || exit 1
        done || fail "main also changed a file this review comments on, so its line numbers may be off on the new head; move them to the lines of $head_sha and name that commit"
      fi
      payload=$(jq --arg sha "$head_sha" --arg heading "$heading" --arg record "$record" "$complete .commit_id = \$sha | .body |= complete" "$review_file") ||
        fail "could not prepare the review"
    else
      payload=$(jq -Rs --arg sha "$head_sha" --arg heading "$heading" --arg record "$record" \
        "$complete {commit_id: \$sha, event: \"COMMENT\", body: complete}" "$review_file") || fail "could not prepare the review"
    fi
    printf '%s\n' "$payload" | gh api "repos/$repo/pulls/$pr/reviews" --input - --jq .html_url
    ;;
  -h|--help)
    usage
    ;;
  *)
    fail "expected handoff or post"
    ;;
esac
