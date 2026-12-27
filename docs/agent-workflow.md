# Issues, branches and commits for agents

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

The detail behind steps 1 to 3 and 6 of "How work flows" in [CLAUDE.md](../CLAUDE.md).

## Fewer tool calls

Every model call re-reads the whole context, so the number of calls drives cost more than the size of any one output.

- Send independent tool calls together in one step (reads, searches, `git status`, `gh api` lookups); chain dependent
  shell commands with `&&` in one call.
- Wait on a long run with one blocking command (a foreground run with a timeout, `wait $PID`, or `timeout 590 sh -c
  'until grep -q <marker> <log>; do sleep 15; done'`). Never poll with a call per check, and never end the turn while
  a run is going.
- Read output through a filter (`grep -E 'FAIL|PASSED|FAILED'`, `tail -n 40`) or a Haiku or Sonnet subagent that
  returns only the conclusion. Never read a full test log or a large file into the main context.
- Message the coordinator only with a result, a blocker or a question: each message wakes it, and its wake re-reads a
  large context. Progress goes on the checklist.

## Issues

- Every piece of work has an issue before it starts, including work asked for in a chat message and work that never
  becomes a pull request (a release, a plan). Search for an open one first; otherwise file it yourself, unasked.
- **For a failing test,** search the open issues for the test file's name (such as `skiershare-unit`) before filing, and put
  that name in the new issue's title: two agents rarely word the same fault alike.
- **Claim an issue before you start on it,** also when it is one of several in a list you were given. Check that it is
  unassigned and that no open pull request closes it or is related to it (a mere mention does not count), then assign it at once, before you read any code:
  `gh api repos/OWNER/REPO/issues/N --jq '.assignees[].login'` and
  `gh api 'repos/OWNER/REPO/pulls?state=open&per_page=100' --jq '.[] | select(.body // "" | test("(close[sd]?|fix(e[sd])?|resolve[sd]?|related to|refs):?\\s+#N\\b"; "i")) | .html_url'`, then
  `gh api -X POST repos/OWNER/REPO/issues/N/assignees -f 'assignees[]=LOGIN'`.
  If it is taken, leave it and say so. Agents of one person share a login, so an assignee with that person's name is
  another agent unless you assigned it yourself or were told that it was assigned for you.
  For one slice of an epic, only a pull request for the same slice counts as taken; the epic's assignee does not.
- **Looking for something to fix (a speed lane, an audit)? File and assign the issue as soon as you have measured the
  fault, before you write the fix,** and search the open issues again right before you file: another agent may have found
  the same fault since you started. If one did, leave it to them and add your measurement there.
- File with `tools/create_issue.sh`, adding `--assignee @me` only when you start on the issue now (assigning moves it to
  In Progress on the board; an issue you only file, such as a workflow note, is left unassigned and stays in Todo). It requires a type (Bug, Feature or Task) and a Priority (urgent,
  high, medium or low), sets the issue's Priority field (not a label; change it later with `tools/set_priority.sh`)
  and assigns it when asked.
- Close the issue with the pull request (`Closes #N`) or a comment naming the result. A pull request that is only one
  slice of an epic uses `--relation related` (`Related to #N`) so the epic stays open. A pull request without a linked
  issue is never opened; Dependabot's are the exception.
- **Tiny fixes may share a pull request:** several issues for tools, tests or docs, each a fix of a few lines: one commit
  each and one `Closes #N` line each (repeat `--issue` of `tools/open-pr.sh`), with one review and one `test:pr` for all.
  Not for a change to the game, to a workflow file, or anything that needs a second review (merge or release tooling,
  multiplayer, save data): those stay one issue per pull request.
- An issue picked up without a `## Spec` section gets one first (the `spec` skill).
- Refer to an issue in words as well as by number; a bare number tells the reader nothing.

## The board

- The board shows In Progress for any open assigned issue. Assigning the issue and linking the pull request with
  `Closes #N` is all it needs; the `Sync board status` workflow alone moves status, so never edit it by hand. Report a
  failed run.
- When a session ends or parks without closing an issue (the rest of an epic, an abandoned task), unassign it:
  `gh api -X DELETE repos/OWNER/REPO/issues/N/assignees -f 'assignees[]=LOGIN'`.
  Merging a pull request that says `Related to #N` does this for you (`tools/merge-pr.sh`).
- A workflow only runs for events in the repository's Actions policy (Settings > Actions > Policies, Restrict
  events). A workflow with a new trigger needs it added there by the owner.

## Branches and forks

- Start every task branch with `tools/start-branch.sh <branch>`: it fetches `main` from the canonical repository
  itself and creates the branch there (in a cloud session it also sets the commit identity). Do not branch from a local `main` or from a remote by name: a checkout can
  hold several remotes for the repository (a cloud session has `origin` and `github`), and `git fetch` on one
  followed by a branch from the other starts from an old `main` without a word. A task branch
  with an open pull request is not started again: `tools/open-pr.sh` brings it up to date with the newest `main`.
- Branch names are `feat/…`, `fix/…`, `test/…`, `docs/…`, `chore/…`. A cloud session that may push only its own
  `claude/…` branch uses that branch; its commits and pull request title carry the type.
- Use a git worktree when other work is going on in the same checkout. Finished work is committed and pushed, never
  left uncommitted in a working tree.
- The pull request helpers (`open-pr.sh`, `review-pr.sh`) default `--repo` to the canonical repository
  (`tools/role.sh --print-repo`: the upstream when the checkout is a fork); `--head-owner` names the fork owner, so a
  contributor can push from a fork without targeting the fork's `main`.

- **The next pull request from the same `claude/…` branch,** after its last one merged: `tools/start-branch.sh <branch>`
  again, and push with `tools/open-pr.sh`. It moves the branch to the newest `main` only when every commit on it is in its
  newest merged pull request (`--discard` drops what is left), and forgets the branch the merge deleted on GitHub, which a
  `git push --force-with-lease` by hand would otherwise be rejected for.
- **Several issues, one `claude/…` branch:** a cloud session given several issues takes them in turn, one pull request after
  the other: merge the first, start the branch again, open the next. Work already done for a later issue waits in `git stash`. The merge deletes the branch on GitHub, so the next issue's first push is a plain `git push -u origin <branch>`, which makes it again; a forced push is refused in a cloud session.
- **A branch stacked on another, after that one is squash-merged:** do not merge `main` into it. Start again from
  `main` and cherry-pick only its own commits. `main` has the parent's changes as one new commit, so a merge applies
  them a second time, and in the `merge=union` files of `.gitattributes` git keeps both copies (doubled imports,
  declarations and braces) without reporting a conflict. A review posted while the pull request was still based on the parent
  branch is kept when the moved commits make the same change; `npm run test:pr` runs on the new head.

## Commits

- Subject is `type: summary` with `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `build` or `ci`. No
  scope in brackets, lower-case imperative, and it names what it is about, for example `fix: keep the camera free
  when standing on a roof or a car`. No body explaining the reasoning and no "release" wording.
- **No AI attribution** in commits or pull requests: no `Co-Authored-By` line, no "generated with" footer, and no claude.ai link of any kind (a session, a project thread, an artifact). A description's "Requested by" line carries a name only; `tools/open-pr.sh` takes a claude.ai link off that line and warns about one anywhere else. In a cloud
  session the GitHub proxy appends "Generated by Claude Code" to pull request bodies and reviews written through
  `gh api`; leave it, merging strips it. Before every commit, read the whole proposed message and remove any
  `Co-authored-by` trailer naming Copilot, ChatGPT, Claude, Codex or any other agent, and any `Claude-Session` trailer,
  even when the session's own instructions ask for them. `tools/open-pr.sh` refuses to push commits with such lines
  or an agent identity, and `tools/agent-commits.sh fix` rewrites them.
- **The pull request title is the commit subject on main** (squash merge): `type: summary`, type one of feat, fix,
  refactor, perf, test, docs, chore, build, ci, no AI credited as author. `tools/merge-ready-pr.sh` refuses any other title.
- **No agent is ever author or committer.** Commit as the person you work for, with their GitHub noreply address
  `<id>+<login>@users.noreply.github.com`. A cloud session defaults to `Claude <noreply@anthropic.com>`, and a
  rebase, cherry-pick or amend makes the configured identity the committer even after `git -c`. The SessionStart hook
  runs `tools/set-git-identity.sh` (from `gh api user`), but only when the session starts inside the repository. A
  cloud session usually starts in the folder above it, where none of this repository's hooks load, so run
  `tools/set-git-identity.sh` yourself and check `git config user.email` before the first commit.

## Branch clean-up

The `delete-merged-branch` workflow deletes an upstream branch on GitHub when its pull request merges, so agents do not delete or report remote branches (cloud sessions cannot push deletions anyway). Delete your local branch and worktree. A fork branch is
left to its owner or GitHub's automatic cleanup. A branch with no commits for two weeks is either finished or
deleted; say which in the pull request or to its owner. `pr-assets` is the one permanent branch besides `main`.

## Feature flags

- Unfinished features go behind an `…_ENABLED` constant in `game/src/flags.ts`, off by default. `main` must always be
  releasable.
- Do not flip another feature's flag in your branch. To try one, override it for your build
  (`VITE_FLAGS=<name> npx vite build`, or `?flags=<name>` on the dev server) instead of editing the file.
- A finished feature ships switched on. The commit that only flips its own flag comes once the branch's tests
  pass with the flag on (the `switch-on` skill). It may follow the review: `merge-pr.sh` keeps the review when the
  only change after it is that flip (one flag, one your reviewed change mentions, no rebase in between). A review fix may follow the flip too, since the squash merge hides the order;
  never force-push to reorder. A flag stays off only when
  something concrete makes the feature unfit to ship, and the pull request says what is missing.

## Commits and decisions

- Commits are atomic: one feature or fix each, and the tree type-checks at every commit.
- Remove every conflict marker before you run the formatter: `biome check --write` on a file that still has some can delete code
  without a word.
- After a conflict, look at what your resolution kept, before the review: a lost line can pass every check. After a rebase:
  `git range-diff <old base>..<old head> origin/main..HEAD`; after merging `main` in: `git show --remerge-diff <merge commit>`.
- Decide and keep going: when fairly sure which option is right, take it, say which and why, and carry on. Ask the
  person you work for only about a step that cannot be undone or reaches outside the repository (a release, a workflow merge,
  rewriting history, a message to someone) or a choice that changes what the task is for. Ask once, with your
  recommended answer, and work on it while you wait unless the step is irreversible. If they do not
  answer, park the task and pick up other work.
