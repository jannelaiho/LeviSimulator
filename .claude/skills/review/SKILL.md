---
name: review
description: Independently review a code pull request in this repository before it is merged, and post the verdict on the pull request. Use when asked to review a pull request or branch you did not write.
---

# Reviewing a pull request

You are the second pair of eyes. You took no part in writing this change, and your job is to find what is
wrong with it, not to confirm that it is fine. If you wrote any of it, stop and say so: someone else reviews.

## Ground rules

- **Read the code, not the claim.** Form your view from the diff and the surrounding code before you read the
  pull request's summary. Then compare: anything the summary claims that the diff does not do is a finding.
- **Do not fix anything.** No commits, no pushes to the branch. You report; the author fixes.
- **Do not merge.** Your verdict is an input to whoever merges.
- Review the exact commit at the head of the pull request and name it in your verdict. A later push needs a
  new review of what changed.

## Steps

```sh
gh pr view <number> --json headRefOid,files,title
git fetch origin && git diff origin/main...<headRefOid>      # in a worktree of that commit if you need to run it
```

1. **Correctness.** Read every changed line with enough of its surroundings to understand it. Look for wrong
   conditions, state that is never reset, missed cases (touch, low graphics, indoors, riding, driving,
   multiplayer, a player joining late, reconnects), and per-frame work or allocations in hot paths.
2. **The rules in `CLAUDE.md`.** In particular:
   - the wire protocol still works with the previous client and the previous server, and the server validates
     everything a client can send;
   - ids in world data are appended, never renumbered;
   - nothing unfinished is reachable with its flag off, and no other feature's flag is flipped;
   - parody names only, CC0 assets only with their source stated, no secrets, no new costs, no stored voice;
   - no new HUD panels, toasts or Help rows, and a touch route exists for anything reachable by key.
3. **Tests.** Does a test cover the new behaviour? Were tests weakened, deleted or given retries and sleeps
   to pass? Do the tests the summary lists exist, and would they fail without the change?
4. **Run what is cheap:** both type-checks and `npm run test:unit` on that commit. Run an e2e test (the `e2e`
   skill) only when you doubt a specific claim and that test would settle it.
5. **The summary.** Is "Not verified" honest and complete given what you now know? Are screenshots present
   for visible changes? Do the release-note lines match what the change does?

## The verdict

Post one comment on the pull request (`gh pr comment <number> --body-file …`) in this form:

```markdown
## Independent review of <short commit hash>

**Verdict: blocking findings | no blocking findings**

### Blocking
1. `path/file.ts:123`: what is wrong, the input or situation that triggers it, and what happens.

### Non-blocking
- …

### Checked
What you read and ran, and what you did not look at.
```

- **Blocking** means a bug a player or another developer would hit, a broken rule from `CLAUDE.md`, a test
  that does not test what it claims, or a summary that misstates what was verified. Everything else is
  non-blocking.
- Give each finding a concrete trigger. "Might be fragile" is not a finding; leave it out or find the case.
- If you found nothing blocking, say what you checked so the absence means something. Do not pad the list.
