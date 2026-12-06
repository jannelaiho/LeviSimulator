---
name: integrate
description: Merge one or more reviewed pull requests into main as a batch, by fast-forward, after one combined test run. Use only when asked to merge reviewed pull requests, in the session that asks.
---

# Merging reviewed branches in a batch

Merging is outward-facing: do it only when the person you are working for asks for it in this session. One
go-ahead covers the branches named in it. If anything below fails, stop and report; do not improvise around it.

- A tool call that is denied is never retried, in another form or by another route. Report it and wait.
- The push to `main` is made only by the main session, as its own command (step 6). A subagent prepares the
  stack and the evidence and stops before it.
- The squash and merge buttons rewrite the author and committer, so never use them and never `gh pr merge`.
  Never force-push `main`. Merging does not deploy; only a release does (the `release` skill).

All commands run in a worktree of the branch, from `game/` where they name `npm` or `npx`.

## 1. Check each branch

A branch joins the batch only when all of these hold:

1. **An independent review is posted** for the head commit, with the verdict **no blocking findings** (the
   `review` skill). A rebase that changed nothing but the base needs no new review; any other change does. A
   pull request made only of documents and agent rules (`*.md`, `.claude/`, `docs/`) needs none.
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

```sh
git fetch origin
git rebase origin/main                      # the first branch, in its worktree
git rebase <previous branch>                # each next one
```

Conflicts:

- In `game/tests/e2e/covers.json`, `game/tests/e2e/run.sh` and `game/src/flags.ts`, keep both sides.
- In any other file: `git rebase --abort`, leave that branch out of the batch and hand it back to its author.

After each rebase, in `game/`:

```sh
npx tsc --noEmit -p . && npx tsc -p worker --noEmit
npm run test:unit
```

## 4. One combined end-to-end run

On the top of the stack, once (the `e2e` skill has the detail):

```sh
cd game
npx vite build --outDir <your own directory>        # a frozen build
npx wrangler dev --port <free port> --ip 127.0.0.1 --persist-to <fresh directory> --var FEED_DEBUG:1 &
npm run test:affected                                # versus origin/main; ends with ONLY=, FULL or NONE
ONLY="<value>" sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:<port> 3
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
