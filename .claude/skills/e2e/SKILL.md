---
name: e2e
description: Run the game's end-to-end browser tests for a change (the tests covering what was touched plus the smoke set), or diagnose a failing one. Use before opening a pull request, when asked to test a branch, or when an e2e test fails.
---

# Running the end-to-end tests

The tests are Playwright scripts that play the built game against a local Worker. They are heavy: each one is
a browser running a WebGL game. Run the few that matter, once.

All commands run from `game/` in the checkout or worktree of the branch under test.

## 1. Decide what to run

- **Touched-area tests.** Search for the feature in `tests/e2e/tests/` and in the table in
  `tests/e2e/README.md`, which says what each test checks. Tags in code comments such as `(ride)` or `(sled)`
  match the test descriptions.
- **Smoke set, always:** `sanity`, `ios`, `touch`, `feed`, `social`.
- **Full suite** only for a large change (a release that turns on flagged features, a protocol change, a
  change to shared code such as `main.ts`, the sim tick or ground height) or when asked.

A test whose feature flag is off prints `SKIP` and is counted as skipped, not passed; that is not coverage. Say so in the report. To
cover a held-back feature, build with its flag switched on: `VITE_FLAGS=<name> npm run build` (names and
defaults in `src/flags.ts`; see "Held-back features" in `tests/e2e/README.md`). Never edit `src/flags.ts` for a test.
The local Worker keeps the defaults, so the server half of `join`, `achievements`, `daily` (accepted leaderboards)
and `voice` (relay) is not covered by an override build; say so in the report when it matters.

## 2. Build and start a server

```sh
npx tsc --noEmit -p . && npx tsc -p worker --noEmit
npm run build                                   # writes game/dist, which the server serves
npx wrangler dev --port 8787 --ip 127.0.0.1 --persist-to /tmp/levi-e2e-state &
```

- Build from the branch under test. Never point a test at a hot-reloading `npm run dev` server.
- If port 8787 is taken, someone else is testing: pick another port and pass it below. Do not kill their server.
- If another checkout shares this `dist`, build in a git worktree of your branch and start `wrangler dev` there.
- `--persist-to` keeps this run's rooms and feed apart from anyone else's. Use a fresh directory.
- No `.dev.vars` with real secrets. Voice media needs a relay and will `SKIP` locally; that is expected.

## 3. Run

```sh
node tests/headers.mjs http://127.0.0.1:8787                                 # no browser, seconds
ONLY="sanity|ios|touch|feed|social|police" npm run test:e2e -- http://127.0.0.1:8787 3
```

- `ONLY` is a regular expression over test names; add the touched-area tests to the smoke set.
- On a machine shared with other agents, run it through the gate so the whole run takes one slot:
  `sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:8787 3`. One-off look scripts go through it too.
- The last argument is the number of parallel browsers. Use 2 or 3 on a shared or busy machine. More is not
  faster once the machine is loaded, and load is the main cause of false failures.
- The run ends with `SUITE OK: tests: <n> passed, 0 failed, <n> skipped` or `SUITE FAILED: tests: …`. Per-test logs are in `tests/e2e/out/<test>.log`,
  screenshots in `tests/e2e/out/shots/`.
- On macOS the browsers render on the GPU. Elsewhere they render in software, several times slower: raise
  `E2E_SLOW` rather than editing timeouts.

## 4. When a test fails

1. Read its log; every check is a `PASS` or `FAIL` line, and the first `FAIL` is usually the cause of the rest.
2. Look at its screenshots.
3. Run it once more **alone**: `ONLY=<name> npm run test:e2e -- <base> 1`.
   - Fails alone: it is real. Either your change broke it, or your change intentionally altered what it
     asserts. Fix the code, or update the test in the same pull request and say why.
   - Passes alone: record it as a load failure, name it in the report, and do not retry further. Do not add
     sleeps, retries or wider timeouts to make it pass.
4. To find out whether a failure is yours, run the same test against a build of `main` in a worktree.

Never delete or weaken a check to get a green run.

## 5. Clean up and report

- Stop the `wrangler dev` you started (by its process id, never `pkill`), and make sure no headless browser is
  left running.
- Report: which tests ran and why those, the pass and fail counts, each failure with its cause, which tests
  skipped, and what the run did not cover.
