## What changed

<!-- Plain language a player would understand. One change per pull request. -->
<!-- Every pull request must reference its issue. The PR helper adds this reference above the template. -->

## Screenshots

<!-- For anything visible: before and after. Images live on the pr-assets branch, not in this branch. A change to looks: both sheets of game/tests/e2e/look-pairs.mjs. Write "Nothing visible" otherwise. -->

## Checks

`npm run test:pr`, run after the review was clean: <!-- its result and selected E2E tests. On a passing run it comments a "test:pr record" on this pull request, which is what the merge checks. -->

<!-- A test that failed in the pool and passed on the runner's one rerun: add a line "Passed on retry: <test> (<failing check>; issue #N)" (test:pr prints it). -->
<!-- Which e2e tests ran, pass and fail counts, and any that skipped. -->
<!-- Documentation only (Markdown, docs/, .claude/skills): write "Documentation only" here; the merge needs no checks. -->
<!-- Code changed by a blocking review fix uses `npm run test:fix -- REVIEWED_SHA`, not a full smoke rerun. -->

## Review

<!-- Code changes: an independent review is posted as a comment before merging. Only Markdown, docs/ or .claude/skills/ files: write "Exempt". Test-only and tool-only changes are code and get a review. -->
<!-- Write "Full PR" for the first review, or "Delta from <reviewed full SHA>" for a follow-up. -->

## Merge readiness

- [ ] Local checks, independent review and the recorded E2E evidence cover the same code

## Not verified

<!-- One bullet per item a person should try by hand: devices not tried, inputs, multiplayer cases, paths checked by type-check only. They become the release playtest checklist (tools/playtest-list.sh). Write "Nothing" only if that is true. A known fault is not "not verified": fix it here if this change causes it; an older or large one, or a left-out part, gets an issue, linked here (under Known issues if a player would notice). -->

## Workflow notes

<!-- Friction you hit in the repo's tools, docs or agent rules, each with a suggested fix. Write "Nothing" if there was none. A weekly sweep (tools/workflow-notes.sh) files an issue for each concrete note. -->

## Release notes

<!-- One line per player-visible change under the heading it belongs to. Delete empty headings. Write "None" for internal changes. -->
<!-- This section and screenshots above are copied into the next draft release automatically; no release-note edits are needed after merging. -->

**Features**

**Fixes**

**Technical improvements**

**Known issues**
