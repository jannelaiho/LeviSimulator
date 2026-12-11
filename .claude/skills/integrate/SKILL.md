---
name: integrate
description: Fast-forward one reviewed pull request into main after its local checks, review and E2E gate pass.
---

# Merging a reviewed pull request

Merge ready pull requests without waiting for a separate go-ahead. If anything below fails, stop and report;
do not improvise around it.

- A tool call that is denied is never retried, in another form or by another route. Report it and wait.
- `main` moves only by fast-forward: through the `ready to merge` label and its workflow (step 5), or, where
  the session may push `main`, by the main session itself.
- The squash and merge buttons rewrite the author and committer, so never use them and never `gh pr merge`.
  Never force-push `main`. Merging does not deploy; only a release does (the `release` skill).

All commands run in a worktree of the branch, from `game/` where they name `npm` or `npx`.

## 1. Check the branch

Merge only when all of these hold:

1. **An independent review is posted** for the head commit, with the verdict **no blocking findings** (the
   `review` skill). A new head caused only by commit metadata or ancestry changing, including a base-only
   rebase with the same patch, keeps the existing review; verify that the patch is unchanged and do not launch
   another reviewer. Any actual patch change needs a delta review. A pull request made only of documents and
   agent rules (`*.md`, `.claude/skills/`, `docs/`) needs none.
   A blocking finding must have a follow-up review of its fix; unrelated non-blocking findings do not hold
   the merge unless the owner asked for them to be fixed.
2. **Authorship:**

   ```sh
   git log --format='%ae %ce' origin/main..HEAD | sort -u        # only the contributor's own address; never an agent's such as noreply@anthropic.com
   git log --format=%B origin/main..HEAD | grep -ciE "co-authored|generated with"    # 0
   ```

3. **Evidence:** the pull request has one passing `npm run test:pr` run for the code. A blocking-review
   fix uses `npm run test:fix -- <reviewed-commit>`, which reruns T0 and does not repeat smoke.
4. **The tree is clean:** `git status --short` prints nothing, and the branch is pushed.

A branch that fails any of these goes back to its author with the reason.

## 2. The pull request

Open or update each pull request from its prepared description with `tools/open-pr.sh` or
`tools/update-pr.sh` (CONTRIBUTING.md), filling every heading of `.github/pull_request_template.md`. Both use
only GitHub's REST API; `gh pr` commands need GraphQL, which cloud sessions do not have.

- Links to code use the full commit hash (`https://github.com/<owner>/<repo>/blob/<hash>/<path>#L10-L20`). After
  a rebase the hashes change: refresh every such link in the description to the new head.
- Screenshots go to the `pr-assets` branch, never to the code branch:

  ```sh
  sh tools/pr-assets.sh --confirm <branch> shot1.png shot2.png
  ```

  It commits `docs: add screenshots for <branch>` under `pr/<branch>/` and pushes `pr-assets`. Link each as
  `https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<file>?raw=true`.
- It carries the release-note lines, the checks that were run and **What you did not verify**.

## 3. Rebase only if needed

A branch that is only behind `main` needs no rebase from you: the merge rebases it onto `main` itself when
that applies cleanly and leaves the patch unchanged (step 5). Rebase by hand when it conflicts. If the patch
is unchanged, keep its review and local test evidence. A semantic conflict resolution changes code and requires a delta review and the relevant tests.

## 4. Push the rebased branch

Only after a rebase by hand:

```sh
git push --force-with-lease origin <branch>
```

There is no hosted CI run. The PR carries the command results from `npm run test:pr`.

## 5. Merge

Tick the `npm run test:pr` box in the description, mark the pull request ready for review if it is a draft
(`gh api -X POST repos/<owner>/<repo>/pulls/<n>/ccr/ready_for_review` in a cloud session), then add the label:

```sh
gh api repos/<owner>/<repo>/issues/<n>/labels -f 'labels[]=ready to merge'
```

The "Merge when ready" workflow runs `tools/merge-ready-pr.sh`, which checks the review, the ticked box, a `Closes #N` (or `Related to #N`)
line for the issue (Dependabot's pull requests excepted) and the commit trailers and agent authors against GitHub and fast-forwards `main` to the head. If the branch is
behind `main`, it first rebases it, keeping each commit's author and the head's committer, checks that the
patch is unchanged and pushes the rebased branch; a conflict or a changed patch is refused. It does not check that
the author is the contributor: run the authorship check in step 1 yourself before adding the label. If it refuses, it comments the reason on the pull request and
removes the label: fix that and add the label again. It cannot merge a change to `.github/workflows/`; tell
the owner, who merges it with `tools/merge-pr.sh`.

A session that may push `main` can instead run `tools/merge-pr.sh` (CONTRIBUTING.md), which ends in

```sh
git push origin <full sha of the branch head>:main
```

- The sha is the head on which the local checks passed. Never `gh pr merge`, never a squash or merge button.
- Rejected: `main` moved. Do not force anything; fetch and rebase. Do not rerun E2E solely
  because the base moved.
- The fast-forward marks the pull request merged.

## 6. Clean up

```sh
git push origin --delete <branch>
git worktree remove <path> && git branch -D <branch>
```

## 7. Report

- Pull request, branch and head sha merged.
- The `test:affected` output and result, including any `test:fix` delta run.
- Any flaky test with its first-run lines and anything skipped.
- Anything denied, and what is left for the person to do.
