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
A claude.ai link is taken off the "_Requested by" line, since a pull request carries none; a warning names one left anywhere else.
--issue may be given more than once; --relation related writes "Related to #N" for a slice of an epic.
In a shallow clone the full history is fetched first.
If the branch is behind the base it is rebased onto it first. On a conflict the rebase is aborted, the branch is
  left as it was, and the conflicting files are listed. --no-rebase pushes the branch as it is.
A run that only changes the title or description (no new commit, no conflict with the base) leaves the branch alone, so its
  checks and review stay on the head; --merge-main brings it up to date anyway.
A branch rewritten since its last push (a rebase) is pushed with --force-with-lease, and only when every commit
  on the remote branch is in HEAD, so it never drops a commit pushed from elsewhere.
--merge-main (the default on claude/… branches) brings a branch that is behind the base up to date by merging the base in (committed as you, pushed with a
  plain push) instead of rebasing, so a branch that may not be force-pushed, such as a cloud session's claude/… one,
  is never rewritten. A conflict in import lines alone is joined (tools/merge-imports.mjs), which keeps the review; any other
  aborts the merge and lists the files, like the rebase path.
Nothing is pushed while a commit on the branch has an agent as author or committer, or carries a Co-authored-by or
  Claude-Session trailer or a "generated with" line; tools/agent-commits.sh fix rewrites them. Nothing is pushed either
  while a line the branch adds is a leftover conflict marker (<<<<<<<, ||||||| or >>>>>>>), or while a file
  that the branch changes is not formatted or has a lint warning (T0 would fail on it).
Before opening, a warning names each open pull request that already closes the same issue; "Related to #N" does not count.
After opening, or after a push of new commits of the branch's own, one line names each open pull request that changes a source
  file this branch changes too (tools/shared-files.sh), and a warning names the reviewed ones that conflict with it and merge
  first (tools/merge-order.sh). A change that can break an art style's shaders gets a reminder to compile them before the review,
  and one that changes looks a reminder to take the fixed set of pictures (game/tests/e2e/look-pairs.mjs), which every run on
  a pull request to main repeats. Neither comes when it
  is done for the change as it is now: the check passed in this checkout, or both sheets are in the description under the link
  texts that tools/pr-assets.sh prints, or the description says why there are none on the line the reminder gives. Commits to tests, tools or documents leave both valid, and so do commits to code that draws nothing itself (a file outside game/src/art and game/src/render that uses no three.js and names no material, shape, light or colour, such as a feature's rules beside its model), and so does taking main in, unless
  main changed lines right beside the branch's own or the heading of the same function. A file with shader text whose only change is in comments, layout, imports or a statement that plays a sound (audio.play) brings no shader reminder, and a later commit of that kind keeps a passed check; for the pictures a sound statement counts as nothing only when its arguments call nothing. For the pictures, so do later commits that change only comments,
  layout and how imports are written and ordered in drawn code, and none is asked for a file the branch changes only in comments, layout and how its imports are written and ordered.
A run on an open pull request warns when .claude/, CLAUDE.md or AGENTS.md changed since its clean review, which then no longer counts.
After the description is sent, a warning names each picture whose link GitHub did not store as it was written.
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

tools=$(CDPATH= cd -- "$(dirname "$0")" && pwd -P)
GH_LIST_WHO=open-pr
. "$tools/gh-list.sh"

warn() {
  printf 'open-pr: warning: %s\n' "$*" >&2
}
# The footer that a cloud session's GitHub proxy adds is not the author's and comes off at the merge.
warn_links() {
  ! grep -Fv '_Generated by [Claude Code](https://claude.ai/code)_' "$1" | grep -Fq 'claude.ai/' ||
    warn "the description carries a claude.ai link: take it out, a pull request carries none (CLAUDE.md)"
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
[ -n "$repo" ] || repo=$(sh "$tools/role.sh" --print-repo) ||
  fail "the canonical repository could not be read (see above); pass --repo OWNER/REPO, or run this again if GitHub was down"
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
merge_asked=$merge_main
case "$branch" in claude/*) merge_main=true ;; esac
[ -z "$(git -C "$root" status --porcelain)" ] || fail "the worktree must be clean; commit or stash first"
login=$(github_retry 'read who is signed in' gh api user --jq .login) || exit 2
[ -n "$head_owner" ] || head_owner=$login

open_prs=$(github_retry "read the branch's pull requests" gh api "repos/$repo/pulls?state=open&head=$head_owner:$branch") || exit 2
existing=$(printf '%s\n' "$open_prs" | jq -c --arg base "$base" 'map(select(.base.ref == $base))[0] // empty')
if [ -z "$existing" ]; then
  elsewhere=$(printf '%s\n' "$open_prs" | jq -r '.[0] // empty | "#\(.number) goes into \(.base.ref)"')
  [ -z "$elsewhere" ] ||
    fail "nothing was pushed: this branch's open pull request $elsewhere, not into $base (was its base changed?). Pass --base with that branch, or change the pull request's base first"
fi
if [ -z "$existing" ]; then
  [ -n "$title" ] || fail "--title is required to open a pull request"
  [ -n "$body_file" ] || fail "--body-file is required to open a pull request"
fi

base_url=$(github_retry 'read the repository' gh api "repos/$repo" --jq .clone_url) || exit 2
github_retry "fetch $base" git -C "$root" fetch -q "$base_url" "$base" || exit 2
base_sha=$(git -C "$root" rev-parse FETCH_HEAD)
# A shallow clone can hide the commit the branch and the base share, and git then refuses to merge them. The base's
# repository may not know a fork's commits, so the remotes are asked too. This depth is what --unshallow means, but it
# does not fail when another worktree has fetched the history meanwhile.
shallow() { [ "$(git -C "$root" rev-parse --is-shallow-repository)" = true ]; }
for source in "$base_url" $(git -C "$root" remote); do
  shallow || break
  github_retry "fetch the full history from $source" git -C "$root" fetch -q --depth=2147483647 --no-tags --no-write-fetch-head "$source" HEAD || true
done
! shallow || fail "nothing was pushed: this is a shallow clone and no remote gave its full history; run this again if a fetch failed above, add the remote that has the missing commits, or push from a fresh full clone"
# Keep origin/<base> current: test:pr and reviewers diff against it, and a rebase onto another remote leaves it stale.
git -C "$root" update-ref "refs/remotes/origin/$base" "$base_sha" 2>/dev/null || true
# A cloud session that started outside the repository folder missed the SessionStart hook, so its identity is still
# the agent's: set the person's now (the script changes nothing outside a cloud session).
case "$(git -C "$root" config user.email 2>/dev/null || true)" in
  ''|*@anthropic.com) sh "$tools/set-git-identity.sh" >&2 || true ;;
esac
# The remote the branch is pushed to: the one that holds head_owner's copy of the repository (a fork's own
# remote when contributing from a fork), else the one that holds the target repository, whatever it is named.
remote=
for want in $(printf '%s\n' "$head_owner/${repo#*/}" "$repo" | tr A-Z a-z); do
  for r in $(git -C "$root" remote); do
    case $(git -C "$root" remote get-url --push "$r" | tr A-Z a-z) in
      *"$want"|*"$want".git) remote=$r; break ;;
    esac
  done
  [ -z "$remote" ] || break
done
[ -n "$remote" ] || remote=$(git -C "$root" remote | head -n 1)
[ -n "$remote" ] || fail "no git remote to push to"

remote_sha=$(github_retry 'read the remote branch' git -C "$root" ls-remote "$remote" "refs/heads/$branch") || exit 2
remote_sha=${remote_sha%%[[:space:]]*}
# A push by hand may go through another remote of the same repository, and only that one's tracking ref records it.
repository_of() {
  git -C "$root" remote get-url --push "$1" | tr A-Z a-z | sed 's|/*$||; s|\.git$||'
}
pushed_here() {
  for r in $(git -C "$root" remote); do
    [ "$(repository_of "$r")" = "$(repository_of "$remote")" ] || continue
    [ "$(git -C "$root" log -g -1 --format='%H %gs' "refs/remotes/$r/$branch" -- 2>/dev/null)" != "$1 update by push" ] || return 0
  done
  return 1
}

start_head=$(git -C "$root" rev-parse HEAD)
pr_head=
[ -z "$existing" ] || pr_head=$(printf '%s\n' "$existing" | jq -r .head.sha)
if [ -n "$existing" ] && [ -n "$title$body_file" ] && [ "$merge_asked" = false ] &&
  { [ "$start_head" = "$pr_head" ] || [ "$start_head" = "$remote_sha" ]; } &&
  git -C "$root" merge-tree --write-tree "$base_sha" HEAD >/dev/null 2>&1; then
  rebase=false
  git -C "$root" merge-base --is-ancestor "$base_sha" HEAD ||
    printf 'open-pr: note: only the title or description changes; the branch itself is behind %s, which is fine for a merge (--merge-main takes it in)\n' "$base" >&2
fi
# join_imports BASE: finishes the merge in progress when it conflicts only in import lines.
join_imports() {
  clashing=$(git -C "$root" -c core.quotePath=false diff --name-only --diff-filter=U) || return 1
  [ -n "$clashing" ] || return 1
  old_ifs=$IFS
  IFS='
'
  set -f
  set -- "$1" $clashing
  set +f
  IFS=$old_ifs
  joined_base=$1
  shift
  # With several common ancestors a clash can be missing against one of them.
  [ "$(printf '%s\n' "$joined_base" | wc -l)" -eq 1 ] || return 1
  node "$tools/merge-imports.mjs" "$root" "$joined_base" "$base_sha" "$start_head" --write "$@" || return 1
  git -C "$root" --literal-pathspecs add -- "$@" && git -C "$root" -c commit.cleanup=strip commit -q --no-edit || {
    printf 'open-pr: the import lines were joined, but the merge could not be committed (see above)\n' >&2
    return 1
  }
  printf 'open-pr: joined the import lines of both sides, which keeps the review once the T0 check passes, in:\n%s\n' "$(printf '  %s\n' "$@")" >&2
}
if [ "$merge_main" = true ] && [ "$rebase" = true ] && ! git -C "$root" merge-base --is-ancestor "$base_sha" HEAD; then
  printf 'open-pr: merging %s/%s into the branch\n' "$repo" "$base" >&2
  if ! merge_err=$(git -C "$root" merge -q --no-ff --no-edit "$base_sha" 2>&1) &&
    ! join_imports "$(git -C "$root" merge-base --all "$base_sha" "$start_head")"; then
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
status=0
agent_commits=$(sh "$tools/agent-commits.sh" check "$base_sha") || status=$?
if [ "$status" -eq 1 ] && [ -n "$agent_commits" ]; then
  printf '%s\n' "$agent_commits" >&2
  fail "nothing was pushed: these commits credit an agent. Run tools/agent-commits.sh fix $base_sha, then run this again"
fi
[ "$status" -eq 0 ] || fail "nothing was pushed: tools/agent-commits.sh could not check the commits"

marked=$(git -C "$root" -c core.quotePath=false diff --no-ext-diff --no-textconv --no-color --no-renames -U0 --src-prefix=a/ --dst-prefix=b/ \
  -G'^(<<<<<<<|>>>>>>>|[|]{7})' "$base_sha...HEAD") || fail "nothing was pushed: could not look for conflict markers"
marked=$(printf '%s\n' "$marked" | awk '
  /^diff --git / { header = 1 }
  /^@@/ { header = 0 }
  header && /^\+\+\+ / { file = substr($0, 7); sub(/\t$/, "", file) }
  !header && /^\+(<<<<<<<|>>>>>>>|[|][|][|][|][|][|][|])([ \t\r]|$)/ && !seen[file]++ { print "  " file }
')
if [ -n "$marked" ]; then
  printf 'open-pr: conflict markers are left in:\n%s\n' "$marked" >&2
  fail "nothing was pushed. Resolve them, commit, then run this again"
fi

to_format=$(git -C "$root" -c core.quotePath=false diff --no-ext-diff --name-only --no-renames --diff-filter=d "$base_sha...HEAD" -- game tools ':(glob)places/*/content/**') ||
  fail "nothing was pushed: could not list the changed files"
if [ -n "$to_format" ]; then
  if [ ! -x "$root/game/node_modules/.bin/biome" ]; then
    warn "the format and lint checks were skipped: the game's dependencies are not installed (tools/ensure-game-deps.sh)"
  elif ! report=$(printf '%s\n' "$to_format" | sed 's|^|../|' | tr '\n' '\0' |
    (cd "$root/game" && xargs -0 node_modules/.bin/biome format --reporter=github --max-diagnostics=none --files-ignore-unknown=true --no-errors-on-unmatched) 2>&1); then
    unformatted=$(printf '%s\n' "$report" | sed -n "s|^::error title=format,file=\([^,]*\),.*|\1|p" | sed "s|^$root/||; s|^\.\./||; s|^|  |" | sort -u)
    [ -n "$unformatted" ] || { printf '%s\n' "$report" >&2; fail "nothing was pushed: the format check failed (see above)"; }
    printf '%s\n' "$report" | grep '^::error ' | grep -v '^::error title=format,' >&2 || true
    printf 'open-pr: not formatted:\n%s\n' "$unformatted" >&2
    fail "nothing was pushed. Run \`npm run format\` from game/, commit the result, then run this again"
  elif ! report=$(printf '%s\n' "$to_format" | sed 's|^|../|' | tr '\n' '\0' |
    (cd "$root/game" && xargs -0 node_modules/.bin/biome lint --error-on-warnings --reporter=github --max-diagnostics=none --files-ignore-unknown=true --no-errors-on-unmatched) 2>&1); then
    findings=$(printf '%s\n' "$report" | sed -nE 's/^::(error|warning) title=([^,]*),file=([^,]*),line=([0-9]+),[^:]*::(.*)/\3:\4 \2: \5/p' | sed "s|^$root/||; s|^\.\./||; s|^|  |" | sort -u)
    [ -n "$findings" ] || { printf '%s\n' "$report" >&2; fail "nothing was pushed: the lint check failed (see above)"; }
    printf 'open-pr: Biome lint, where a warning fails T0 too:\n%s\n' "$findings" >&2
    fail "nothing was pushed. Fix these, commit, then run this again"
  fi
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
    if ! issue_error=$(github_retry "read issue #$n" gh api "repos/$repo/issues/$n" --jq .number 2>&1 >/dev/null); then
      case "$issue_error" in *'HTTP 404'*) fail "issue #$n does not exist in $repo" ;; esac
      printf '%s\n' "$issue_error" >&2
      fail "nothing was pushed: could not check issue #$n"
    fi
  done
  # Leading attribution lines (and blanks between them) stay first; the issue lines follow them, once. The lines
  # reach awk through the environment: BSD awk (macOS) refuses a newline in a -v value.
  grep -Eiv "$REF" "$body_file" | sed -E '/^_Requested by/ s/( *(·|-|–|—|,|\|))? *\[[^]]*\]\(https:\/\/claude\.ai\/[^)]*\)//g' | OPEN_PR_REFS=$refs awk '
    BEGIN { refs = ENVIRON["OPEN_PR_REFS"] }
    !done && ($0 ~ /^<!--.*attribution/ || $0 ~ /^_Requested by/ || $0 ~ /^[[:space:]]*$/) { head = head $0 "\n"; next }
    function lead() { sub(/\n+$/, "", head); return head == "" ? "" : head "\n\n" }
    !done { done = 1; printf "%s%s\n\n", lead(), refs }
    { print }
    END { if (!done) printf "%s%s\n", lead(), refs }
  ' >"$body_with_issue"
  warn_links "$body_with_issue"
fi

# GitHub's API can report the old head for a while after a push, so a head this checkout itself pushed last passes too.
if [ -n "$existing" ] && [ -n "$remote_sha" ] && [ "$remote_sha" != "$pr_head" ] && ! pushed_here "$remote_sha"; then
  fail "the remote branch moved since GitHub last saw it; fetch it and look before pushing"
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

# The merge gate keeps a review across comments and ordinary documents (tools/comment-only-delta.sh), not the agent rules.
rules_patch() {
  git -C "$root" diff --no-ext-diff --no-textconv --no-color --no-renames "$base_sha...$1" -- \
    .claude ':(glob)**/CLAUDE.md' ':(glob)**/AGENTS.md' 2>/dev/null | grep '^[-+]' || true
}
# Compared with the reviewed commit, as the merge gate does, so that a plain git push before this run is seen too.
if [ -n "$existing" ]; then
  if reviews=$(gh_list "repos/$repo/pulls/$(printf '%s\n' "$existing" | jq -r .number)/reviews?per_page=100") &&
    reviewed=$(printf '%s\n' "$reviews" | jq -r "$REVIEW_JQ"'[.[][] | select(by_maintainer and verdict != null)][-1]
      | select(. != null and verdict == "clean") | .commit_id // ""'); then
    if [ -n "$reviewed" ] && git -C "$root" cat-file -e "$reviewed^{commit}" 2>/dev/null &&
      [ "$(rules_patch "$reviewed")" != "$(rules_patch HEAD)" ]; then
      warn ".claude/, CLAUDE.md or AGENTS.md changed since the review, so it no longer counts: get a new one (tools/review-pr.sh handoff)"
    fi
  else
    warn "could not tell whether this push leaves a review behind"
  fi
fi

# opened ANSWER: prints the address, then names each picture of the sent description that is not in the stored one.
opened() {
  printf '%s\n' "$1" | sed -n 1p
  grep -Eo '!\[[^]]*\]\([^)]+\)' "$body_with_issue" | sort -u | while IFS= read -r picture; do
    printf '%s\n' "$1" | grep -Fq -- "$picture" ||
      warn "this picture does not show, its link was changed on the way to GitHub: $picture. Upload the file again with tools/pr-assets.sh under a shorter branch name (keep the file name of a look-pairs sheet, shorten any other) and use the link it prints"
  done
}

cd "$root"
if [ -z "$existing" ]; then
  if open_now=$(gh_list "repos/$repo/pulls?state=open&per_page=100") && same_issue=$(printf '%s\n' "$open_now" | jq -r --rawfile body "$body_with_issue" '
    def closes: [scan("(?i)(?<![a-z0-9_])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?[ \\t]+#([0-9]+)") | .[0]] | unique;
    ($body | closes) as $mine | .[][] | .html_url as $url | (.body // "") | closes[]
    | select(IN($mine[])) | "\($url) already closes issue #\(.)"'); then
    [ -z "$same_issue" ] || printf '%s\n' "$same_issue" | while IFS= read -r line; do
      warn "$line: look at it before you go on, one of the two is probably not needed"
    done
  else
    warn "could not tell whether another open pull request closes the same issue"
  fi
  answer=$(gh api "repos/$repo/pulls" -f title="$title" -f head="$head_owner:$branch" -f base="$base" \
    -F body=@"$body_with_issue" -F draft="$draft" --jq '.html_url, .body') || {
    [ -z "$answer" ] || printf '%s\n' "$answer" >&2
    fail "the branch is pushed, but GitHub did not confirm the pull request; fix the refusal above if there is one, else run the same command again"
  }
  opened "$answer"
else
  number=$(printf '%s\n' "$existing" | jq -r .number)
  update="update the title or description of pull request $number"
  [ "$draft" = false ] || warn "--draft is ignored for an open pull request"
  [ -n "$body_file" ] || [ -z "$issues" ] || warn "--issue is ignored without --body-file; the description is unchanged"
  if [ -n "$title" ] && [ -n "$body_file" ]; then
    answer=$(github_retry "$update" gh api -X PATCH "repos/$repo/pulls/$number" -f title="$title" -F body=@"$body_with_issue" --jq '.html_url, .body')
    opened "$answer"
  elif [ -n "$title" ]; then
    github_retry "$update" gh api -X PATCH "repos/$repo/pulls/$number" -f title="$title" --jq .html_url
  elif [ -n "$body_file" ]; then
    answer=$(github_retry "$update" gh api -X PATCH "repos/$repo/pulls/$number" -F body=@"$body_with_issue" --jq '.html_url, .body')
    opened "$answer"
  else
    printf '%s\n' "$existing" | jq -r .html_url
  fi
fi
done_for="$tools/../game/tests/helpers/doneFor.mjs"
if [ "$base" = main ] && { [ -z "$existing" ] || [ "$remote_sha" != "$start_head" ]; }; then
  sh "$tools/shared-files.sh" --repo "$repo" >&2 || warn "could not tell which open pull requests change the same files"
  status=0
  sh "$tools/merge-order.sh" --repo "$repo" >&2 || status=$?
  case "$status" in
    0) ;;
    3) warn "settle this before the review: npm run test:pr stops at it, and resolving the conflict later needs another review" ;;
    *) warn "could not tell whether another pull request goes first" ;;
  esac
  if shaders=$(node "$done_for" shaders "$root" "$base_sha"); then
    [ -z "$shaders" ] || warn "$shaders"
  else
    warn "could not tell whether the change can break an art style's shaders"
  fi
fi
if [ "$base" = main ]; then
  if [ -z "$body_with_issue" ]; then
    body_with_issue=$(mktemp "${TMPDIR:-/tmp}/levi-pr-body.XXXXXX")
    trap 'rm -f "$body_with_issue"' EXIT HUP INT TERM
    printf '%s\n' "$existing" | jq -r '.body // ""' >"$body_with_issue"
  fi
  if looks=$(node "$done_for" looks "$root" "$base_sha" "$body_with_issue"); then
    [ -z "$looks" ] || warn "$looks"
  else
    warn "could not tell whether the change needs pictures"
  fi
fi
exit 0
}
