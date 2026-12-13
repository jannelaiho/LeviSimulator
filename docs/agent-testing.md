# Testing rules for agents

The full rules for tests, moved out of [CLAUDE.md](../CLAUDE.md) so they load only when a task needs them. CLAUDE.md
keeps the short version; this file is the detail. The `e2e` skill has the failure procedure and
[game/tests/e2e/README.md](../game/tests/e2e/README.md) every setting and the list of tests.

## E2E tests cover only critical flows

The owner decided (2026-12-12) that the E2E suite tests only the flows whose failure stops people playing or loses
their data. Everything else is checked by unit tests, or not at all. The critical flows and their tests:

| Flow | Tests |
|---|---|
| Boot, character creation and spawn (desktop full graphics, iPhone WebKit) | `flow`, `sanity`, `ios` |
| Core movement and controls: keyboard on foot, on skis and driving; the charged jump; the phone touch layout | `sanity`, `jump`, `touch` |
| Boarding a lift and finishing a piste run | `spots`, `ghost` |
| The game menu (Esc) and its entries | `game-menu` |
| Saving: a purchase survives a reload; cloud backup and restore | `shop`, `cloudsave` |
| Money and purchases | `shop` |
| Multiplayer: two players see and deal with each other; a dropped connection resumes | `social`, `reconnect` |

- **A new feature adds no E2E test** unless it adds or changes one of these flows, or the owner names a new flow as
  critical. Test its logic with a unit test (`game/tests/*-unit.mjs`), and extend an existing E2E test rather than
  adding a script when a critical flow changes. A unit test that imports feature files takes its browser stand-ins
  from `game/tests/helpers/browser.mjs` and, to place the real world, `game/tests/helpers/world.mjs`; do not paste
  them into the test.
- **A test that covers no critical flow is deleted**, not fixed, when it fails or flakes. Do not add it back.
- Unit tests stay unless they are slow or flaky.

Testing comes in four tiers. Each stage runs its tier once:

| Tier | What | When |
|---|---|---|
| T0 | format, check, both type-checks, build, unit tests | every code change; a release runs the same checks locally on the release commit |
| T1 | the affected e2e tests plus the smoke set | once per pull request, after the independent review is clean |
| T2 | the affected tests since the last release tag, the smoke set, then the live sanity check | each release |
| T3 | the full e2e suite | only when the owner asks for it |

- **The affected tests are picked for you:** `npm run test:affected` (or `npm run test:affected -- <tag>` for
  a release) prints the tests with the files that chose them and ends with the `ONLY=` value to run, `FULL`
  or `NONE`. The map is built from the `// e2e:` / `// covers:` header lines of each test script plus `tests/e2e/covers.json`; a file it does not know gets the smoke set, so add a `// covers:` line to the test script that covers it.
  Keep one path per line in its lists (`ignore` included), so branches that each add a file add separate lines
  and rebase without a conflict; never extend another entry's regular expression.
- **A new test declares its own job** in the first lines of its script (`// e2e: <name> <low|full>`, one `// covers: <path>` per file; see `tests/e2e/jobs.mjs`). There is no job list, README table or `covers.json` entry to edit, so parallel branches that add tests do not conflict. Any change to `run.sh` runs the full suite.
- **A change with no game code runs no browser test.** `test:affected` answers `NONE` for documents, rules,
  workflows, contributor scripts and unit tests, and `test:pr` then runs no E2E test. When no file under `game/`
  changed at all, `test:pr` also skips the game type-checks, build and unit tests. `test:pr` settles the selection
  first, so a `FULL` answer without `--full-selection` stops before T0.
- **The smoke set** is `sanity|ios|touch`. `social` and `reconnect` (two players each) are added only when a changed file is listed under `netSmoke.covers` in `covers.json` (`net/`, `social/`, `worker/`, the feed phone app, `npc/talk.ts`); a FULL harness change still runs them. Changed-file picks beyond the smoke set are capped at 6 for a pull request (`--no-cap` lifts it). Shared files (`main.ts`, `net/index.ts`,
  `net/protocol.ts`, `sim/types.ts`, `ui/screens.ts`, `worker/room.ts`) get the smoke set plus at most a few
  fixed tests: `flow` for `main.ts`, `boot/` and `ui/screens.ts`.
- **Turning on a flag** runs that feature's tests, not the full suite.
- **A pull request has one E2E gate, and it comes after the review.** While iterating, run only the affected
  test(s) with `tools/run-e2e.sh --tests '<regex>'`. Open a draft, get the independent review, fix what it finds
  (re-checking with just the affected tests), and run the full `npm run test:pr` from `game/` once, on the head
  you intend to merge. Running it earlier wastes ten minutes whenever the review changes code. A code change
  after that run invalidates T1. A base-only rebase keeps it: the passing run comments a test:pr record (commit,
  stable patch id, selection) on the pull request, the merge gate accepts it while the head carries the same
  patch, and `test:pr` itself skips when that patch and selection already have a record. A dirty work tree or a
  branch without an open pull request gets no record, so commit and open the draft first.
- **Tests drive the real input.** Press the keys, touch controls and prompt choices a player uses; do not call
  feature functions or set state directly to get past the part being tested. A test that skips the input path
  passes while the feature is unreachable in play.
- **Optional: run E2E on the owner's Mac.** With the owner's go-ahead, a cloud thread can start a Remote Control
  session on their Mac (folder `LeviSimulator`) and run `npm run test:pr` or `tools/run-e2e.sh` there: the browsers
  use the real GPU, 2 workers fit, and the out-of-memory crashes of the software-WebGL cloud container do not
  happen. It is never required; the cloud run counts the same.
- **A blocking review finding starts a short fix loop.** Fix and push, re-check with the affected tests, and
  have the delta reviewed; the full `test:pr` still runs once after that. Only when `test:pr` already ran on an
  earlier head, run
  `npm run test:fix -- <reviewed-commit>`. It reruns T0 and only E2E tests mapped to the fix delta, without
  repeating smoke, and posts a record for the new head when the newest record is for the reviewed commit's patch. The reviewer checks only the delta and its interaction
  with the earlier review.
- **The pull request gates run in order:** independent review first, then local T0/T1 on the reviewed head. Once
  both pass for the same code, merge immediately. There is no merge-time or batch E2E stage.
- **The full suite is never run routinely:** not daily, not for the first release of the day, and not when the
  harness, the sim step or the world pipeline change. It runs only when the owner asks for it. When
  `npm run test:affected` answers `FULL`, run the tests whose files changed plus the smoke set, and say in the
  pull request that the full suite was not run.
- **One run per stage.** Do not run tests again to show they are stable. The runner runs a test that failed in
  the pool once more alone by itself. Failed in the pool and passed alone (`flaky:` in the summary): report it
  as flaky with its first run's output (`<test>.try1.log`); it is not proven again. `test:pr` then
  prints a "passed on retry" line, ends with `PASSED` and still posts its record, with a "Passed on retry: <test> (<check>; issue #N)"
  line under Checks and an open issue for the test (file a Bug, Priority medium, if none exists). Run a test
  three times only when it failed alone.
- **A flaky test or check is deleted, not quarantined** (owner's decision, 2026-12-12). When a test or one of its
  checks fails intermittently, delete the test (or only that check, when the rest of the test is sound) and its
  its header lines (they go with the file) in a pull request, and close its flake issue with a note. Do not add it
  to `known-failures.txt` and do not stretch timeouts to keep it. Coverage lost this way is named under Not verified.
- **Reviewers do not rerun tests.** They verify the recorded T0/T1 evidence.
- **Known failures on main** are listed in `game/tests/e2e/known-failures.txt`, each with its issue. The runner
  marks a test that failed only in listed checks as `known:`, and it does not fail the run. Do not rerun `main` to
  check a listed failure. Run `main` only for an unlisted failure your change cannot have caused; if `main` fails
  too, file the issue and add the entry as its own commit in the pull request that found it (the `e2e` skill).
- **If `main` moves after T1 passed,** rebase, verify the patch is unchanged and keep the result. Do not rerun
  E2E solely because the base moved. A conflict resolution that changes code invalidates T1.

If your change alters behaviour a test asserts, update the test in the same pull request. If a test fails for
a reason unrelated to your change, say so with the output; do not retry it until it passes, and do not delete or
weaken it in a pull request about something else (a flaky test goes in its own deleting pull request, see above). A test that also fails on `main` and has an open issue does not block the pull request: link the
issue next to the output; `test:pr` passes and posts its record. Only a deterministic failure belongs in `known-failures.txt`; a flaky one is deleted.

Headless browsers are heavy on this game, and several agents may share one machine:

- **Start every script that opens a browser through the gate:** `sh tests/e2e/gate.sh node my-look.mjs`. It
  waits for one of a few machine-wide slots. The suite runner counts as one script; give it 2 or 3 workers.
- Launch Chromium with `--use-angle=metal --ignore-gpu-blocklist --enable-gpu` on macOS; without them it
  renders on the CPU.
- Use `&lowgfx=1` unless you are judging looks. One browser per script; a multiplayer look opens its two or
  three clients in that one browser. Always close it, and check nothing of yours is left running.
- Test a frozen build (`npx vite build --outDir <your own directory>`), never a hot-reloading dev server and
  never another checkout's `dist`.
- Prove logic with a unit test where that shows the same thing.

**Detached start.** A cloud shell call stops at 600000 ms, and a full `test:pr` can take longer. Start it detached from `game/` and wait for it in the same turn: `setsid npm run test:pr -- --log /tmp/test-pr.log > /tmp/test-pr.out 2>&1 &`, then block on the log with the `until grep` loop below, as often as it takes. Do not end the turn while it runs.

**Script paths.** `game/tests/e2e/run.sh --one NAME GFX SCRIPT` takes SCRIPT relative to `game/tests/e2e/tests`, not to the repository root or `game/`.

**One run at a time, and finish it before the turn ends.** A run that is still going when an agent's turn ends can be stopped with the session, which wastes the ten minutes. Run `test:pr` in the foreground with the longest shell timeout (600000 ms in a cloud session), its output in a log (`npm run test:pr -- --log /tmp/test-pr.log` prints only the stages and a closing summary of each stage, the failing tests and the record), and do not end the turn (a status reply included) until it has printed `test:pr: PASSED` or a failure. If the shell call times out before the run ends, block on the log in the foreground again, for example `timeout 590 sh -c 'until grep -q "^test:pr: \(PASSED\|.*FAILED\)" /tmp/test-pr.log; do sleep 15; done'`, as often as it takes. Never start a second run, or kill a runner, while one is going: two runs share one worker port and one memory limit, and killing a worker by pattern takes the other run's server down.

**Waiting on background work:** wait on a process id (`while kill -0 $PID`) or a marker line in a log, always
with a time limit. Never loop on `pgrep -f <pattern>`: the loop's own command line matches the pattern and
it waits forever.
