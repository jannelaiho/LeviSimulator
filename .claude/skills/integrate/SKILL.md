---
name: integrate
description: Squash-merge one reviewed pull request into main after its local checks, review and E2E gate pass.
---

# Merging a reviewed pull request

Merge ready pull requests without waiting for a separate go-ahead. If anything below fails, stop and report;
do not improvise around it.

- A tool call that is denied is never retried, in another form or by another route. Report it and wait.
- `main` moves only by one squash commit per pull request (`<pull request title> (#N)`, no body, no trailers): through the
  `ready to merge` label and its workflow (step 5), or `tools/merge-pr.sh`. Never use the merge or rebase button or
  `gh pr merge`, and never push to `main` by hand. Never force-push `main`. A merge goes live by itself once `Check main` passes (the `release` skill).

Batch independent checks (authorship, `git status`, review and record lookups) into one tool call, and let
`ship-pr.sh` block rather than polling the pull request ("Fewer tool calls" in `docs/agent-workflow.md`).

All commands run in a worktree of the branch, from `game/` where they name `npm` or `npx`.

## 1. Check the branch

Merge only when all of these hold:

1. **An independent review is posted** on the pull request for the head commit with `tools/review-pr.sh post`
   (the `review` skill; `ship-pr.sh` refuses until a review with the lines `Verdict:` and `Independent agent review:` is
   there, and the reviewer posts it itself: never write a verdict for your own change), with the verdict **no blocking findings** (the
   `review` skill). A new head caused only by commit metadata or ancestry changing, including a base-only
   rebase with the same patch, keeps the existing review; verify that the patch is unchanged and do not launch
   another reviewer. A fix after the review that only adds, removes or rewords whole-line comments or blank lines
   in `.ts`/`.mjs`/`.js` files (or edits existing Markdown other than CLAUDE.md, AGENTS.md and `.claude/`) also keeps the review, but not the
   `test:pr` record, which also checks formatting (tools/comment-only-delta.sh checks it mechanically; a `/* */` over several
   lines, a trailing comment, a directive such as `@ts-ignore` or a line inside a template literal does not count). Any other patch change needs a delta review. A pull request made only of documents and
   agent rules (`*.md`, `.claude/skills/`, `docs/`) needs none.
   A blocking finding must have a follow-up review of its fix; a non-blocking fault that the
   change itself causes is fixed before the merge too ("Fix the change's own faults before merging" in
   docs/agent-pull-requests.md). Unrelated non-blocking findings do not hold the merge.
2. **Authorship:**

   ```sh
   git log --format='%ae %ce' origin/main..HEAD | sort -u        # only the contributor's own address; never an agent's such as noreply@anthropic.com
   git log --format=%B origin/main..HEAD | grep -ciE "co-authored|claude-session|generated with"    # 0
   ```

3. **Evidence:** the pull request has a test:pr record comment (posted by a passing `npm run test:pr`, started after the review was clean) for the head's patch. After the full run, a blocking-review
   fix uses `npm run test:fix -- <reviewed-commit>`, which reruns T0, does not repeat smoke, and posts a record for the new head on top of the full run's.
4. **The tree is clean:** `git status --short` prints nothing, and the branch is pushed.

A branch that fails any of these goes back to its author with the reason.

## 2. The pull request

Open or update each pull request from its prepared description with `tools/open-pr.sh` (docs/maintainer-workflow.md),
filling every heading of `.github/pull_request_template.md`. It uses
only GitHub's REST API; `gh pr` commands need GraphQL, which cloud sessions do not have.

- Links to code use the full commit hash (`https://github.com/<owner>/<repo>/blob/<hash>/<path>#L10-L20`). After
  a rebase the hashes change: refresh every such link in the description to the new head.
- Screenshots go to the `pr-assets` branch, never to the code branch:

  ```sh
  sh tools/pr-assets.sh --confirm <branch> shot1.png shot2.png
  ```

  It commits `docs: add screenshots for <branch>` under `pr/<branch>/` and pushes `pr-assets`. Use the image
  links it prints: a changed picture gets a new link, and the old one stays as it was.
- It carries the release-note lines, the checks that were run and **What you did not verify**.

## 3. Rebase only if needed

A branch that is only behind `main` needs no rebase: GitHub builds the squash commit on the newest `main`. Rebase by hand when it conflicts. If the patch
is unchanged, keep its review and local test evidence. A semantic conflict resolution changes code and requires a delta review and the relevant tests.

## 4. Push the rebased branch

Only after a rebase by hand. Prefer `tools/open-pr.sh --confirm --repo <owner>/<repo>` (no other options), which
pushes with the lease check and keeps the description; a plain `git push` to a pull request's branch has been seen
to do nothing in cloud sessions.

```sh
git push --force-with-lease origin <branch>
```

GitHub runs only the T0 check; browser tests run locally. The PR carries the command results from `npm run test:pr`.

## 5. Merge

Run one blocking command. It marks the pull request ready for review, checks that the branch merged with the newest `main`
still type-checks and passes the tests both sides touch (a refusal names the files: merge `main` in, fix, have the fix reviewed), waits for the T0 check on GitHub (about 5 minutes after a
push; a red one stops the merge, and one that GitHub never starts or finishes is given up on), adds the `ready to merge` label once and
waits for the workflow, then prints the test:pr record and either `MERGED` (exit 0) or the refusal (exit 1):

```sh
sh tools/ship-pr.sh <n> --confirm
```

The "Merge when ready" workflow runs `tools/merge-ready-pr.sh`, which checks the review, the test:pr record (its commit or its patch must be the head's), a `Closes #N` (or `Related to #N`)
line for the issue (Dependabot's pull requests excepted) and the commit trailers and agent authors against GitHub and squash-merges the head into `main`. A branch that is
behind `main` needs no rebase; a conflict is refused. It does not check that
the author is the contributor: run the authorship check in step 1 yourself before adding the label. If it refuses, it comments the reason on the pull request and
removes the label: fix that and add the label again. It cannot merge a change to `.github/workflows/`; it
goes into the owner's daily batch (`docs/agent-pull-requests.md`).

A session that may merge can instead run `tools/merge-pr.sh` (docs/maintainer-workflow.md), which ends in a squash merge
pinned to the sha of the branch head, the head on which the local checks passed. Never `gh pr merge`, never the
merge or rebase button.

- Rejected: GitHub refused the squash (conflict or head moved). Do not force anything; fetch and rebase. Do not
  rerun E2E solely because the base moved.
- The squash merge marks the pull request merged.

## 6. Clean up

The remote branch is deleted by the `delete-merged-branch` workflow; do not delete or report it. Remove the local one:

```sh
git worktree remove <path> && git branch -D <branch>
```

## 7. Report

- Pull request, branch and head sha merged.
- The `test:affected` output and result, including any `test:fix` delta run.
- Any flaky test with its first-run lines and anything skipped.
- Anything denied, and what is left for the person to do.
