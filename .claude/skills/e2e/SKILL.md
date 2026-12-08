---
name: e2e
description: Run the game's end-to-end browser tests for a change (the feature's own tests while in review; the affected tests plus the smoke set once per batch, picked by npm run test:affected), or diagnose a failing one. Use while a branch is in review, before merging a batch, for a release candidate, when asked to test a branch, or when an e2e test fails.
---

# Running the end-to-end tests

The tests are Playwright scripts that play the built game against a local Worker. They are heavy: each one is
a browser running a WebGL game. Run the few that matter, once per stage.

Manual commands run from `game/` in the checkout or worktree of the branch under test. Invoke the standard
helper from the repository root.

For standard runs, use the repository-root helper: `tools/run-e2e.sh --tests '<feature-test-regex>'` for T1, or
`tools/run-e2e.sh --affected` for a batch. For a release selection, add `--base <last-tag>`; if it prints `FULL`,
pass `--full-selection <tests-for-changed-files>`. The helper type-checks and builds, starts an isolated Worker,
runs the header check and sends browsers through the gate. The manual steps below are for feature-flag overrides,
custom setups and diagnosis.

## 1. Decide what to run

```sh
npm run test:affected                # a branch: against origin/main
npm run test:affected -- <last tag>  # a release candidate: gh release view --json tagName -q .tagName
```

It lists each test with the files that chose it and ends with `ONLY="…"` (the affected tests plus the smoke
set: `sanity`, `ios`, `touch`, `feed`, `social`), `FULL` or `NONE`. Run exactly that.

- **While a branch is in review (T1):** the author runs only the e2e test(s) of the feature it changes, once,
  plus T0 and the unit tests. No smoke set and no wider affected set on each round or after a rebase.
- **A batch of reviewed branches (T1b):** whoever merges rebases the reviewed branches (one, or two or three
  stacked together on `main`'s tip) together and runs the `ONLY=` value of `npm run test:affected` once on the
  combined head, before the fast-forward. If it fails, rerun the failing test alone on each branch's own head to
  find the branch; that branch leaves the batch.
- **A release candidate (T2):** its `ONLY=` value against the last release tag, then the live sanity check
  after the deploy (the `release` skill).
- **Full suite (T3):** only when the owner asks for it; never routinely, not daily and not with the first
  release of the day. When it prints `FULL` (the harness, the sim step or the world pipeline changed), run the
  tests whose files changed plus the smoke set, and say in the pull request that the full suite was not run.
  Shared files such as `main.ts` or `net/protocol.ts` get the smoke set plus a few fixed tests, a new job in
  `run.sh` gets that job, and turning on a flag gets that feature's tests.
- **After a rebase:** the author does not run e2e tests again; the batch run covers it.
- **If `main` moves after a batch e2e run passed:** rebase and use CI as the merge gate; do not rerun e2e
  solely because the base moved. Rerun it only when the branch or batch changed after the run.
- **Reviewers** do not run e2e tests.

If it lists a file as "not in covers.json", add the file to the entry of the test that covers it in
`tests/e2e/covers.json` (or leave it with the smoke set when no test covers it) and say so in the report.

A test whose feature flag is off prints `SKIP` and is counted as skipped, not passed; that is not coverage. Say so in the report. To
cover a held-back feature, build with its flag switched on: `VITE_FLAGS=<name> npm run build` (names and
defaults in `src/flags.ts`; see "Held-back features" in `tests/e2e/README.md`). Never edit `src/flags.ts` for a test.
The local Worker keeps the defaults, so the server half of `join`, `achievements`, `daily` (accepted leaderboards)
and `voice` (relay) is not covered by an override build; say so in the report when it matters.

## 2. Build and start a server

```sh
npx tsc --noEmit -p . && npx tsc -p worker --noEmit
npm run build                                   # writes game/dist, which the server serves
npx wrangler dev --port 8787 --ip 127.0.0.1 --persist-to /tmp/levi-e2e-state --var FEED_DEBUG:1 &
```

- Build from the branch under test. Never point a test at a hot-reloading `npm run dev` server.
- If port 8787 is taken, someone else is testing: pick another port and pass it below. Do not kill their server.
- If another checkout shares this `dist`, build in a git worktree of your branch and start `wrangler dev` there.
- `--persist-to` keeps this run's rooms and feed apart from anyone else's. Use a fresh directory.
- `--var FEED_DEBUG:1` lifts the feed's per-network limits, which every local player shares one address for; without
  it `feedtags` skips.
- No `.dev.vars` with real secrets. Voice media needs a relay and will `SKIP` locally; that is expected.

## 3. Run

```sh
node tests/headers.mjs http://127.0.0.1:8787                                 # no browser, seconds
ONLY="<the value test:affected printed>" npm run test:e2e -- http://127.0.0.1:8787 3
```

- `ONLY` is a regular expression over test names; leave it out only when the owner has asked for the full suite.
- On a machine shared with other agents, run it through the gate, which gives the run one browser slot per worker:
  `sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:8787 3`. One-off look scripts go through it too and
  take one slot.
- The last argument is the number of parallel browsers. Use 2 or 3 on a shared or busy machine. More is not
  faster once the machine is loaded, and load is the main cause of false failures.
- The run ends with `SUITE OK: tests: <n> passed, 0 failed, <n> skipped` or `SUITE FAILED: tests: …`, with
  `; flaky: <names>` after the counts when a test failed in the pool and passed when the runner ran it again alone.
  Per-test logs are in `tests/e2e/out/<test>.log` (a flaky test's first run in `<test>.try1.log`), screenshots in
  `tests/e2e/out/shots/`.
- On macOS the browsers render on the GPU. Elsewhere they render in software, several times slower: raise
  `E2E_SLOW` rather than editing timeouts.

## 4. When a test fails

1. Read its log; every check is a `PASS` or `FAIL` line, and the first `FAIL` is usually the cause of the rest.
2. Look at its screenshots.
3. The runner has already run every test that failed in the pool once more, alone, after the pool. That is the
   only rerun; do not run it again yourself.
   - Failed alone too (listed as failed): it is real. Either your change broke it, or your change intentionally
     altered what it asserts. Fix the code, or update the test in the same pull request and say why. Only now
     may you run it three times, to tell a steady failure from an intermittent one.
   - Passed alone (`flaky: <name>`): report it as flaky with its first run's output from `<test>.try1.log`; it gets
     fixed in its own pull request. Do not run it again to prove it, and do not add sleeps, retries or wider
     timeouts to make it pass.
4. To find out whether a failure is yours, run the same test against a build of `main` in a worktree.

Never delete or weaken a check to get a green run.

## 5. Clean up and report

- Stop the `wrangler dev` you started (by its process id, never `pkill`), and make sure no headless browser is
  left running.
- Report: which tests ran and why those (the `test:affected` output), the pass and fail counts, each failure
  with its cause, each flaky test with its output, which tests skipped, and what the run did not cover.
