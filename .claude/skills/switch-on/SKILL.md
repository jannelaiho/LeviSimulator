---
name: switch-on
description: Prepare a feature that sits behind an off flag to ship, and end its branch with the commit that flips the flag. Use when a finished feature behind an `…_ENABLED` flag in game/src/flags.ts is to be turned on.
---

# Turning a flagged feature on

A finished feature ships switched on. This is the checklist for the branch that does it. The flip is a commit
that changes only `game/src/flags.ts`. If something concrete makes the feature unfit, stop before the
flip and say what is missing.

All commands run from `game/` in a worktree of the branch.

## 1. Build with the flag on, for your build only

```sh
VITE_FLAGS=<name> npx vite build --outDir <your own directory>      # <name>: the constant without _ENABLED, lower case
```

On the dev server, `?flags=<name>` does the same. Do not edit `src/flags.ts` until the flip commit. The local
Worker keeps the defaults, so the server half of `join`, `achievements`, `daily` and `voice` is not covered by
an override build; say so when it matters.

## 2. Play it end to end

On desktop and on a touch profile (`--phone` in the `look` skill, or the iPhone profile the touch tests use).
Features rot while unused: fix what broke (a renamed handle, a moved key, a changed layout) in commits before
the flip.

## 3. Check it against what merged since it was written

Read the diff of `main` since the feature's branch started and check each of these that applies:

- seats and the sitting rules;
- taken ground and the order things are placed in;
- the tabbed wheel and the choice wheel (one key per slot, a touch route for each);
- interaction zones and marks;
- the maps (minimap and big map);
- characters appear and disappear only out of sight (`unseen()`);
- ids are stable: appended, never renumbered;
- old and new clients in one room, when layouts or ids change;
- the wire protocol is untouched, or changed only by capability bits and optional trailing fields.

## 4. Measure the cost, flag off and on

On normal and low graphics, at the same camera places, with the `look` skill's `--perf`: triangles, draw calls,
texture count and memory, the median and p90 frame time, and the worst frame on entry. Give low graphics a real
reduction wherever the feature costs there.

A feature that only changes rendering also proves it touches nothing else: the diff of `game/src/sim`,
`game/src/net` and `game/worker` is empty, and `heightAt` returns identical heights flag off and on.

## 5. Tests

- The feature's own unit and e2e tests no longer skip (`SKIP … _ENABLED is off` is not coverage).
- The feature's tests carry a `// flag: <name>` header line (see `tests/e2e/jobs.mjs`), and so do the tests of
  what it could disturb.
- A test that used this flag as its "off" example gets another flag.
- Run the feature's own e2e tests once, built with the flag on. The affected tests and the smoke set run once
  for the pull request with `npm run test:pr`, not here.

## 6. Screenshots

Before and after, flag off and on, on normal graphics and on low graphics, from the same camera places (the
`look` skill). Put them on `pr-assets` with `sh tools/pr-assets.sh --confirm <branch> <files…>`.

## 7. The flip

`feat: turn on <the feature>`, changing only `game/src/flags.ts`. Make it after the review if you like: `merge-pr.sh`
keeps the review when the flip (one flag your reviewed change mentions) is the only change since it and no rebase came between, but `test:pr` must still pass on the final head. A review
fix that comes after the flip stays where it is; the squash merge hides the order, so never force-push to reorder. Check:

```sh
git diff --stat HEAD~1       # one file
```

## 8. The pull request says

- What it costs: the numbers from step 4, off and on, normal and low.
- **What you did not verify:** devices not tried, multiplayer cases, the server half of a flag.
- Release-note lines under **Features**, **Fixes**, **Technical improvements** or **Known issues**.
- If the flag stays off: what concretely is missing.

## 9. After the merge: file the flag's removal

A flag that ships on is a kill switch only until the feature has proved itself, so it must not stay. Once the
flip merges, file a Task with low priority (`tools/create_issue.sh`), unassigned: "Delete `<NAME>_ENABLED` and its
off-path". Whoever picks it up deletes the flag, every branch that only ran with it off, any test that patched
or skipped on it, the `// flag:` lines naming it in the test headers, and its `PREVIEW_FLAGS` entry, once the
feature has been live for a day in a release with no reason to switch it off.
