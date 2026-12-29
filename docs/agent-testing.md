# Testing rules for agents

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

Which tests to run and write. Read this when choosing tests. The PR gate (test:pr, fix loop, flaky tests, known
failures) is in [agent-testing-pr.md](agent-testing-pr.md) and running them safely (browser slots, detached start,
waiting) in [agent-testing-run.md](agent-testing-run.md). The `e2e` skill has the failure procedure and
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
| Multiplayer: two players see each other; a dropped connection resumes | `social`, `reconnect` |
| Voice chat between nearby players: microphone, mute, the relayed connection | `voice` |
| The players tool that play-tests are made with | `players-tool` |

- **A new feature adds no E2E test** unless it adds or changes one of these flows, or the owner names a new flow as
  critical. Test its logic with a unit test (`game/tests/*-unit.mjs`); when a critical flow changes, extend its E2E
  test. A unit test that imports feature files takes its browser stand-ins
  from `game/tests/helpers/browser.mjs` and, to place the real world, `game/tests/helpers/world.mjs`; do not paste
  them into the test. A test that only reads the built village takes it from `readVillage()` (`game/tests/helpers/village.mjs`):
  `unit.mjs` builds it once for all of them (about 6 s) and fails a test that changes it. `buildWorld` is for a test that
  changes the village or calls game functions that keep what the build told them (seats, taken spots, thin solids, heat).
  Both run the game's own steps (`game/src/world/village.ts`): a new step that places something goes there, and a test never builds a village of its own.
- **A useful test has been seen to fail.** When a change adds or alters a rule, break it before the review (turn a
  condition round, or return at once), see a unit test fail, and write what you broke and what failed under Checks.
  Check what the player or the other player gets, not how the code is written. Extend a test before adding a file.
- A unit test that measures where a hand or a held thing is drawn places the figure with `drawFigure`
  (`game/tests/helpers/drawnFigure.mjs`): `placeFigure` alone leaves out the weight shift, breath and lifted shoulder that the game draws.
- A unit test about friends makes what they send with `game/tests/helpers/friend.mjs` (`friendState`, or `FriendScreen`
  to draw them), never as a bare array: a value in the wrong place, or a clock that stands still, leaves the friend
  walking and the checks pass without checking anything.
- A drawn friend's idle motion is random: `RemotePlayer.seed` is `Math.random() * 10`, so a check of where a friend's hands, feet or
  head are can pass by luck (one failed in 13 of 25 runs after a green T0). Set `seed` on each friend the test makes, and
  measure with several fixed values, such as 0, 2.5, 5 and 7.5.
- **A test that covers no critical flow is deleted**, not fixed, when it fails or flakes. Do not add it back.
- Unit tests stay unless they are slow or flaky.

Testing comes in four tiers. Each stage runs its tier once:

| Tier | What | When |
|---|---|---|
| T0 | format, check, both type-checks, build, unit tests | every code change; `Check main` runs the same checks on `main` before a release |
| T1 | the affected e2e tests plus the smoke set | once per pull request, after the independent review is clean |
| T2 | the affected tests since the last release tag, the smoke set, then the live sanity check | a release made by hand, when the owner asks for it |
| T3 | the full e2e suite | only when the owner asks for it |

Run one unit test with `npm run test:unit -- <part of its name>`, not `node tests/<name>-unit.mjs`: run directly, a test
that does not take `tests/helpers/build.mjs` uses today's date. Take `build` from `tests/helpers/build.mjs`, not from `esbuild`, so that a crash prints a short stack. Judge a run by its exit code: a test that crashes halfway has printed only PASS lines, so a search for FAIL
looks clean.

The unit tests run as if it were an ordinary day, 20 January 2027, because the game follows the real calendar.
`UNIT_DAY=2026-12-24T10:00:00Z npm run test:unit` runs them on another day; a test about a date sets that date itself.

**Before the first push of a new or changed unit test whose outcome can depend on `Math.random`** (random timers, chances,
places), run it at both ends: `npm run test:unit -- <name> --random 0` and `npm run test:unit -- <name> --random 0.999`.
A test that waits too briefly for a random timer passes here ten times and then fails once on GitHub; at one of the ends it fails
every time. Find out why it fails: wait for the longest timer, or set the random number in the test. A check that things differ or that a
chance comes up sometimes may rightly fail there; about ten of the older tests do, so do not run the whole suite this way.

- **The affected tests are picked for you:** `npm run test:affected` (or `npm run test:affected -- <tag>` for
  a release) prints the tests with the files that chose them and ends with the `ONLY=` value to run, `FULL`
  or `NONE`. The map is built from the `// e2e:` / `// covers:` header lines of each test script plus `tests/e2e/covers.json`; a file it does not know gets the smoke set, so add a `// covers:` line to the test script that covers it.
  Keep one path per line in its lists (`ignore` included), so branches that each add a file add separate lines
  and rebase without a conflict; never extend another entry's regular expression.
- **A new test declares its own job** in the first lines of its script (`// e2e: <name> <low|full>`, one `// covers: <path>` per file; see `tests/e2e/jobs.mjs`). There is no job list, README table or `covers.json` entry to edit, so parallel branches that add tests do not conflict. Any change to `run.sh` runs the full suite.
- **A change with no game code runs no browser test.** `test:affected` answers `NONE` for documents, rules,
  workflows, contributor scripts and unit tests, and `test:pr` then runs no E2E test. When no file under `game/`
  changed at all, `test:pr` also skips the game type-checks, build and unit tests. `test:pr` settles the selection
  first, so a `FULL` answer is handled before T0: without `--full-selection`, `test:pr` and `run-e2e.sh --affected` run the smoke set plus the tests mapped to the other changed files (the `FALLBACK=` line) and print which; pass `--full-selection` to choose your own.
- **The smoke set** is `sanity|ios|touch`. `social` and `reconnect` (two players each) are added only when a changed file is listed under `netSmoke.covers` in `covers.json` (`net/`, `social/`, `worker/`, the feed phone app, `npc/talk.ts`); a FULL harness change still runs them. Changed-file picks beyond the smoke set are capped at 6 for a pull request (`--no-cap` lifts it). Shared files (`main.ts`, `net/index.ts`,
  `net/protocol.ts`, `sim/types.ts`, `ui/screens.ts`, `worker/room.ts`) get the smoke set plus at most a few
  fixed tests: `flow` for `main.ts`, `boot/` and `ui/screens.ts`.
- **Art style shaders.** `test:pr` compiles the shaders of every art style, and of the world without one, in a browser (`node tests/e2e/art-shaders.mjs`, from `game/`; `--style painted` for one; it waits by itself while other browser runs hold the machine) when a changed file is in `game/src/art/`, calls `art/hooks` or holds shader text. `Check main` always does, before a release. Unit tests do not compile shaders, so run it yourself after changing one, before the review (`tools/open-pr.sh` reminds you until it has passed for the change as it is): a fault found by `test:pr` costs another review. A material hook that `src/debug/shaderWorld.ts` never builds fails `artshader-hooks-unit.mjs`: add the thing there.
- **Weight of the game.** `test:pr` counts draw calls, triangles, new objects a frame, textures and shapes held, and the packed download, in fixed scenes on a computer and a phone (`node tests/e2e/weight.mjs`, from `game/`, about a minute) when a changed file can alter them, and fails above a limit in `game/tests/weight-limits.json`. It counts and never times, so equal builds give equal counts, except new objects (within about a twentieth) and the drive (a few draw calls on a busy machine). Over a limit it counts `main` too, and does not fail a change that adds nothing to it, or too little to tell from noise; the `test:pr` summary then has an `OVER A WEIGHT LIMIT` line. When it says `crossed by this change`, the growth is yours: look for what you added and make it lighter if you can (new objects and the drive may be noise, so run the check again before looking). If the count stays over, look for an open issue about that limit and file one if there is none. Make the change lighter first; if the game is worth it, raise that one line as the message says and give the reason in the pull request. Run it yourself before the review after adding something to look at, something loaded at the start, or work in every frame: a limit raised later costs another review. A computer on high plays in Painted (square, front slope) and a phone on low in Comic strip (front slope, square at night, a bar, driving); medium graphics, skiing and friends are not counted.
- **A new check that counts things** (draw calls, objects, requests) is run on a busy machine too, for example beside
  the unit tests, before it can fail anybody's change: compare its counts with those of an idle run.
- **Start check.** When `game/package-lock.json` or `game/vite.config.ts` changed, `test:pr` builds the game and starts it as `Check main` does before every release (`node tests/e2e/start-check.mjs`, from `game/`, about 2 minutes). It stops at once, naming the command to run, when the installed packages or browsers are not the ones the lockfile asks for. A cloud session has only the browsers it started with, so after a Playwright update run `npx playwright install chromium webkit` from `game/`; do not link the old browsers under the new names: the summary then has a `NOT TESTED` line, since the new browser is what can break. A start check that passed only on its second try is named there too: `Check main` can fail both tries, so find out why before merging. Other build files (`eagerModules.ts`, `placePack.ts`, `wrangler.jsonc`) do not start it: run it yourself after changing one.
- **Names read from the game.** `gamereads-unit.mjs` type-checks what the browser scripts (`.mjs` files in `game/tests`, `game/tools` and `tools`, without the unit tests) read through `window.__levi` and the other debug handles, private fields and `--do` code in strings included, and names the script and line that reads something the game no longer has. Fix the script, not the check. A script that also runs older builds asks for both places: `phone.camera ?? phone`. It cannot see a value that reaches a function through an untyped parameter: call that parameter `L` when it is `window.__levi`, and take the rest from `L` inside.
- **Touch buttons.** After changing `game/src/ui/touch*.ts`, or anything else that adds, moves, shows or hides a touch button, run `tools/run-e2e.sh --tests '^touch$'` (under a minute) before asking for a review: a fault found by `test:pr` costs another review and another full run.
- **Turning on a flag** runs that feature's tests, not the full suite.
- **Tests drive the real input.** Press the keys, touch controls and prompt choices a player uses; do not call
  feature functions or set state directly to get past the part being tested. A test that skips the input path
  passes while the feature is unreachable in play.
