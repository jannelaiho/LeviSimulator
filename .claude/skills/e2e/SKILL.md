---
name: e2e
description: Run the game's end-to-end browser tests for a pull request, a blocking-review fix, a release candidate, or a failing test.
---

# Running the end-to-end tests

The tests are Playwright scripts that play the built game against a local Worker. They are heavy: each one is
a browser running a WebGL game. Run the few that matter, once per stage.

Manual commands run from `game/` in the checkout or worktree of the branch under test. Invoke the standard
helper from the repository root.

For a pull request, use `npm run test:pr` from `game/`. For a blocking-review fix, use
`npm run test:fix -- <reviewed-commit>`. For a release selection, run `tools/run-e2e.sh --affected
--base <last-tag>`; if it prints `FULL`, pass `--full-selection <tests-for-changed-files>`. The helper
type-checks and builds, starts an isolated Worker, runs the header check and sends browsers through the gate.
The manual steps below are for feature-flag overrides, custom setups and diagnosis.

## 1. Decide what to run

```sh
npm run test:affected                # a branch: against origin/main
npm run test:affected -- <last tag>  # a release candidate: gh release view --json tagName -q .tagName
```

It lists each test with the files that chose it and ends with `ONLY="…"` (the affected tests plus the smoke
set: `sanity`, `ios`, `touch`, plus `social` and `reconnect` for network changes), `FULL` or `NONE`. Run exactly that.

- **A pull request (T1):** run `npm run test:pr` once, after the independent review is clean, on the head you
  will merge. It runs T0 and the affected E2E tests plus smoke. Until then run only the affected test(s) with
  `tools/run-e2e.sh --tests '<regex>'`. Code changes after this run invalidate T1; a base-only rebase does not.
  Tests press the real keys and controls; they do not call feature code directly.
- **A blocking-review fix:** re-check with the affected tests, and run the full `npm run test:pr` once afterwards. Only
  when `test:pr` already passed on an earlier head, run `npm run test:fix -- <reviewed-commit>`: it reruns T0 and only
  tests mapped to files changed since that review, without smoke, and posts a record only when the newest record is for
  the reviewed commit's patch. If selection is `NONE`, no browser run is needed.
- **A release candidate (T2):** its `ONLY=` value against the last release tag, then the live sanity check
  after the deploy (the `release` skill).
- **Full suite (T3):** only when the owner asks for it. When it prints `FULL` (the harness, the sim step or
  the world pipeline changed), run the tests whose files changed plus the smoke set, and say in the pull request
  that the full suite was not run.
  Shared files such as `main.ts` or `net/protocol.ts` get the smoke set plus a few fixed tests, a new test script
  gets that job, and turning on a flag gets that feature's tests.
- **After a rebase:** do not run e2e again when the patch is unchanged. A code-changing conflict resolution
  invalidates T1.
- **Reviewers** do not run e2e tests.

If it lists a file as "not in covers.json", add a `// covers: <path>` line to the header of the test script
that covers it (or leave it with the smoke set when no test covers it) and say so in the report.

A test whose feature flag is off prints `SKIP` and is counted as skipped, not passed; that is not coverage. Say so in the report. To
cover a held-back feature, build with its flag switched on: `VITE_FLAGS=<name> npm run build` (names and
defaults in `src/flags.ts`; see "Held-back features" in `tests/e2e/README.md`). Never edit `src/flags.ts` for a test.
The local Worker keeps the defaults, so a flag's server half is not covered by an override build; say so in the report
when it matters.

## 2. Build and start a server

```sh
npx tsc --noEmit -p . && npx tsc -p worker --noEmit
npm run build                                   # writes game/dist, which the server serves
npx wrangler dev --local --port 8787 --ip 127.0.0.1 --persist-to /tmp/levi-e2e-state --var FEED_DEBUG:1 &
```

- Build from the branch under test. Never point a test at a hot-reloading `npm run dev` server.
- If port 8787 is taken, someone else is testing: pick another port and pass it below. Do not kill their server.
- If another checkout shares this `dist`, build in a git worktree of your branch and start `wrangler dev` there.
- `--persist-to` keeps this run's rooms and feed apart from anyone else's. Use a fresh directory.
- `--var FEED_DEBUG:1` lifts the feed's per-network limits, which every local player shares one address for; without
  it those limits apply to every test player at once.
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
- The last argument is the number of parallel browsers. Use 2 or 3 where browsers render on the GPU, and 1 on
  software WebGL (the cloud container note below). More is not faster once the machine is loaded, and load is the main cause of false failures.
- The run ends with `SUITE OK: tests: <n> passed, 0 failed, <n> skipped` or `SUITE FAILED: tests: …`, with
  `; flaky: <names>` after the counts when a test failed in the pool and passed when the runner ran it again alone,
  and `; known: <name>(#<issue>)` when a test failed only in checks listed in `tests/e2e/known-failures.txt`.
  Per-test logs are in `tests/e2e/out/<test>.log` (a flaky test's first run in `<test>.try1.log`), screenshots in
  `tests/e2e/out/shots/`.
- With the owner's go-ahead the run can happen on their Mac through Remote Control (GPU, 2 workers, no memory crashes); optional.
- On macOS the browsers render on the GPU. Elsewhere they render in software, several times slower: raise
  `E2E_SLOW` rather than editing timeouts.
- In a cloud agent container (software WebGL, about 4 cores) run `npm run test:pr` with `E2E_WORKERS=1
  E2E_SLOW=2`; two workers run out of memory there. If WebKit is not installed, the `ios` smoke test cannot run:
  say so in the report rather than counting it as a failure of the change.
- A cloud run with these defaults is a valid T1 gate. A test that fails there only for environment reasons is
  listed in `tests/e2e/known-failures.txt` with its issue: report it with the link and do not rerun it.
- Do not edit `game/src` or `game/worker` in the checkout while `test:pr` is going: it builds `dist` once at the start
  and the Worker is served from the same checkout, so an edit mid-run can change what the run tests. Make review
  fixes in a `git worktree add` of the branch (symlink `game/node_modules` from the main checkout), and bring them
  over, as one commit, when the run has ended.
- `tools/run-e2e.sh` (and so `test:pr` and `test:fix`) holds a machine-wide runner slot for its Worker and
  suite (T0's checks and the build of `test:pr` run before it; on machines with 8+ cores its unit tests run beside it, outside the slot; on smaller ones they run first, alone): one run at a time where Chromium renders in software, two
  on the GPU (`LEVI_E2E_RUNNERS` changes it).
  A second run, such as a `main` baseline beside a pull request's run, prints that it is waiting and starts when
  the first ends; do not work around it, since two runs at once crash pages in a cloud container.

## 4. When a test fails

Read results through a filter (`grep -E 'FAIL|SUITE'`, `tail -n 40`), never the whole log, and wait on a run with one
blocking command, not repeated checks ("Fewer tool calls" in `docs/agent-workflow.md`).

1. Read its log; every check is a `PASS` or `FAIL` line, and the first `FAIL` is usually the cause of the rest.
2. Look at its screenshots.
3. **Known failures on main.** A test listed as `known:` failed only in checks that `tests/e2e/known-failures.txt`
   lists as failing on `main`, each with its issue. It does not fail the run, and it is not yours: do not run it
   again, and do not run `main` to check it. Report it with its issue (the summary has its `FAIL` lines). If the
   run printed `known failure did not occur` for an entry whose issue's fix has merged, remove the entry in your
   pull request.
4. The runner has already run every other test that failed in the pool once more, alone, after the pool. That is the
   only rerun; do not run it again yourself.
   - Failed alone too (listed as failed): treat it as caused by your change. Either your change broke it, or your
     change intentionally altered what it asserts. Fix the code, or update the test in the same pull request and
     say why. Only now may you run it three times, to tell a steady failure from an intermittent one.
   - Passed alone (`flaky: <name>`): report it as flaky with its first run's output from `<test>.try1.log`; the test (or only the flaky
     check) is deleted in its own pull request, see `docs/agent-testing-pr.md`. Do not run it again to prove it, and do not
     add sleeps, retries or wider timeouts to make it pass.
5. Only when a failure that is not on the list cannot be caused by your change (it is in a test and code your
   change does not touch), run that one test against a build of `main` in a worktree. If `main` fails the same way,
   file an issue (`tools/create_issue.sh`, type Bug) and add the failing checks to `known-failures.txt` as a
   separate commit in your own pull request (`test: list <test> <check> as a known failure`), so no other branch
   has to rerun it once yours merges; link the issue in your report. A cloud session that may push only its own
   branch does the same; it does not need a second pull request.

Never delete or weaken a check that fails steadily to get a green run (a flaky one is deleted in its own pull request), and never list a check you have not seen fail on `main`.

## 5. Clean up and report

- Stop the `wrangler dev` you started (by its process id, never `pkill`), and make sure no headless browser is
  left running.
- Report: which tests ran and why those (the `test:affected` output), the pass and fail counts, each failure
  with its cause, each flaky test with its output, which tests skipped, and what the run did not cover.
