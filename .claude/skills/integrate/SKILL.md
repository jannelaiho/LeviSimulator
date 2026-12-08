---
name: integrate
description: Fast-forward one reviewed pull request into main after its PR-local CI, review and E2E gates pass.
---

# Merging a reviewed pull request

Merge ready pull requests without waiting for a separate go-ahead. If anything below fails, stop and report;
do not improvise around it.

- A tool call that is denied is never retried, in another form or by another route. Report it and wait.
- The push to `main` is made only by the main session.
- The squash and merge buttons rewrite the author and committer, so never use them and never `gh pr merge`.
  Never force-push `main`. Merging does not deploy; only a release does (the `release` skill).

All commands run in a worktree of the branch, from `game/` where they name `npm` or `npx`.

## 1. Check the branch

Merge only when all of these hold:

1. **An independent review is posted** for the head commit, with the verdict **no blocking findings** (the
   `review` skill). A new head caused only by commit metadata or ancestry changing, including a base-only
   rebase with the same patch, keeps the existing review; verify that the patch is unchanged and do not launch
   another reviewer. Any actual patch change needs a delta review. A pull request made only of documents and
   agent rules (`*.md`, `.claude/`, `docs/`) needs none.
   A blocking finding must have a follow-up review of its fix; unrelated non-blocking findings do not hold
   the merge unless the owner asked for them to be fixed.
2. **Authorship:**

   ```sh
   git log --format='%ae %ce' origin/main..HEAD | sort -u        # only the contributor's own noreply address
   git log --format=%B origin/main..HEAD | grep -ciE "co-authored|generated with"    # 0
   ```

3. **Evidence:** CI is green, and the pull request has one passing T1 run for the code. A blocking-review
   fix uses only `npm run test:fix -- <reviewed-commit>`; it does not repeat smoke.
4. **The tree is clean:** `git status --short` prints nothing, and the branch is pushed.

A branch that fails any of these goes back to its author with the reason.

## 2. The pull request

Open or update each pull request from its prepared description with `gh pr create` or `gh pr edit`, filling
every heading of `.github/pull_request_template.md`.

- Links to code use the full commit hash (`https://github.com/<owner>/<repo>/blob/<hash>/<path>#L10-L20`). After
  a rebase the hashes change: refresh every such link in the description to the new head.
- Screenshots go to the `pr-assets` branch, never to the code branch:

  ```sh
  sh tools/pr-assets.sh <branch> shot1.png shot2.png
  ```

  It commits `docs: add screenshots for <branch>` under `pr/<branch>/` and pushes `pr-assets`. Link each as
  `https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<file>?raw=true`.
- It carries the release-note lines, the checks that were run and **What you did not verify**.

## 3. Rebase only if needed

Fetch and rebase the pull request onto `origin/main`. If the patch is unchanged, keep its review and T1
evidence and wait for CI again. A semantic conflict resolution changes code and requires a delta review and
the relevant tests.

## 4. Push and wait for CI

```sh
git push --force-with-lease origin <branch>
gh pr checks <number> --watch                        # CI on that exact head
```

Documents-only pull requests start no CI run: `gh pr checks` reports no checks. Check that the diff really is
only such files and go on.

## 5. Merge

```sh
git push origin <full sha of the branch head>:main
```

- The sha is the head that CI went green on. Never `gh pr merge`, never a squash or merge button.
- Rejected: `main` moved. Do not force anything; fetch, rebase and wait for CI again. Do not rerun E2E solely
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
