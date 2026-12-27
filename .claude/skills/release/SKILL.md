---
name: release
description: How main goes live by itself after a merge, and how to pause or resume that, go back a version, or publish a release by hand. Each of those requires an explicit request in the current session. Merging a pull request is the integrate skill.
---

# Merging and releasing

Merge ready pull requests without waiting for a separate go-ahead; each merge then goes live by itself. Releasing by hand,
pausing, resuming and going back a version each require an explicit request in this session, and one go-ahead covers one of
them. If anything below fails, stop and report: do not improvise around it.

## Automatic releases

1. After a merge the `Check main` workflow runs T0 on `main`, compiles every art style's shaders and starts the built game in a
   browser (`game/tests/e2e/start-check.mjs`: a new player walks, sees a picture, and goes on after a reload). When it passes it starts the `Release` workflow
   (`.github/workflows/auto-release.yml`) for that commit.
   When a download fails and there is no verdict, it checks the newest `main` again by itself after 1 and then 5 minutes; after the third
   time it files the urgent issue "main was not released". A failed test is never tried again.
2. `tools/auto-release.sh` makes the draft release point at that commit, publishes it, starts the deploy workflow on its tag
   and waits until it is live, then looks at the live page: its scripts and styles arrive, they name the
   right release, the server answers. A page that stays broken counts as a failed deploy. It makes no release when only docs, tools or tests changed since the last one. While releases
   are on, a run also deploys the newest release when it is not the live one.
3. Any failure files one urgent issue, "A release failed", which closes itself after a release that works. A deploy that fails
   twice also pauses automatic releases.

No other end-to-end tests run on the way: each pull request ran its own before the merge.

`R=repos/$(tools/role.sh --print-repo)/actions/workflows` for the commands below; the same buttons are in the Actions tab.

- **Pause:** `gh api -X PUT "$R/auto-release.yml/disable"` ("Disable workflow").
- **Resume:** `gh api -X PUT "$R/auto-release.yml/enable"` ("Enable workflow") once the fix has passed `Check main`, then start it once so that what waited
  goes live (with nothing new on `main`, that is the version you went back from): `gh api -X POST "$R/auto-release.yml/dispatches" -f ref=main`.
  **Follow it until it is live.** On 26 December 2026 the run started two seconds after the enabling stayed `queued` without any job; a
  second start of the same command went through and was live in just over a minute. Start it again when no job shows after a minute.
- **Go back a version:** `gh api -X POST "$R/rollback.yml/dispatches" -f ref=main -f 'inputs[version]=v1.0.49'` ("Go back a
  version"). It pauses first. Name the last good version: without one it takes the version before the live one, which may
  have the fault too when releases follow each other fast. Players' data is not rolled back; an older
  game and server run with newer saves and tables as long as changes to both only add. Cloudflare refuses a version from
  before a Durable Object migration, so the workflow says that at once and changes nothing. Allow two to three minutes; tried for real on 26 December 2026, the older version was live in one.

## Merging a pull request

Merging is the `integrate` skill: it checks the PR-local gates, squash-merges
the pull request into `main` immediately. Follow it.

- Every pull request lands as one squash commit titled `<pull request title> (#N)`, with no body or trailers. Merge
  only through the label or `tools/merge-pr.sh`, never the merge or rebase button or `gh pr merge`.
- Merging deploys the preview (`main-levi-simulator.rotsi.workers.dev`) at once and production after `Check main` passes.

## Publishing a release by hand

Only while automatic releases are paused, or when the owner asks for a checked release.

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
added automatically. The owner enables **Settings → Releases → Enable release immutability** once; it makes GitHub reject tag
movement if a draft is published concurrently with an update. Do not change it, only check it is on. The script runs checks but never publishes. After the merge's draft
update workflow succeeds, click **Publish release** in GitHub; that triggers the deploy workflow.

### Before

1. `main` contains what is meant to ship and nothing unfinished that is not behind a flag. List the commits
   since the last published release:

   ```sh
   last_tag=$(gh api 'repos/{owner}/{repo}/releases?per_page=100' \
     --jq '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name')
   git log --oneline "$last_tag"..origin/main
   ```
2. The checks in `CLAUDE.md` have been run on that commit, once. Run
   T0 yourself on the exact
   release commit, in a worktree of it: `npm run check`, both type-checks, `npm run build` and
   `npm run test:unit`. Then run the e2e tests that `npm run test:affected -- <last release tag>` picks (the
   `e2e` skill); they must pass. It picks the affected tests since the last release plus the smoke set; turning on a
   flag adds that feature's own tests. A release that turns on flagged features gets those tests, the affected
   tests since the last tag and the smoke set, not the full suite. The full suite runs only
   when the owner asks for it. When it prints `FULL`,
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
the draft in GitHub (**Publish release**). Publishing triggers the deploy workflow. Watch that run, not an earlier one:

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

The suite holds back every write its pages send to `/api/` over HTTP when the address is not local (saves, scores, counts), and
`/tmp/levi-live/sanity.log` ends with what it held back. The test player still counts as online through the room's socket. Run no
other test against the live game: one that checks saving fails there.

Then tell the person, in this order: the version and that it is live; the result of the deploy and the two
live checks; what shipped, grouped as in the notes; what was not verified; and any step they must do
themselves (for example a secret to set).

### If the release is bad

Do not delete the release or the tag, and do not force anything. Report what is wrong. On the person's word, go back a
version (above). Then fix `main` or revert the offending change there, and resume automatic releases.

## Never

- Never run `wrangler deploy` by hand; the workflow deploys.
- Never read or print the production secrets, and never set one. A secret the release needs is set by the owner.
- Never release from a branch other than `main` or from an unpushed commit.
