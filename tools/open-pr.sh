#!/bin/sh
set -eu
# The whole script is one block, so sh reads all of it before running any: editing it during a run cannot make the
# running copy continue from the wrong byte.
{

usage() {
  cat <<'EOF'
Push the current branch and open its pull request, or update the one already open for it.

Usage:
  tools/open-pr.sh --confirm [--repo OWNER/REPO] --title TITLE --body-file PATH
    [--issue NUMBER]... [--relation closes|related] [--draft] [--no-rebase] [--merge-main]
    [--base main] [--branch NAME] [--head-owner OWNER]

Opening: --title and --body-file are required, and so is the issue: --issue N, or a "Closes #N" line in the
  body file. Every pull request must link an issue ("Closes #N", or "Related to #N" with --relation related);
  file one with tools/create_issue.sh first if none exists.
--repo defaults to the canonical repository (tools/role.sh --print-repo: the upstream when the checkout is a fork). Updating (the branch already has an open pull request): every option but --confirm may be left out.
  The branch is pushed; --title and --body-file replace the title and the description. A new description keeps
  the pull request's "Closes #N" / "Related to #N" lines unless it brings its own or --issue names others.
The issue lines go below the leading attribution lines (an HTML comment or "_Requested by" line), which stay first.
--issue may be given more than once; --relation related writes "Related to #N" for a slice of an epic.
If the branch is behind the base it is rebased onto it first. On a conflict the rebase is aborted, the branch is
  left as it was, and the conflicting files are listed. --no-rebase pushes the branch as it is.
A branch rewritten since its last push (a rebase) is pushed with --force-with-lease, and only when every commit
  on the remote branch is in HEAD, so it never drops a commit pushed from elsewhere.
--merge-main (the default on claude/… branches) brings a branch that is behind the base up to date by merging the base in (committed as you, pushed with a
  plain push) instead of rebasing, so a branch that may not be force-pushed, such as a cloud session's claude/… one,
  is never rewritten. A conflict aborts the merge and lists the files, like the rebase path.
Nothing is pushed while a commit on the branch has an agent as author or committer, or carries a Co-authored-by or
  Claude-Session trailer or a "generated with" line; the refusal prints the command that rewrites them.
--branch names the branch when HEAD is detached. It pushes to the remote holding your fork of --repo, else the
one holding --repo. For a fork, --repo is the upstream repository and --head-owner the fork owner (defaults to
your GitHub login). Keep the body file outside the repository so the worktree stays clean. Only REST calls are
used, so it works where GraphQL is unavailable.
EOF
}

fail() {
  printf 'open-pr: %s\n' "$*" >&2
  exit 2
}

warn() {
  printf 'open-pr: warning: %s\n' "$*" >&2
}

# The lines that link an issue, exactly as the merge gate reads them.
REF='^[[:space:]]*(close[sd]?|fix(e[sd])?|resolve[sd]?|related to|refs):?[[:space:]]+#[0-9]+[[:space:]]*$'

confirm=false
title=
body_file=
base=main
repo=
head_owner=
issues=
relation=closes
draft=false
rebase=true
merge_main=false
branch_arg=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --confirm) confirm=true; shift ;;
    --draft) draft=true; shift ;;
    --no-rebase) rebase=false; shift ;;
    --merge-main) merge_main=true; shift ;;
    --title)
      [ "$#" -ge 2 ] || fail "--title requires a value"
      title=$2; shift 2 ;;
    --body-file)
      [ "$#" -ge 2 ] || fail "--body-file requires a path"
      body_file=$2; shift 2 ;;
    --base)
      [ "$#" -ge 2 ] || fail "--base requires a branch"
      base=$2; shift 2 ;;
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2; shift 2 ;;
    --head-owner)
      [ "$#" -ge 2 ] || fail "--head-owner requires an owner"
      head_owner=$2; shift 2 ;;
    --branch)
      [ "$#" -ge 2 ] || fail "--branch requires a name"
      branch_arg=$2; shift 2 ;;
    --issue)
      [ "$#" -ge 2 ] || fail "--issue requires a number"
      case "$2" in ''|*[!0-9]*|0) fail "--issue must be a positive issue number" ;; esac
      issues="$issues $2"; shift 2 ;;
    --relation)
      [ "$#" -ge 2 ] || fail "--relation requires closes or related"
      relation=$2; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option: $1" ;;
  esac
done

[ "$confirm" = true ] || fail "pushing and opening a pull request requires --confirm"
[ -n "$repo" ] || repo=$(sh "$(dirname "$0")/role.sh" --print-repo 2>/dev/null) || repo=
[ -n "$repo" ] || fail "--repo is required: the canonical repository could not be read from the git remotes"
case "$repo" in */*) ;; *) fail "--repo must be OWNER/REPO" ;; esac
case "$relation" in closes|related) ;; *) fail "--relation must be closes or related" ;; esac
if [ -n "$body_file" ]; then
  [ "${body_file#/}" != "$body_file" ] || body_file="$PWD/$body_file"
  [ -f "$body_file" ] || fail "body file not found: $body_file"
fi
if [ -n "$title" ]; then
  printf '%s\n' "$title" | grep -Eq '^(feat|fix|refactor|perf|test|docs|chore|build|ci): [^[:space:]]' ||
    fail "the title \"$title\" is not a \"type: summary\" commit subject; type is feat, fix, refactor, perf, test, docs, chore, build or ci, and the title becomes the squash commit on main"
fi

root=$(git rev-parse --show-toplevel)
[ ! -d "$(git -C "$root" rev-parse --git-path rebase-merge)" ] && [ ! -d "$(git -C "$root" rev-parse --git-path rebase-apply)" ] ||
  fail "a rebase is in progress; finish it (git rebase --continue) or abort it (git rebase --abort) first"
branch=${branch_arg:-$(git -C "$root" branch --show-current)}
if [ -z "$branch" ]; then
  # A detached HEAD is usually a branch's own commit (a worktree checked out by sha, or a rebase that ended
  # detached): check out the one local branch that points at it rather than ask.
  candidates=$(git -C "$root" for-each-ref --points-at HEAD --format='%(refname:lstrip=2)' refs/heads | grep -Fvx "$base" || true)
  if [ -n "$candidates" ] && [ "$(printf '%s\n' "$candidates" | wc -l)" -eq 1 ]; then
    branch=$candidates
    printf 'open-pr: detached HEAD is at branch %s; checking it out\n' "$branch" >&2
    git -C "$root" checkout -q "$branch" || fail "could not check out $branch (is it open in another worktree?)"
  else
    fail "detached HEAD and no single local branch points at it: pass --branch NAME to publish HEAD as that branch"
  fi
fi
[ "$branch" != "$base" ] || fail "cannot open a pull request from the base branch"
case "$branch" in claude/*) merge_main=true ;; esac
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean; commit or stash first"
login=$(gh api user --jq .login)
[ -n "$head_owner" ] || head_owner=$login

existing=$(gh api "repos/$repo/pulls?state=open&head=$head_owner:$branch&base=$base" --jq '.[0] // empty')
if [ -z "$existing" ]; then
  [ -n "$title" ] || fail "--title is required to open a pull request"
  [ -n "$body_file" ] || fail "--body-file is required to open a pull request"
fi

base_url=$(gh api "repos/$repo" --jq .clone_url)
git -C "$root" fetch -q "$base_url" "$base"
base_sha=$(git -C "$root" rev-parse FETCH_HEAD)
# Keep origin/<base> current: test:pr and reviewers diff against it, and a rebase onto another remote leaves it stale.
git -C "$root" update-ref "refs/remotes/origin/$base" "$base_sha" 2>/dev/null || true
# A cloud session that started outside the repository folder missed the SessionStart hook, so its identity is still
# the agent's: set the person's now (the script changes nothing outside a cloud session).
case "$(git -C "$root" config user.email 2>/dev/null || true)" in
  ''|*@anthropic.com) sh "$(dirname "$0")/set-git-identity.sh" >&2 || true ;;
esac
start_head=$(git -C "$root" rev-parse HEAD)
if [ "$merge_main" = true ] && [ "$rebase" = true ] && ! git -C "$root" merge-base --is-ancestor "$base_sha" HEAD; then
  printf 'open-pr: merging %s/%s into the branch\n' "$repo" "$base" >&2
  if ! merge_err=$(git -C "$root" merge -q --no-ff --no-edit "$base_sha" 2>&1); then
    conflicts=$(git -C "$root" diff --name-only --diff-filter=U | sed 's/^/  /')
    [ -n "$conflicts" ] || conflicts="  (no file listed; git said: $merge_err)"
    git -C "$root" merge --abort >/dev/null 2>&1 || true
    printf 'open-pr: merging %s/%s conflicts in:\n%s\n' "$repo" "$base" "$conflicts" >&2
    [ "$(git -C "$root" rev-parse HEAD)" = "$start_head" ] && [ ! -f "$(git -C "$root" rev-parse --git-path MERGE_HEAD)" ] ||
      fail "nothing was pushed, but the merge could not be aborted: run git merge --abort by hand"
    fail "nothing was pushed and the branch is as it was. Resolve it by hand (git fetch $base_url $base && git merge FETCH_HEAD), then run this again"
  fi
elif [ "$rebase" = true ] && ! git -C "$root" merge-base --is-ancestor "$base_sha" HEAD; then
  printf 'open-pr: rebasing onto %s/%s\n' "$repo" "$base" >&2
  if ! git -C "$root" rebase -q "$base_sha" >/dev/null 2>&1; then
    conflicts=$(git -C "$root" diff --name-only --diff-filter=U | sed 's/^/  /')
    [ -n "$conflicts" ] || conflicts='  (no file listed: run the rebase by hand to see why it stopped)'
    git -C "$root" rebase --abort >/dev/null 2>&1 || true
    printf 'open-pr: the rebase onto %s/%s conflicts in:\n%s\n' "$repo" "$base" "$conflicts" >&2
    fail "nothing was pushed and the branch is as it was. Resolve it by hand (git fetch $base_url $base && git rebase FETCH_HEAD), then run this again"
  fi
fi

# An agent is never a commit's author or committer: a cloud session starts as Claude <noreply@anthropic.com>
# until tools/set-git-identity.sh has run, and a rebase or amend recommits under whatever is configured.
# The merge gate (tools/merge-ready-pr.sh) refuses the same identities and message lines.
fork_point=$(git -C "$root" merge-base "$base_sha" HEAD) || fork_point=$base_sha
branch_commits=$(git -C "$root" rev-list "$base_sha..HEAD")
agent_ids='noreply@anthropic\.com|[0-9]+\+copilot(-swe-agent)?(\[bot\])?@users\.noreply\.github\.com'
agent_commits=$(git -C "$root" log --format='%h %ae %ce' "$base_sha..HEAD" | grep -Ei " ($agent_ids)( |\$)" || true)
if [ -n "$agent_commits" ]; then
  printf '%s\n' "$agent_commits" >&2
  fail "these commits are authored or committed by an agent; run tools/set-git-identity.sh --force, then rewrite them (git rebase -r --exec 'git commit --amend --no-edit --reset-author' $fork_point)"
fi
agent_lines='^co-authored-by:|^claude-session:|generated with'
trailer_commits=$(for c in $branch_commits; do
  git -C "$root" log -1 --format=%B "$c" | grep -Eiq "$agent_lines" && git -C "$root" log -1 --format='%h %s' "$c"
done || true)
if [ -n "$trailer_commits" ]; then
  printf '%s\n' "$trailer_commits" >&2
  fail "these commits carry a Co-authored-by or Claude-Session trailer or a \"generated with\" line; remove them (git rebase -r --exec 'git log -1 --format=%B | grep -Eiv \"$agent_lines\" | git commit --amend -F -' $fork_point)"
fi

body_with_issue=
if [ -n "$body_file" ]; then
  body_with_issue=$(mktemp "${TMPDIR:-/tmp}/levi-pr-body.XXXXXX")
  trap 'rm -f "$body_with_issue"' EXIT HUP INT TERM
  # The issue lines: --issue first, else the ones the body brings, else the open pull request's.
  if [ -n "$issues" ]; then
    word="Closes"
    [ "$relation" = closes ] || word="Related to"
    refs=$(for n in $issues; do printf '%s #%s\n' "$word" "$n"; done)
  else
    refs=$(grep -Ei "$REF" "$body_file" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//' || true)
    [ -n "$refs" ] || [ -z "$existing" ] ||
      refs=$(printf '%s\n' "$existing" | jq -r '.body // ""' | tr -d '\r' | grep -Ei "$REF" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//' || true)
  fi
  [ -n "$refs" ] || fail "every pull request must link an issue with \"Closes #N\": pass --issue NUMBER (or put the line in the body file); file one with tools/create_issue.sh if none exists"
  for n in $(printf '%s\n' "$refs" | grep -Eo '[0-9]+$'); do
    gh api "repos/$repo/issues/$n" --jq .number >/dev/null || fail "issue #$n does not exist in $repo"
  done
  # Leading attribution lines (and blanks between them) stay first; the issue lines follow them, once. The lines
  # reach awk through the environment: BSD awk (macOS) refuses a newline in a -v value.
  grep -Eiv "$REF" "$body_file" | OPEN_PR_REFS=$refs awk '
    BEGIN { refs = ENVIRON["OPEN_PR_REFS"] }
    !done && ($0 ~ /^<!--.*attribution/ || $0 ~ /^_Requested by/ || $0 ~ /^[[:space:]]*$/) { head = head $0 "\n"; next }
    function lead() { sub(/\n+$/, "", head); return head == "" ? "" : head "\n\n" }
    !done { done = 1; printf "%s%s\n\n", lead(), refs }
    { print }
    END { if (!done) printf "%s%s\n", lead(), refs }
  ' >"$body_with_issue"
fi

# The remote the branch is pushed to: the one that holds head_owner's copy of the repository (a fork's own
# remote when contributing from a fork), else the one that holds the target repository, whatever it is named.
remote=
for want in "$head_owner/${repo#*/}" "$repo"; do
  for r in $(git -C "$root" remote); do
    case $(git -C "$root" remote get-url --push "$r") in
      *"$want"|*"$want".git) remote=$r; break ;;
    esac
  done
  [ -z "$remote" ] || break
done
[ -n "$remote" ] || remote=$(git -C "$root" remote | head -n 1)
[ -n "$remote" ] || fail "no git remote to push to"

remote_sha=$(git -C "$root" ls-remote "$remote" "refs/heads/$branch" | cut -f1)
if [ -n "$existing" ]; then
  pr_head=$(printf '%s\n' "$existing" | jq -r .head.sha)
  [ -z "$remote_sha" ] || [ "$remote_sha" = "$pr_head" ] || fail "the remote branch moved since GitHub last saw it; fetch it and look before pushing"
fi
if [ "$remote_sha" = "$(git -C "$root" rev-parse HEAD)" ]; then
  :
elif [ -n "$remote_sha" ] && ! git -C "$root" merge-base --is-ancestor "$remote_sha" HEAD 2>/dev/null; then
  # Rewritten since the last push: replace the remote branch only when its head was this checkout's own (it is in
  # the branch before this run's rebase, or in the branch's own reflog, as after an amend), or every one of its commits is in HEAD
  # by patch. A commit pushed from elsewhere (a suggestion applied on GitHub) is never lost.
  { git -C "$root" cat-file -e "$remote_sha^{commit}" 2>/dev/null &&
    { git -C "$root" merge-base --is-ancestor "$remote_sha" "$start_head" ||
      git -C "$root" reflog --format=%H "refs/heads/$branch" -- 2>/dev/null | grep -qx "$remote_sha" ||
      [ -z "$(git -C "$root" cherry HEAD "$remote_sha" | grep '^+' || true)" ]; }; } ||
    fail "the remote branch has commits that are not in HEAD ($remote_sha); fetch them (git fetch $remote $branch) and merge or rebase them in, or push by hand if dropping them is intended"
  git -C "$root" push -q --force-with-lease="refs/heads/$branch:$remote_sha" --set-upstream "$remote" "HEAD:refs/heads/$branch"
else
  git -C "$root" push -q --set-upstream "$remote" "HEAD:refs/heads/$branch"
fi

cd "$root"
if [ -z "$existing" ]; then
  gh api "repos/$repo/pulls" -f title="$title" -f head="$head_owner:$branch" -f base="$base" \
    -F body=@"$body_with_issue" -F draft="$draft" --jq .html_url
else
  number=$(printf '%s\n' "$existing" | jq -r .number)
  [ "$draft" = false ] || warn "--draft is ignored for an open pull request"
  [ -n "$body_file" ] || [ -z "$issues" ] || warn "--issue is ignored without --body-file; the description is unchanged"
  if [ -n "$title" ] && [ -n "$body_file" ]; then
    gh api -X PATCH "repos/$repo/pulls/$number" -f title="$title" -F body=@"$body_with_issue" --jq .html_url
  elif [ -n "$title" ]; then
    gh api -X PATCH "repos/$repo/pulls/$number" -f title="$title" --jq .html_url
  elif [ -n "$body_file" ]; then
    gh api -X PATCH "repos/$repo/pulls/$number" -F body=@"$body_with_issue" --jq .html_url
  else
    printf '%s\n' "$existing" | jq -r .html_url
  fi
fi
exit 0
}
