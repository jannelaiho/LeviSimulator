---
name: integrate
description: Merge one or more reviewed pull requests into main as a batch, by fast-forward, after one combined test run. Use when reviewed pull requests are ready to merge.
---

# Merging reviewed branches in a batch

Merge ready pull requests without waiting for a separate go-ahead. If anything below fails, stop and report;
do not improvise around it.

- A tool call that is denied is never retried, in another form or by another route. Report it and wait.
- The push to `main` is made only by the main session, as its own command (step 6). A subagent prepares the
  stack and the evidence and stops before it.
- The squash and merge buttons rewrite the author and committer, so never use them and never `gh pr merge`.
  Never force-push `main`. Merging does not deploy; only a release does (the `release` skill).

All commands run in a worktree of the branch, from `game/` where they name `npm` or `npx`.

## 1. Check each branch

A branch joins the batch only when all of these hold:

1. **An independent review is posted** for the head commit, with the verdict **no blocking findings** (the
   `review` skill). A new head caused only by commit metadata or ancestry changing, including a base-only
   rebase with the same patch, keeps the existing review; verify that the patch is unchanged and do not launch
   another reviewer. Any actual patch change needs a delta review. A pull request made only of documents and
   agent rules (`*.md`, `.claude/`, `docs/`) needs none.
2. **Authorship:**

   ```sh
   git log --format='%ae %ce' origin/main..HEAD | sort -u        # only the contributor's own noreply address
   git log --format=%B origin/main..HEAD | grep -ciE "co-authored|generated with"    # 0
   ```

3. **The tree is clean:** `git status --short` prints nothing, and the branch is pushed.

A branch that fails any of these stays out and goes back to its author with the reason.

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

## 3. Stack the batch

Stack the approved branches on `main`'s tip: the first onto `origin/main`, each next onto the previous head.
Use the helper so the order and stop-on-conflict behavior cannot drift between batches:

```sh
tools/prepare-merge-batch.sh --repo jannelaiho/LeviSimulator --confirm \
  PR1:/path/to/worktree-1 PR2:/path/to/worktree-2
```

Conflicts:

- Leave the branch out of the batch and hand it back to its author. Do not solve feature conflicts during
  integration; the author can preserve intent and request a delta review.

The helper aborts a conflicting rebase itself. Do not continue a batch that needed semantic conflict resolution;
that branch needs its author's fix and a delta review.

Run T0 once on the combined head, from the batch's top worktree:

```sh
tools/check.sh
```

## 4. One combined end-to-end run

On the top of the stack, once (the `e2e` skill has the detail):

```sh
tools/run-e2e.sh --affected
```

- The server serves `dist` of the checkout it starts in, so start it in the worktree of the stack's top.
- `ONLY=` is the affected tests plus the smoke set. On `FULL`, run the tests whose files changed plus the smoke
  set, and say in each pull request that the full suite was not run. Never run the full suite unless the owner asked.
- **Flaky** (failed in the pool, passed alone): report it with its first run's lines from `<test>.try1.log`. It
  does not block the batch and is not run again.
- **`SUITE FAILED`:** rerun the failing test alone, once, on each branch's own head to find the branch. That
  branch leaves the batch. The others are restacked and checked as in step 3.
- Stop the `wrangler dev` you started by its process id, and leave no browser running.

## 5. Push the branches and wait for CI

```sh
git push --force-with-lease origin <branch>          # each branch, at its stacked head
gh pr checks <number> --watch                        # CI on that exact head
```

Documents-only pull requests start no CI run: `gh pr checks` reports no checks. Check that the diff really is
only such files and go on.

## 6. Merge

Each branch is its own command, in stack order, and only the main session makes them:

```sh
git push origin <full sha of the branch head>:main
```

- The sha is the head that CI went green on. Never `gh pr merge`, never a squash or merge button.
- Rejected: `main` moved. Do not force anything; fetch and restack from step 3, and wait for CI again.
  If the batch e2e run already passed, do not rerun it solely because the base moved; rerun it only when the
  branch or batch changed after the run.
- Each fast-forward marks its pull request merged by itself.

## 7. Clean up

```sh
git push origin --delete <branch>
git worktree remove <path> && git branch -D <branch>
```

## 8. Report

- The batch in order: pull request, branch, head sha merged.
- Branches left out and why, handed back to whom.
- The `test:affected` output and the `ONLY=` value, the counts, each flaky test with its first-run lines, and
  what was skipped.
- Anything denied, and what is left for the person to do.
