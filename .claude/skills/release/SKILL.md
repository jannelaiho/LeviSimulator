---
name: release
description: Merge a finished pull request into main, or publish a release of main to production. Publishing requires an explicit request in the current session.
---

# Merging and releasing

Merge ready pull requests without waiting for a separate go-ahead. Publishing a release requires an explicit
request in this session; one go-ahead covers one release. If anything below fails, stop and report: do not
improvise around it.

## Merging a pull request

Merging is the `integrate` skill: it rebases the reviewed branches together, runs the batch checks once and
fast-forwards `main`. Follow it.

- The squash and merge buttons rewrite the commit's author and committer with the account's primary email. Do
  not use them, and do not use `gh pr merge`. Branches land by fast-forward so the commits are exactly as written.
- Merging does not deploy. Only publishing a release does.

## Publishing a release

Every push to `main` creates or updates the next semantic-version draft release. The first draft uses the version
from `game/package.json`; later patches increment the highest published `vMAJOR.MINOR.PATCH` tag. To select a
minor or major version, update `game/package.json` to a version higher than the latest published release. If a
draft is still unpublished, the workflow moves its tag to the new `main` commit and compiles the merged PRs'
**Release notes** and **Screenshots** sections. Images linked from `pr-assets` are included automatically. GitHub
may not create a tag ref for a draft until it is published; the workflow checks the draft by release ID and creates
a missing tag without force before later retargeting it with a lease. PR authors provide the notes and screenshots
before merging; no one edits the release notes after the draft is created.

Use `sh tools/release.sh` for the local preflight. It runs T0 and the affected e2e selection
on a worktree of `origin/main`, and always runs the smoke set when no tests are selected. If `test:affected` prints
`FULL`, choose the tests covering the changed files and pass them with `--e2e-selection <regex>`; the smoke set is
added automatically. Enable **Settings → Releases → Enable release immutability** before the first release; this
is what makes GitHub reject tag movement if a draft is published concurrently with an update. The setting applies
to releases published after it is enabled. The script runs checks but never publishes. After the merge's draft
update workflow succeeds, click **Publish release** in GitHub; that triggers the deploy workflow.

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
3. Each PR supplies its release-note lines under these headings, leaving out any that are empty:

   ```markdown
   ## Features
   ## Fixes
   ## Technical improvements
   ## Known issues
   ```

   The workflow combines these lines automatically and links each one to the PR's associated issues. Known
   issues should include what was found and not fixed, and what was not tested on real devices.

   Put screenshots in the PR's **Screenshots** section using the `pr-assets` branch. The workflow includes
   those images in the draft automatically.

### Publish

The main-branch workflow has already created or updated a draft tag `vMAJOR.MINOR.PATCH` with the PR notes and
screenshots for the latest main commit. After the preflight passes and the draft update workflow succeeds, publish
the draft in GitHub:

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
with the next semantic version.

## Never

- Never run `wrangler deploy` by hand; the workflow deploys.
- Never read or print the production secrets, and never set one. A secret the release needs is set by the owner.
- Never release from a branch other than `main` or from an unpushed commit.
