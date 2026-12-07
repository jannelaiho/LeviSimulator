---
name: release
description: Merge a finished pull request into main, or publish a release of main to production. Use only when the person you are working for asks for that merge or release in the current session.
---

# Merging and releasing

Both actions are outward-facing. Do them only on an explicit request in this session; one go-ahead covers one
merge or one release. If anything below fails, stop and report: do not improvise around it.

## Merging a pull request

Merging is the `integrate` skill: it rebases the reviewed branches together, runs the batch checks once and
fast-forwards `main`. Follow it.

- The squash and merge buttons rewrite the commit's author and committer with the account's primary email. Do
  not use them, and do not use `gh pr merge`. Branches land by fast-forward so the commits are exactly as written.
- Merging does not deploy. Only publishing a release does.

## Publishing a release

Every push to `main` creates or updates the next draft release. If a draft is still unpublished, the workflow
moves its tag to the new `main` commit and regenerates GitHub's release notes from the latest published
release. Review and edit the draft notes before publishing; the generated notes are a starting point, not a
replacement for the release notes and screenshot checklist below.

Use `sh tools/release.sh` for the local preflight. It runs T0 and the affected e2e selection
on a worktree of `origin/main`, and always runs the smoke set when no tests are selected. If `test:affected` prints
`FULL`, choose the tests covering the changed files and pass them with `--e2e-selection <regex>`; the smoke set is
added automatically. Enable **Settings → Releases → Enable release immutability** before the first release; this
is what makes GitHub reject tag movement if a draft is published concurrently with an update. The setting applies
to releases published after it is enabled. The script runs checks but never publishes. After the merge's draft
update workflow succeeds, review the notes and click **Publish release** in GitHub; that triggers the deploy workflow.

### Before

1. `main` contains what is meant to ship and nothing unfinished that is not behind a flag. List the commits
   since the last published release:

   ```sh
   last_tag=$(gh api 'repos/jannelaiho/LeviSimulator/releases?per_page=100' \
     --jq '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name')
   git log --oneline "$last_tag"..origin/main
   ```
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
3. Use the draft's generated notes as a starting point, then write the final notes to a file. One line per
   player-visible change, in plain language, no file names, under these headings in this order, leaving out
   any that are empty:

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

The main-branch workflow has already created or updated a draft tag `vYYYY.MM.DD.N` for the latest main
commit. After the preflight passes and the draft update workflow succeeds, review the notes and publish the draft in
GitHub:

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
