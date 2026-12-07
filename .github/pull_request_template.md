## What changed

<!-- Plain language a player would understand. One change per pull request. -->
<!-- Every pull request must reference its issue. The PR helper adds this reference above the template. -->

## Screenshots

<!-- For anything visible: before and after. Images live on the pr-assets branch, not in this branch. Write "Nothing visible" otherwise. -->

## Checks

- [ ] `npx tsc --noEmit -p .` and `npx tsc -p worker --noEmit`
- [ ] `npm run build`
- [ ] `npm run test:unit`
- [ ] End-to-end tests for what was touched, plus the smoke set (list them and their results below)

<!-- Which e2e tests ran, pass and fail counts, and any that skipped. -->

## Review

<!-- Code changes: an independent review is posted as a comment before merging. Documentation only: write "Exempt". -->
<!-- Write "Full PR" for the first review, or "Delta from <reviewed full SHA>" for a follow-up. -->

## Not verified

<!-- Paths checked by type-check only, devices not tried, multiplayer cases not run. Write "Nothing" only if that is true. -->

## Release notes

<!-- One line per player-visible change under the heading it belongs to. Delete empty headings. Write "None" for internal changes. -->
<!-- This section and screenshots above are copied into the next draft release automatically; no release-note edits are needed after merging. -->

**Features**

**Fixes**

**Technical improvements**

**Known issues**
