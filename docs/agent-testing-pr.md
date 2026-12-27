# The pull request test gate

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

Read this when a pull request is ready for its T1 run, a review finding needs a fix, or a test fails. Which tests
to pick: [agent-testing.md](agent-testing.md). Running them safely: [agent-testing-run.md](agent-testing-run.md).

- **A pull request has one E2E gate, and it comes after the review.** While iterating, run only the affected
  test(s) with `tools/run-e2e.sh --tests '<regex>'`. Open a draft, get the independent review, fix what it finds
  (re-checking with just the affected tests), and run the full `npm run test:pr` from `game/` once, on the head
  you intend to merge. Running it earlier wastes ten minutes whenever the review changes code. A code change
  after that run invalidates T1. A base-only rebase keeps it: the passing run comments a test:pr record (commit,
  stable patch id, selection) on the pull request, the merge gate accepts it while the head carries the same
  patch, and `test:pr` itself skips when that patch and selection already have a record. A dirty work tree or a
  branch without an open pull request gets no record, so commit and open the draft first.
- Of two pull requests that conflict with each other, the one whose first clean review is older merges first. `test:pr` stops
  before its browser tests when another one goes first (`tools/merge-order.sh`, about 2 seconds) and names it: wait for its merge,
  merge `main` in, have the conflict reviewed, then run. `tools/open-pr.sh` and `tools/review-pr.sh handoff` warn of the same earlier:
  settle it before the review. A draft without a record that has had no commit or review for 30 minutes only warns,
  and so does one that must itself wait for another reviewed one (unless it has a record, or changes nothing under `game/` but unit tests): pass it. `--ignore-order` is for a first one that is stuck. It also stops when
  your branch conflicts with `main` itself: merge `main` in and have the conflict reviewed. A conflict in documents (Markdown
  that is not an agent rule) or in the import lines at the top of a script alone only warns, since resolving it keeps the review and the
  record: `tools/open-pr.sh --confirm --merge-main` joins import lines by itself (`tools/merge-imports.mjs`), and the merge then needs a passed T0 check on that head.
  Before your first clean review the two tools also name conflicting pull requests that have none yet: the first to get one goes first.
- **Optional: run E2E on the owner's Mac.** With the owner's go-ahead, a cloud thread can start a Remote Control
  session on their Mac (folder `LeviSimulator`) and run `npm run test:pr` or `tools/run-e2e.sh` there: the browsers
  use the real GPU, 2 workers fit, and the out-of-memory crashes of the software-WebGL cloud container do not
  happen. It is never required; the cloud run counts the same.
- **A review finding, blocking or not, starts a short fix loop.** Fix and push, re-check with the affected tests, and
  have the delta reviewed; the full `test:pr` still runs once after that. Only when `test:pr` already ran on an
  earlier head, run
  `npm run test:fix -- <reviewed-commit>`. It reruns T0 and only E2E tests mapped to the fix delta, without
  repeating smoke, and posts a record for the new head when the newest record is for the reviewed commit's patch. The reviewer checks only the delta and its interaction
  with the earlier review.
- **T0 also runs on GitHub.** The "T0" check (`.github/workflows/t0.yml`, free runners, `tools/check.sh`, on the head
  commit itself) runs on every pull request, stacked ones included, and the rules of `main` on GitHub refuse a merge without it. The independent review starts only once it is green for the head, and
  `test:pr` prints that T0 was skipped when the newest check already passed for the commit under test, and while it is still
  running there does the browser tests first and reads its answer after them (`--force`
  runs it here; a change to the workflows or `tools/check.sh` never skips). E2E never runs there.
- **`tools/check.sh` skips the tools tests away from GitHub** when no file that they read (`tools_read` in the script) differs from
  `origin/main`, and says so in one line; `TOOLS_TESTS=always` runs them. GitHub's T0 always runs them.
- **The pull request gates run in order:** green T0 check, independent review, then local T1 on the reviewed head. Once
  both pass for the same code, merge immediately. There is no merge-time or batch E2E stage.
- **The full suite is never run routinely:** not daily, not for the first release of the day, and not when the
  harness, the sim step or the world pipeline change. It runs only when the owner asks for it. When
  `npm run test:affected` answers `FULL`, run the tests whose files changed plus the smoke set, and say in the
  pull request that the full suite was not run.
- **One run per stage.** Do not run tests again to show they are stable. The runner runs a test that failed in
  the pool once more alone by itself. Failed in the pool and passed alone (`flaky:` in the summary): report it
  as flaky with its first run's output (`<test>.try1.log`); it is not proven again. `test:pr` then
  prints a "passed on retry" line, ends with `PASSED` and still posts its record, with a "Passed on retry: <test> (<check>; issue #N)"
  line under Checks and an open issue for the test (file a Bug, Priority medium, if none exists). A test that failed in the pool and then *skipped* alone (`timescale` below 10 fps on
  software WebGL) counts the same: the solo run proved nothing, so add the line "Passed on retry: <test> (skipped alone; issue #N)". Run a test
  three times only when it failed alone.
- **A flaky test or check is deleted, not quarantined** (owner's decision, 2026-12-12). When a test or one of its
  checks fails intermittently, delete the test (or only that check, when the rest of the test is sound) and its header lines (they go with the file) in a pull request, and close its flake issue with a note. Do not add it
  to `known-failures.txt` and do not stretch timeouts to keep it. Coverage lost this way is named under Not verified.
- **A skipped test or part is not a pass.** `test:pr` still ends with `PASSED`, but its summary has a `NOT TESTED` line and its
  record a `Not tested:` line with the reasons. When your change touches what was skipped, get it to run (`--force` when the patch already has a record); anything left goes under Not verified.
- **Reviewers do not rerun tests.** They verify the recorded T0/T1 evidence.
- **Known failures on main** are listed in `game/tests/e2e/known-failures.txt`, each with its issue. The runner
  marks a test that failed only in listed checks as `known:`, and it does not fail the run. Do not rerun `main` to
  check a listed failure. Run `main` only for an unlisted failure your change cannot have caused; if `main` fails
  too, file the issue and add the entry as its own commit in the pull request that found it (the `e2e` skill).
- **If `main` moves after T1 passed,** rebase, verify the patch is unchanged and keep the result. Do not rerun
  E2E solely because the base moved. A conflict resolution that changes code invalidates T1; one that touches only Markdown (agent rules excepted) keeps it, and one in the shared e2e test lists (`covers.json`, `known-failures.txt`) that is exactly the union of both sides keeps the review but not the test:pr record. Import lines joined by `tools/open-pr.sh --merge-main` keep both; joined by hand they do so only when the result is the same.

If your change alters behaviour a test asserts, update the test in the same pull request. If a test fails for
a reason unrelated to your change, say so with the output; do not retry it until it passes, and do not delete or
weaken it in a pull request about something else (a flaky test goes in its own deleting pull request, see above). A failure listed in
`known-failures.txt` does not block the pull request: `test:pr` passes and posts its record; link the issue next to the output. Only a deterministic failure belongs in `known-failures.txt`; a flaky one is deleted.

