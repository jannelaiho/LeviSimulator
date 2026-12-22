#!/bin/sh
set -eu

usage() {
  cat <<'EOF2'
Merge a pull request that its author has marked ready, by squash, from a checkout of main.

Usage:
  tools/merge-ready-pr.sh PR --repo OWNER/REPO --confirm

Run by the "Merge when ready" workflow when the "ready to merge" label is added. It works out
the arguments for tools/merge-pr.sh from the pull request itself:
- an already merged pull request is left alone;
- a draft pull request is refused at once; every other unmet requirement below is listed together in one refusal;
- a pull request that changes .github/workflows/ is refused;
- a description that links no issue (Closes/Fixes/Resolves/Related to/Refs #N) is refused, except Dependabot's;
- Markdown, .claude/skills/ and docs/ changes merge as documentation;
- a title that is not a "type: summary" commit subject (feat, fix, refactor, perf, test, docs, chore, build, ci), or
  that credits Claude, Copilot or another AI as author ("written by Claude", "generated with"), is refused: main gets
  the title as its commit subject;
- a commit with a Co-authored-by or Claude-Session trailer, a "generated with" line or an agent as its author is refused;
- a change of comments alone in .ts, .mjs, .js and .py files, proved by tools/comment-only-check.mjs, merges once its
  T0 check has passed, with no review or test:pr record;
- any other change needs a passing test:pr record (the comment `npm run test:pr` posts) and a posted
  review whose verdict is "no blocking findings", each on the head or on a commit with the same patch;
- a merge is refused when main changed one of the same files, documents aside, after the label was added;
- any merge first waits for the T0 check on GitHub and is refused when it did not pass (tools/t0-gate.sh).
Exit codes: 0 merged, 3 refused (the pull request does not meet a requirement), 2 any other error.
EOF2
}

fail() {
  printf 'merge-ready: %s\n' "$*" >&2
  reason_given=true
  exit 2
}

# github_retry has named the failed call itself
gh_failed() {
  reason_given=true
  exit 2
}

refuse() {
  printf 'merge-ready: %s\n' "$*" >&2
  reason_given=true
  exit 3
}

# Requirements that are not met are collected, so one refusal names all of them instead of one per label.
unmet=
unmet() {
  unmet="$unmet
- $*"
}
finish_unmet() {
  [ -z "$unmet" ] && return 0
  printf 'merge-ready: not merged; unmet requirements:%s\n' "$unmet" >&2
  reason_given=true
  exit 3
}

# The workflow comments the last "merge-ready:" line, so a command that fails on its own still leaves a reason.
reason_given=false
trap 'status=$?; [ "$status" = 0 ] || [ "$reason_given" = true ] || printf "merge-ready: stopped by an unexpected error (exit %s); the run log shows it\n" "$status" >&2' EXIT
GH_LIST_WHO=merge-ready
. "$(dirname "$0")/gh-list.sh"
. "$(dirname "$0")/t0-gate.sh"

pr=
repo=
confirm=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --confirm)
      confirm=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      fail "unknown option: $1"
      ;;
    *)
      [ -z "$pr" ] || fail "only one pull request may be merged at a time"
      pr=$1
      shift
      ;;
  esac
done

[ "$confirm" = true ] || fail "merging requires --confirm"
case "$pr" in
  ''|*[!0-9]*) fail "a pull request number is required" ;;
esac
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac

pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed
# A second label add after the merge starts another run; there is nothing left to do, and failing would make the
# workflow report a clean-up failure that did not happen.
if [ "$(printf '%s\n' "$pr_json" | jq -r .merged)" = true ]; then
  printf 'merge-ready: pull request %s is already merged; nothing to do\n' "$pr"
  exit 0
fi
[ "$(printf '%s\n' "$pr_json" | jq -r .draft)" = false ] || refuse "pull request is a draft; mark it ready for review first"
branch=$(printf '%s\n' "$pr_json" | jq -r .head.ref)
head_sha=$(printf '%s\n' "$pr_json" | jq -r .head.sha)
head_repo=$(printf '%s\n' "$pr_json" | jq -r '.head.repo.full_name // ""')
[ "$head_repo" = "$repo" ] || refuse "only branches of $repo can be merged here"
# Wait before anything else is read, so that a review posted or a title changed meanwhile counts.
t0_status=0
t0_gate "$repo" "$pr" "$head_sha" || t0_status=$?
[ "$t0_status" != 3 ] || { reason_given=true; exit 3; }
[ "$t0_status" = 0 ] || gh_failed
pr_json=$(github_retry 'read the pull request' gh api "repos/$repo/pulls/$pr") || gh_failed
if [ "$(printf '%s\n' "$pr_json" | jq -r .merged)" = true ]; then
  printf 'merge-ready: pull request %s was merged during the wait for the T0 check; nothing to do\n' "$pr"
  exit 0
fi
printf '%s\n' "$pr_json" | jq -e 'any(.labels[]; .name == "ready to merge")' >/dev/null ||
  refuse 'the "ready to merge" label was taken off during the wait for the T0 check'
[ "$(printf '%s\n' "$pr_json" | jq -r .head.sha)" = "$head_sha" ] ||
  refuse "the head moved during the wait for the T0 check; add the label again for the new head"
[ "$(printf '%s\n' "$pr_json" | jq -r .draft)" = false ] || refuse "pull request was made a draft during the wait for the T0 check"
# What main gained after the label was not in the check that tools/ship-pr.sh ran before adding it.
label_events=$(gh_list "repos/$repo/issues/$pr/events?per_page=100") || gh_failed
labelled_at=$(printf '%s\n' "$label_events" | jq -r \
  '[.[][] | select(.event == "labeled" and .label.name == "ready to merge") | .created_at | fromdateiso8601] | max // empty')
[ -n "$labelled_at" ] || fail "GitHub lists no time at which the \"ready to merge\" label was added; add it again"
# merge-pr.sh reads the check again; when there is none, the wait for one is over.
export T0_APPEAR_SECONDS=0
# Every pull request but Dependabot's links its issue, with the words tools/open-pr.sh writes: Closes #N, or
# Related to #N when it does not complete it. merge-pr.sh closes the Closes/Fixes/Resolves ones.
if [ "$(printf '%s\n' "$pr_json" | jq -r '.user.login // ""')" != 'dependabot[bot]' ]; then
  printf '%s\n' "$pr_json" | jq -r '.body // ""' |
    grep -Eiq '(^|[^[:alnum:]_])(close[sd]?|fix(e[sd])?|resolve[sd]?|related to|refs):?[[:space:]]+#[0-9]+' ||
    unmet "the description links no issue; add a \`Closes #N\` (or \`Related to #N\`) line for its issue"
fi

title=$(printf '%s\n' "$pr_json" | jq -r '.title // ""')
printf '%s\n' "$title" | grep -Eq '^(feat|fix|refactor|perf|test|docs|chore|build|ci): [^[:space:]]' ||
  unmet "the title \"$title\" is not a \"type: summary\" commit subject; type is feat, fix, refactor, perf, test, docs, chore, build or ci, and the title becomes the squash commit on main"
printf '%s\n' "$title" | grep -Eiq 'generated (with|by)|co-authored|anthropic|claude code|(written|made|authored|co-?developed) (by|with) |(by|with|via) (claude|copilot|chatgpt|codex|an? (ai|llm|agent))([^[:alnum:]]|$)' &&
  unmet "the title credits an AI as author; reword it, since it becomes the commit subject on main"

docs_only=true
code_files_only=true
files=$(gh_list "repos/$repo/pulls/$pr/files?per_page=100") || gh_failed
for file in $(printf '%s\n' "$files" | jq -r '.[][].filename'); do
  case "$file" in
    *.md|.claude/skills/*|docs/*) ;;
    .github/workflows/*) unmet "the workflow token may not change workflows; the owner merges this one with tools/merge-pr.sh"; docs_only=false; code_files_only=false ;;
    *.ts|*.mjs|*.js|*.py) docs_only=false ;;
    *) docs_only=false; code_files_only=false ;;
  esac
done

commits=$(gh_list "repos/$repo/pulls/$pr/commits?per_page=100") || gh_failed
if printf '%s\n' "$commits" | jq -r '.[][].commit.message' | grep -Eiq '^co-authored-by:|^claude-session:|generated with'; then
  unmet "a commit carries a Co-authored-by trailer, a Claude-Session trailer or a \"generated with\" line; remove it and push again"
fi
# Agents' own identities: Claude Code's, and GitHub Copilot's coding agent. Keep both patterns the same as in
# tools/agent-commits.sh.
if printf '%s\n' "$commits" | jq -r '.[][].commit | .author.email, .committer.email' |
  grep -Eiqx '[^ ]*@anthropic\.com|[0-9]+\+(claude|copilot(-swe-agent)?)(\[bot\])?@users\.noreply\.github\.com'; then
  unmet "a commit is authored or committed by an agent; commit as the person the agent works for and push again"
fi

root=$(git rev-parse --show-toplevel)
worktree="$root/../merge-pr-$pr"

if [ "$docs_only" = true ]; then
  finish_unmet
  github_retry 'fetch the branch' git -C "$root" fetch origin "+refs/heads/$branch:refs/heads/$branch" || gh_failed
  git -C "$root" worktree add -q "$worktree" "$branch"
  exec sh "${MERGE_PR_SCRIPT:-$root/tools/merge-pr.sh}" "$pr" --repo "$repo" --worktree "$worktree" --labelled-at "$labelled_at" \
    --reviewed-sha "$head_sha" --docs-only --confirm
fi

# A change of comments alone (code tokens identical to the merge base, proved by tools/comment-only-check.mjs (esbuild
# rebuilds each file from its syntax tree; directive comments are refused), which
# runs from this checkout of main and only parses the pull request's files) needs no review or test:pr record, but
# its T0 check must have passed on the head.
if [ "$code_files_only" = true ] && [ -z "$unmet" ]; then
  checks=$(github_retry 'read the T0 check' gh api "repos/$repo/commits/$head_sha/check-runs?per_page=100") || gh_failed
  if printf '%s\n' "$checks" |
    jq -e '[.check_runs[] | select(.name == "T0")] | length > 0 and all(.conclusion == "success")' >/dev/null; then
    [ -e "$root/game/node_modules/esbuild/package.json" ] ||
      npm ci --prefix "$root/game" --ignore-scripts --no-audit --no-fund >&2 ||
      printf 'merge-ready: could not install the game dependencies for the comment-only check\n' >&2
    github_retry 'fetch the branch' git -C "$root" fetch origin "+refs/heads/$branch:refs/heads/$branch" || gh_failed
    git -C "$root" worktree add -q "$worktree" "$branch"
    base_sha=$(git -C "$root" merge-base origin/main "$head_sha")
    if node "$root/tools/comment-only-check.mjs" "$worktree" "$base_sha" "$head_sha" >&2; then
      exec sh "${MERGE_PR_SCRIPT:-$root/tools/merge-pr.sh}" "$pr" --repo "$repo" --worktree "$worktree" --labelled-at "$labelled_at" \
        --reviewed-sha "$head_sha" --comment-only --confirm
    fi
    git -C "$root" worktree remove --force "$worktree"
  fi
fi

# tools/pr.sh posts this record when test:pr passes on a clean, committed head. The newest one counts; merge-pr.sh
# checks that its commit, or its patch, is the head's.
comments=$(gh_list "repos/$repo/issues/$pr/comments?per_page=100") || gh_failed
record=$(printf '%s\n' "$comments" | jq -r \
  '[.[][] | select((.body // "") | startswith("<!-- test:pr record -->"))
    | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR")
    | .body][-1] // ""')
tested_sha=$(printf '%s\n' "$record" | sed -n 's/^- Tested: `\([0-9a-f]\{40\}\)`.*/\1/p' | head -n 1)
tested_patch=$(printf '%s\n' "$record" | sed -n 's/^- Patch: `\([0-9a-f]\{40,64\}\)`.*/\1/p' | head -n 1)
[ -n "$tested_sha" ] ||
  unmet "no passing test:pr record; once the review is clean, run \`npm run test:pr\` from game/ on the pushed head (it posts the record)"
# The latest verdict counts: a later "blocking findings" review overrides an earlier clean one. Markdown emphasis is
# ignored, so "**Verdict:** no blocking findings" counts the same as the plain line.
reviews=$(gh_list "repos/$repo/pulls/$pr/reviews") || gh_failed
latest=$(printf '%s\n' "$reviews" | jq -c \
  '[.[][] | select(.state == "COMMENTED" and ((.body // "") | gsub("[*_]"; "") | contains("Verdict:"))
    and (.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR"))][-1] // {}')
reviewed_sha=
if [ "$latest" = '{}' ]; then
  unmet "no review has a \"Verdict: no blocking findings\" line; post one with the review skill (tools/review-pr.sh post)"
else
  reviewed_sha=$(printf '%s\n' "$latest" | jq -r .commit_id)
  printf '%s\n' "$latest" | jq -e '(.body // "") | gsub("[*_]"; "") | contains("Verdict: no blocking findings")' >/dev/null ||
    unmet "the latest review's verdict is blocking findings; fix them, then post a delta review on the new head (tools/review-pr.sh handoff $pr --repo $repo)"
  # Cloud agents author and review under the owner's account, so the review must attest its independence.
  printf '%s\n' "$latest" | jq -e '(.body // "") | gsub("[*_]"; "") | contains("Independent agent review:")' >/dev/null ||
    unmet "the latest review lacks the line \"Independent agent review: <who>\"; post it again with that line (tools/review-pr.sh post adds it from the review skill template)"
fi
finish_unmet

# The tested commit may never have been pushed; merge-pr.sh then goes by its patch id.
github_retry 'fetch the tested commit' git -C "$root" fetch -q origin "$tested_sha" || [ $? != 75 ] || gh_failed
github_retry 'fetch the branch' git -C "$root" fetch origin "+refs/heads/$branch:refs/heads/$branch" || gh_failed
git -C "$root" worktree add -q "$worktree" "$branch"
rebased=
if [ "$reviewed_sha" != "$head_sha" ]; then
  github_retry "fetch the reviewed commit $reviewed_sha" git -C "$root" fetch origin "$reviewed_sha" || gh_failed
  rebased=--rebased-after-review
fi
# Cloud agents author and review under the owner's account; merge-pr.sh then requires the review's
# "Independent agent review:" attestation.
exec sh "${MERGE_PR_SCRIPT:-$root/tools/merge-pr.sh}" "$pr" --repo "$repo" --worktree "$worktree" --labelled-at "$labelled_at" \
  --reviewed-sha "$reviewed_sha" $rebased --tested-sha "$tested_sha" ${tested_patch:+--tested-patch "$tested_patch"} \
  --same-account-agent-review --confirm
