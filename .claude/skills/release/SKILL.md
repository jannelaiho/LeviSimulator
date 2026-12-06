---
name: release
description: Merge a finished pull request into main, or publish a release of main to production. Use only when the person you are working for asks for that merge or release in the current session.
---

# Merging and releasing

Both actions are outward-facing. Do them only on an explicit request in this session; one go-ahead covers one
merge or one release. If anything below fails, stop and report: do not improvise around it.

## Merging a pull request

The squash and merge buttons rewrite the commit's author and committer with the account's primary email. Do
not use them, and do not use `gh pr merge`. Merge by fast-forward so the commits land exactly as written.

```sh
git fetch origin
git rebase origin/main                       # on the pull request's branch, in its worktree
# type-check again if the rebase changed anything; no e2e here, the batch run below covers it
git push --force-with-lease origin <branch>
gh pr checks <number> --watch                # wait for CI on the rebased commit
git log --format='%ae %ce %s' origin/main..HEAD    # every line: the contributor's own address, no AI attribution
git push origin <branch>:main                # fast-forward; GitHub marks the pull request merged
git push origin --delete <branch>
git worktree remove <path> && git branch -D <branch>
```

- CI must be green on the exact commit you push to `main`. A pull request made only of documents and agent
  rules (`*.md`, `.claude/`, `docs/`) starts no CI run: `gh pr checks` reports no checks, and that is expected.
  Check that the diff really is only such files, then merge it without waiting.
- A pull request that changes code needs an independent review (a pull request review whose summary says
  **no blocking findings**) for the commit being merged (the `review` skill). A rebase that changed nothing but the base does not need a new
  one; any other change after the review does. You do not review your own change.
- If the push is rejected, `main` moved: rebase again and wait for CI again. Never force-push `main`.
- Batches: merge reviewed branches (one, or two or three stacked together on `main`'s tip) together. Rebase them
  together, then run `npm run test:affected` and its `ONLY=` value (the affected tests plus the smoke set) once
  on the combined head, before the fast-forward (the `e2e` skill). If the batch run fails, rerun the failing test
  alone on each branch's own head to find the branch; that branch leaves the batch.
- Merging does not deploy. Only publishing a release does.

## Publishing a release

### Before

1. `main` contains what is meant to ship and nothing unfinished that is not behind a flag. List the commits
   since the last release: `git log --oneline $(gh release view --json tagName -q .tagName)..origin/main`.
2. The checks in `CLAUDE.md` have been run on that commit, once. CI does not run on `main`, and its head may
   be a documents-only merge or a Dependabot squash commit that nothing built, so run T0 yourself on the exact
   release commit, in a worktree of it: `npm run check`, both type-checks, `npm run build` and
   `npm run test:unit`. Then run the e2e tests that `npm run test:affected -- <last release tag>` picks (the
   `e2e` skill); they must pass. It picks the affected tests since the last release plus the smoke set; turning on a
   flag adds that feature's own tests. A release that turns on flagged features gets those tests, the affected
   tests since the last tag and the smoke set, not the full suite. The full suite is not run for a release, not
   daily and not for the first release of the day; it runs only when the owner asks for it. When it prints `FULL`,
   run the tests whose files changed plus the smoke set. A test that failed in the
   pool and passed when the runner ran it again alone is listed as `flaky:`: tell the person, with its first
   run's output (`<test>.try1.log`), and do not run it again.
3. Write the notes to a file. One line per player-visible change, in plain language, no file names, under
   these headings in this order, leaving out any that are empty:

   ```markdown
   ## Features
   ## Fixes
   ## Technical improvements
   ## Known issues
   ```

   Known issues are honest: include what was found and not fixed, and what was not tested on real devices.

   Show the visible changes. Under a feature or fix that changed what a player sees, put one screenshot, or
   a before and after pair for a changed look, directly below its line. Use the images the pull requests
   already put on the `pr-assets` branch, with the same link form
   (`https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<file>?raw=true`); take a new one only when
   none of them shows the change well. A few good images, not every one: at most one per line, and none for
   changes with nothing to see. Give each a short alt text that says what it shows.

### Publish

The tag is `vYYYY.MM.DD.N`: today's date and the next free number for the day, starting at 1.

```sh
SHA=$(git rev-parse origin/main)             # the full 40-character hash; a short one is rejected
gh release create vYYYY.MM.DD.N --target "$SHA" --title vYYYY.MM.DD.N --notes-file notes.md
```

Publishing triggers the deploy workflow. Watch that run, not an earlier one:

```sh
sleep 10
gh run list --event release --limit 1 --json databaseId,headSha,status
gh run watch <databaseId> --exit-status
```

Check that `headSha` is the commit you released before trusting the result.

### After

```sh
cd game
node tests/headers.mjs https://levi-simulator.rotsi.workers.dev
ONLY=sanity E2E_OUT=/tmp/levi-live npm run test:e2e -- https://levi-simulator.rotsi.workers.dev 2
```

Then tell the person, in this order: the version and that it is live; the result of the deploy and the two
live checks; what shipped, grouped as in the notes; what was not verified; and any step they must do
themselves (for example a secret to set).

### If the release is bad

Do not delete the release or the tag, and do not force anything. Report what is wrong. The remedy, on the
person's word, is a new release: either a fix on `main`, or a revert commit of the offending change, released
with the next number.

## Never

- Never run `wrangler deploy` by hand; the workflow deploys.
- Never read or print the production secrets, and never set one. A secret the release needs is set by the owner.
- Never release from a branch other than `main` or from an unpushed commit.
