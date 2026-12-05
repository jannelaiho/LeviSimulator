# End-to-end tests

Playwright scripts that play the built game against a running server (Worker + Durable Objects), the way a
player would: two browsers for the multiplayer tests, WebKit with an iPhone profile for the iOS smoke test.
Each test prints `PASS …` / `FAIL …` lines and ends with `ALL OK` or `SOME FAILED`; the runner adds them up.

It runs by hand before a release and in GitHub Actions (`.github/workflows/e2e.yml`, see "In CI" below).

## Setup (once)

```sh
cd game
npm install                              # playwright is a devDependency
npx playwright install chromium webkit   # the browsers Playwright drives
```

The tests want a real GPU (the game is WebGL 2). On macOS Chromium runs with ANGLE/Metal; elsewhere the default
is software rendering, which works but is several times slower: see `GPU_ARGS` in `lib.mjs` and `E2E_RENDER`.

## Run everything

```sh
cd game
npm run build                                   # the server serves game/dist
npx wrangler dev --port 8787 --ip 127.0.0.1     # terminal 1: local Worker + rooms + feed
npm run test:e2e -- http://127.0.0.1:8787       # terminal 2
```

`sh tests/e2e/run.sh [BASE] [WORKERS]` is the same thing. It ends with `SUITE OK` (exit 0) or
`SUITE FAILED: …` (exit 1) and lists the failed checks.

| Setting | Argument | Environment | Default |
| --- | --- | --- | --- |
| Server under test | 1st | `E2E_BASE` | `http://127.0.0.1:8787` |
| Parallel workers | 2nd | `E2E_WORKERS` | `3` (each worker is a browser with a WebGL game; raise it on a free machine) |
| Output directory | | `E2E_OUT` | `tests/e2e/out` (gitignored) |
| Subset of tests | | `ONLY` | all, e.g. `ONLY="feed\|pvp"` |
| Poll timeout multiplier | | `E2E_SLACK` | `4` |
| Per-test time limit (s) | | `E2E_TEST_TIMEOUT` | `300` |

| All time limits times n | | `E2E_SLOW` | `1` |
| WebGL on the GPU or in software | | `E2E_RENDER` | `gpu` on macOS, `software` elsewhere |
| Low graphics for every test | | `E2E_LOWGFX=1` | off (only the logic tests) |
| No audio device (null sink) | | `E2E_AUDIO=null` | off |
| Run a failed test once more | | `E2E_RETRY=1` | off |

Output: `<out>/<test>.log` per test, `<out>/summary.md` (the table CI shows), `<out>/times.txt` (exit code and seconds per test, total), and
screenshots in `<out>/shots/<test>_<label>.png`.

To test a specific commit without touching your working tree, build it in a git worktree and start
`wrangler dev` from that worktree's `game/` directory; pass `--persist-to <dir>` to keep the server's state
(rooms, feed) out of the way.

## Run one test

```sh
ONLY=feed npm run test:e2e -- http://127.0.0.1:8787
cat tests/e2e/out/feed.log
```

Or directly, without the runner (no private room, full graphics, plain log lines):

```sh
cd tests/e2e && E2E_BASE=http://127.0.0.1:8787 node tests/feed.mjs
```

## The tests

| Test | Script | What it checks |
| --- | --- | --- |
| `hunt` | `hunt.mjs` | Hunting offline: licence or not, game, protected animals, reindeer, the hunting party, moose, bear |
| `police` | `police.mjs` | Brawl heat calls the police: the van arrives, officers chase; running away |
| `sanity` | `sanity.mjs` | Minimal HUD, skis as inventory, downhill skiing, driving on snow |
| `music` | `conga-music.mjs` | Conga tune for two clients: fade in/out, same beat phase, kick window, indoor ducking |
| `clock` | `clock.mjs` | Shared world clock: same time of day, no time skips online, day rollover; offline skips |
| `flow` | `flow.mjs` | New player, full graphics: title, character, intro plays, Space skips it, populated village |
| `conga` | `conga.mjs` | Conga line for two clients: start, join, follow, leave, stop |
| `shotski` | `shotski.mjs` | Shot ski outdoors and at the bar, full graphics |
| `feed` | `feed.mjs` | Frostagram: post, live pill, like, rate limit, report, offline, delete |
| `ios` | `ios.mjs` | WebKit + iPhone 13 profile: boots, renders on the phone budget, no errors |
| `clock2` | `clock-happenings.mjs` | Shared happenings and weather for clients on different trip days |
| `pvp` | `pvp.mjs` | Player hits player: hit lands, knock-down seen by the other client |
| `touch` | `touch.mjs` | Chromium + iPhone 13 profile: touch layout and buttons |

## In CI

`.github/workflows/e2e.yml` builds the game, starts `wrangler dev` (no Cloudflare account or secret needed
for a local Worker), and runs this suite on a standard `ubuntu-latest` runner. It runs on pull requests and by
hand from the Actions tab ("Run workflow"); the push trigger is there, commented out, for when the repository
is public and runner minutes are free.

A runner has no GPU and no sound device, so CI sets:

- `E2E_RENDER=software`: Chromium draws WebGL with SwiftShader (`--use-angle=swiftshader
  --enable-unsafe-swiftshader`). The game then runs at a few frames a second, and below 10 fps the simulation
  itself slows down, so everything takes several times longer.
  To help, every Chromium page then gets a device pixel ratio of 0.5 (`E2E_SCALE`): same layout, a quarter of
  the pixels.
- `E2E_LOWGFX=1`, `E2E_WORKERS=2`, `E2E_SLOW=4` (every time limit times four), `E2E_AUDIO=null`.
- `E2E_RETRY=1`, see below.

A test that cannot mean anything on the machine prints `SKIP <reason>` and stops (`skip()` in `lib.mjs`):
`ios` when WebKit has no WebGL 2 there, `music` when there is no running audio clock, and `clock` and `music`
(they measure real time) when the game draws fewer than 10 frames a second (`needRealTime()`). A skip is listed in the
summary; it is never counted as a pass. To rehearse the CI settings on your own machine:

```sh
E2E_RENDER=software E2E_LOWGFX=1 E2E_AUDIO=null E2E_SLOW=4 E2E_WORKERS=2 E2E_RETRY=1 npm run test:e2e -- http://127.0.0.1:8787
```

### Flaky tests

In CI a test that fails is run once more, on a fresh room. If the second run passes, the job passes and the
summary marks the test "flaky", with the checks that failed the first time (its first log is kept as
`<test>.try1.log`). A test that fails twice fails the job. A test that shows up as flaky more than once is a
bug in the test or the game: fix it, do not raise the retry count. Local runs do not retry.

On failure the job uploads `tests/e2e/out` (logs, screenshots, the Worker's log) as an artifact, kept 5 days.

## How it works

- `run.sh` runs the job list through a pool of workers (`xargs -P`), longest tests first, then gives the
  verdict: a test is good only if it exited 0, printed no line starting with `FAIL`, and ended with `ALL OK`.
- `preload.mjs` is loaded into every test with `node --import`. It gives each test its own multiplayer room
  (`&room=`), makes `page.goto` wait for the response instead of the load event, stamps log lines with the
  elapsed seconds, and stops a test that hangs. Tests marked `low` in the job list (logic tests) also get
  `&lowgfx=1` and redraw at 20 fps, which keeps many browsers on one GPU usable; `full` tests render normally.
- `lib.mjs` has the shared steps: `boot()` (title, character, skip the intro), `until()` (poll a condition in
  the page), `worldTo()` (move the world clock), `check()`, `shot()`, `finish()`.

## Writing a test

- Wait for conditions, not for time: `await until(page, () => window.__levi.state.…)`. Fixed sleeps make the
  suite slow on a quiet machine and flaky on a busy one. `until()` never throws; turn its result into a `check()`.
- The page exposes debug handles with `?debug`: `window.__levi` (state, commands, world, npcs, …),
  `window.__leviNet`, `window.__leviClock`, `window.__leviAudio`.
- Online, `state.time` follows the shared world clock (one game day per 24 real minutes). Use `worldTo()` to
  get a time of day; writing `state.time` only works offline.
- The Frostagram feed is one store for all rooms and a dev server keeps it between runs. It allows one post
  per 30 s per player and one per 10 s per IP address, so keep it to one posting test per suite.
- End with `await finish(browser)` and add the test to the job list in `run.sh`.
