# End-to-end tests

Playwright scripts that play the built game against a running server (Worker + Durable Objects), the way a
player would: two browsers for the multiplayer tests, WebKit with an iPhone profile for the iOS smoke test.
Each test prints `PASS …` / `FAIL …` lines and ends with `ALL OK` or `SOME FAILED`; the runner adds them up.

It runs by hand, once per pull request while review is in progress, and before a release: on a machine with a
GPU, or in a cloud agent container with the defaults (software WebGL, one worker), which is a valid gate too. It
does not run in GitHub Actions.

## Which tests to run

Each stage runs its tier once (the tiers are in [docs/agent-testing.md](../../../docs/agent-testing.md)):

- **A pull request:** run `npm run test:pr` from `game/`. It runs T0 and the affected tests plus smoke while
  independent review is running. Merge immediately once the local checks and review pass.
- **A blocking review fix:** run `npm run test:fix -- <reviewed-commit>`. T0 runs again and only tests mapped
  to the fix delta run, without smoke.
- **A release:** the affected tests since the last release tag plus the smoke set (`social` and `reconnect` only for net, social or worker changes, or when the pick is FULL or empty), then the live sanity check.
- **The full suite:** only when the owner asks for it. It is not run routinely, not daily and not with the first
  release of the day. When the harness (`run.sh`, `jobs.mjs`, `gate.sh`, `lib.mjs`, `preload.mjs`), the
  sim step (`src/sim/index.ts`, `src/sim/state.ts`) or the world pipeline (`tools/`, `public/world/`, the world
  loader) changed, `test:affected` prints `FULL`: run the tests whose files changed plus the smoke set, and say in
  the pull request that the full suite was not run. Turning on a flag runs that feature's tests.

`npm run test:affected [base]` picks them. It compares `<base>...HEAD` (default `origin/main`; give the last
release tag for a release) plus anything not yet committed, prints each test with the files that chose it, and
ends with one of:

- `ONLY="…"`: run those, e.g. `ONLY="ghost|sanity|ios|touch|social|reconnect" npm run test:e2e -- <base> 3`;
- `FULL`: the harness, the sim step or the world pipeline changed; do not run the whole suite unless the owner asked, run the tests whose files changed plus the smoke set;
- `NONE`: nothing for this suite (documents, rules or unit tests).

Each test declares itself in the leading `//` comment lines of its script (read by [jobs.mjs](jobs.mjs)): `// e2e: <name> <low|full>`
(its job name and graphics tier), one `// covers: <path>` line per file it covers (a path ending in `/` covers the
folder), `// needs: relay` when it needs the local TURN relay, `// flag: <name>` for a flag whose turning on runs it and `// shared: <path>` for a shared file it is one of
the few tests for. [covers.json](covers.json) keeps only what is common: the smoke set, the cap, the lists of files that
mean the full suite or are shared, and the ignore patterns. Because every test's facts live in its own file, branches
that each add a test do not conflict. The shared files (`main.ts`, `net/index.ts`, `ui/screens.ts`, `worker/room.ts` and a few more) get the smoke set plus the tests that name them in a `// shared:` line, a flag turned on in `src/flags.ts` gets the
tests that name it, and a changed test script or helper gets the tests that use it. Any change to `run.sh` prints `FULL`; one to `lib.mjs` too, unless it only adds `import … from` or `export … from` lines, as a new helper for step files needs. A file the map does not
know is listed with the smoke set: add a `// covers:` line to the test that covers it. For a pull request (the default base `origin/main`; a release tag or a commit base is never capped) the tests picked beyond the smoke set are capped (`cap` in covers.json, now 6): the named ones above always run, and the tests matched only by a changed file fill the rest, those whose file maps to fewest tests first; the output lists what the cap left out, and `npm run test:affected -- origin/main --no-cap` shows the uncapped pick. `node tests/covers-unit.mjs` (part of
`npm run test:unit`) fails when a script has no `// e2e:` line, a job name is used twice or a mapped path is gone.

One run per stage: the runner runs a test that fails in the pool once more alone by itself (see "Flaky tests").
Failed in the pool and passed alone means flaky: report it with its first run's output (`<test>.try1.log`) and delete
the test or its flaky check in its own pull request (see `docs/agent-testing-pr.md`); do not run it again to prove it. Run a test three times only when it failed alone.

Failures main already has are listed in `tests/e2e/known-failures.txt` (see "Known failures on main"): the runner
marks them and they do not fail the run, so do not run main again to check them.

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
npx wrangler dev --local --port 8787 --ip 127.0.0.1 --var FEED_DEBUG:1   # terminal 1: local Worker + rooms + feed
npm run test:e2e -- http://127.0.0.1:8787       # terminal 2
```

`sh tests/e2e/run.sh [BASE] [WORKERS]` is the same thing. It lists the failed checks and each skipped test with
its reason, and ends with `SUITE OK: tests: <n> passed, 0 failed, <n> skipped` (exit 0) or
`SUITE FAILED: tests: <n> passed, <n> failed, <n> skipped; …` (exit 1). Tests that failed in the pool and passed when
run again alone follow as `; flaky: <names>`; they count as passed and do not fail the run (see "Flaky tests").
Tests that failed only in checks listed as known failures on main follow as `; known: <name>(#<issue>)`.

| Setting | Argument | Environment | Default |
| --- | --- | --- | --- |
| Server under test | 1st | `E2E_BASE` | `http://127.0.0.1:8787` (at an address that is not local, writes to `/api/` over HTTP are held back: `helpers/liveGuard.mjs`) |
| Parallel workers | 2nd | `E2E_WORKERS` | `3` (each worker is a browser with a WebGL game; an idle 12-core M2 Pro takes 5-6, a busy or smaller machine fewer) |
| Output directory | | `E2E_OUT` | `tests/e2e/out` (gitignored) |
| Subset of tests | | `ONLY` | all, e.g. `ONLY="ghost\|shop"` |
| Poll timeout multiplier | | `E2E_SLACK` | `4` |
| Per-test time limit (s) | | `E2E_TEST_TIMEOUT` | `600` |

| All time limits times n | | `E2E_SLOW` | `1` |
| WebGL on the GPU or in software | | `E2E_RENDER` | `gpu` on macOS, `software` elsewhere |
| Draw every frame of a logic test in software WebGL | | `E2E_DRAW=all` | off: only screenshots and phone photos are drawn |
| Low graphics for every test | | `E2E_LOWGFX=1` | off (only the logic tests) |
| No audio device (null sink) | | `E2E_AUDIO=null` | off |
| Run a test that failed in the pool once more, alone, after the pool | | `E2E_RETRY` | `1` (`0`: no second run) |
| Start the shared world at this minute of the day (for a test that needs a set time of day; e.g. `20` = just after midnight) | | `E2E_WORLD_AT` | real world time |

Output: `<out>/<test>.log` per test, `<out>/summary.md` (the result table), `<out>/times.txt` (exit code and seconds per test, total), and
screenshots in `<out>/shots/<test>_<label>.png`; the next run of a test moves its pictures to `<out>/shots-previous/`.

To test a specific commit without touching your working tree, build it in a git worktree and start
`wrangler dev` from that worktree's `game/` directory; pass `--persist-to <dir>` to keep the server's state
(rooms, feed) out of the way.

## Held-back features

Every feature flag and its default is in `src/flags.ts`. A test whose feature is off in the build prints
`SKIP … _ENABLED is off in this build` (`skipFlagOff()` in `lib.mjs`). To test a held-back feature, switch it
on for that build only, without editing the source:

```sh
VITE_FLAGS=<name> npm run build                  # or: npx vite build --bypass-lock --outDir <dir>
ONLY="<its tests>" npm run test:e2e -- http://127.0.0.1:8787
```

`VITE_FLAGS` takes flag names (the constant without `_ENABLED`, in lower case), `-name` turns one off, and an
unknown name fails the build. The build prints `VITE_FLAGS overrides: …` and the game logs
`[flags] built with VITE_FLAGS=…` in the console. Overrides reach the client only; the local Worker runs the
defaults, so an override build does not cover a flag's server half. On the dev server (`npm run dev`, never for
these tests) `?flags=<name>` does the same per page load. A plain `npm run build` ignores both.

`tools/run-e2e.sh --affected` (so `test:pr`) does this itself: when the change edits an off flag in `src/flags.ts` and
a test names it in a `// flag:` header line, those tests run a second time against a build with the flag on.

## Sharing a machine

`sh tests/e2e/gate.sh <command>` runs a browser script once enough of the machine-wide browser slots are free
(`E2E_GATE_SLOTS`, default 5). A look script takes one slot (`look.mjs` and the shader check `art-shaders.mjs`, which goes through the gate by itself, take them all on software WebGL, so those run one at a time; on a graphics card the shader check takes one per browser it opens, three without `--style`); a suite run (`npm run test:e2e -- <base> <workers>` or
`run.sh`) takes one per worker, all at once. Waiters queue: one goes ahead only when the free slots also cover
everyone who has waited longer, so a suite is not starved by look scripts. The gate says when a command starts to wait and how long it waited. `E2E_GATE_LIMIT=300` in
front ends the command after 300 seconds, counted from when it gets its slots, says so and exits 124; `timeout` around the gate would count the wait too. Use it for every script that
opens a browser when more than one person or agent tests on the same machine.

## Looking at the game

`tests/e2e/look.mjs` opens one browser, enters the game and visits one or more places, taking a screenshot and
frame measurements at each. It is not a test: it prints one line of JSON per stop and exits 1 on page errors.
Run it through the gate, against a frozen build and your own server (the `look` skill has the details):

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8787 /tmp/look --at square --shot square --perf 5 --roots
```

Options: `--at <place|x,z>[@yaw=,dist=,pitch=,cam=x/y/z/lookX/lookY/lookZ]` (repeat for several stops; places are `square`, `hotel`,
`frontslope`, `summit`, `mainroad`, `liftbottom`, `statue`), `--yaw`, `--dist`, `--pitch`, `--time HH:MM`,
`--venue <id>[:<point>]` (repeat; inside a venue), `--weather clear|overcast|lightsnow|snow|heavysnow`, `--low`, `--phone`, `--flags=a,b` (only on a dev server; a frozen build needs
`VITE_FLAGS`), `--shot <name>` (repeat for several pictures, each with its own `--do`, `--time`, `--weather` and `--cam`), `--hide`, `--only` and `--crop` for one picture, `--no-hud` for all, `--tree spruce|snow|pine|birch[@dist=m]` (a lone tree near the `--at` before it, from that far), `--perf <seconds>` (with `--uncapped` for no 60 fps limit), `--settle <frames>` and `--roots` to measure how many calls and
triangles each top-level scene root contributes. `--front` looks at the avatar's face (also `@front=1` on one stop),
and `--do "<js>"` (repeatable) runs an expression with `L` = `window.__levi` at each stop before the picture, for
example `--do "L.commands.push({type:'teleport',x:0,z:0,yaw:0})"`; what it returns is printed under `do`. On software WebGL
(a cloud container) it draws only the frames the picture needs, so a stop takes about a minute; `--perf` and `--roots`
need every frame and are slow there. The Playwright click timeout is raised to 120 s: its old 30 s failed at the
character creator's Create button (#369).

Server and script notes that apply to every script here: a build served by `npx wrangler dev --local --port 8787` or
`npx vite preview --port 8787` must exist first (`npx vite build`); a scratch script run with `run.sh --one <name> low
<file>` needs the `// e2e: <name> <low|full>` header on its first lines, and `E2E_OUT` need not exist (`shot()` and
`run.sh` create it).

`tests/e2e/touch-audit.mjs` is an opt-in phone audit, not part of the suite: it visits every touch mode at several phone
sizes, dumps the visible buttons and flags blank, off-screen and overlapping ones. Run it through the gate with a dev
server up (`sh tests/e2e/gate.sh node tests/e2e/touch-audit.mjs`); `WK=1` uses WebKit for full-size shots, and
`E2E_SCALE=2` is very slow on software WebGL.

## Run one test

```sh
ONLY=shop npm run test:e2e -- http://127.0.0.1:8787
cat tests/e2e/out/shop.log
```

Or directly, without the runner (no private room, full graphics, plain log lines):

```sh
cd tests/e2e && E2E_BASE=http://127.0.0.1:8787 node tests/shop.mjs
```

## The tests

Only critical player flows have E2E tests (see [docs/agent-testing.md](../../../docs/agent-testing.md)); a new feature gets unit tests instead.

Each script's own header says what it checks. `node jobs.mjs list` prints the jobs (name, graphics tier, script) in the order the suite runs them. There is no table to keep: a new test adds only its own file.

## Local-only

The suite does not run on GitHub Actions: a standard hosted runner has no GPU, so Chromium draws WebGL
with SwiftShader at a few frames a second, the simulation falls behind real time, and the tests time out (the
profile screen's click and the intro alone took minutes; WebKit drew 3 frames in 5 s).

The software-rendering settings are still here for a machine without a GPU (slow, but it works):

- `E2E_RENDER=software`: Chromium draws WebGL with SwiftShader (`--use-angle=swiftshader
  --enable-unsafe-swiftshader`); every Chromium page then gets a device pixel ratio of 0.5 (`E2E_SCALE`).
- A logic test (`low` in its `// e2e:` line) in software WebGL draws only the frame each `shot()` shows and the frame a
  phone photo copies; every other frame, the title screen included, runs everything but the draw. Drawing is about 90%
  of a frame there, so this makes the simulation several times faster (a 4-core cloud container: 0.3 → 2-7 frames a
  second), and a start takes ~17 s instead of ~28 s (no shader compile for a first frame). `E2E_DRAW=all` draws every frame. Visual (`full`) tests draw every frame unless `E2E_LOWGFX=1` makes them logic tests.
- `E2E_LOWGFX=1`, `E2E_SLOW=4` (every time limit times four), `E2E_AUDIO=null` (no sound device), `E2E_RETRY=1`.

A test that cannot mean anything on the machine prints `SKIP <reason>` and stops (`skip()` in `lib.mjs`):
`ios` when WebKit has no WebGL 2 there, and a test that measures real time when the game draws fewer than 10 frames a
second (`needRealTime()`). A skip is listed with
its reason and counted as skipped in the summary; it is never counted as a pass.
A test that goes on but leaves some of its checks out prints `skipPart("<why>: <what>")` for each part, never
`check(true, "… skipped")`: the suite lists every one and ends its line with `skipped parts: <test>(<n>)`.

```sh
E2E_RENDER=software E2E_LOWGFX=1 E2E_AUDIO=null E2E_SLOW=4 E2E_WORKERS=1 npm run test:e2e -- http://127.0.0.1:8787
```

### Flaky tests

A test that fails in the pool is run once more, alone, on a fresh room, after the pool has finished (`E2E_RETRY=0`
turns this off). If the second run passes, the test is listed as `flaky: <names>` at the end of the summary line, and the
summary shows the checks that failed the first time (its first log is kept as `<test>.try1.log`). A flaky test counts
as passed and does not fail the run; one that failed in the
pool and skipped alone counts the same, and one that fails alone too is a real failure. A flaky test is deleted (the test, or only its flaky check) in its own pull request; do not raise the retry count.

### Known failures on main

`tests/e2e/known-failures.txt` lists checks that fail on `main`, one per line with the open issue about it and a
regular expression over the text of its `FAIL` line. An entry marked `software` was seen only with software WebGL
and is left out of a GPU run. A test that ended with its verdict or the watchdog and whose every `FAIL` line is
listed for it is a known failure: it is counted as `known failures on main` in the summary, not run again alone, and does not fail the
run (exit 0); its `FAIL` lines are still printed. One unlisted `FAIL` line, a crash or a missing verdict makes it a
real failure as before, and a test that failed in the pool in an unlisted check and only in listed ones alone is
reported as flaky with its first run's output. When a listed check holds, the run prints `known failure did not occur: …`: if the issue's
fix has merged, take the entry off the list. `E2E_KNOWN=/dev/null` counts every failure.

So a failure that is not on the list is not on `main`'s list of known problems: treat it as caused by the change
unless a run of the same test on a build of `main` fails the same way. Then file an issue and add the entry in
its own small pull request, so the next branch does not have to find it out again. The pull request that fixes a
known failure removes its entries; the list should stay close to empty. `node tests/known-failures-unit.mjs` checks
the matching and that every entry names a test with an `// e2e:` header.

## How it works

- `run.sh` runs the job list (read from the script headers by `jobs.mjs`, longest tests first by the times of the last runs, kept in `node_modules/.cache/e2e-times.txt`) through a pool of workers (`xargs -P`), then gives the
  verdict: a test passed only if it exited 0, printed no line starting with `FAIL`, at least one `PASS` line, and
  ended with `ALL OK`. One that exited 0 after `SKIP <reason>` is skipped; anything else (a non-zero exit, or exit 0
  with no verdict) failed in the pool and runs once more alone; its verdict is that second run's.
- `preload.mjs` is loaded into every test with `node --import`. It gives each test its own multiplayer room
  (`&room=`), makes `page.goto` wait for the response instead of the load event, stamps log lines with the
  elapsed seconds, and stops a test that hangs. Tests marked `low` in their `// e2e:` line (logic tests) also get
  `&lowgfx=1` and redraw at 20 fps, which keeps many browsers on one GPU usable; `full` tests render normally.
- `lib.mjs` has the shared steps: `boot()` (title, character, skip the intro), `until()` (poll a condition in
  the page), `simWait()` (wait on sim time), `worldTo()` (move the world clock), `check()`, `shot()`, `finish()`.

## Writing a test

- Wait for conditions, not for time: `await until(page, () => window.__levi.state.…)`. Fixed sleeps make the
  suite slow on a quiet machine and flaky on a busy one. `until()` gives `null` instead of throwing when its time runs out; turn its result into a `check()`. It throws only for a number passed where the function's argument goes with no timeout after it (`until(page, fn, 60000)`), and on a seeded page.
- When something has to happen for a while (a key held, the world left to run), wait on sim time, not wall time:
  `await simWait(page, 1.5)` returns once the game's simulation has run 1.5 s, however slowly the machine draws;
  a sim that does not run (paused, or a stalled page) throws, so the test fails with "the sim stalled".
  `window.__levi.simClock.ticks` counts the fixed sim steps; a function pushed onto `window.__levi.simClock.probes`
  runs on every step (take it off again when done), for recording something that lasts only a few steps.
  `untilSim(page, fn, arg, seconds)` is `until()` with its limit in sim seconds, for what the game does in its own time
  (a taxi driving up, a ride).
- A long stretch of sim time can run faster: `window.__levi.timeScale(4)` runs four frames of the same length for
  every drawn one, so the sim takes exactly the steps it takes at real time (a time-scale test used to check this). The extra
  frames do not send the player's state to the room. Time such a stretch with `simWait`, and set the scale back to 1
  for anything read on drawn frames or in wall time: the prompt line, a sampler on `requestAnimationFrame`, the
  shared world clock, network round trips.
- The page exposes debug handles with `?debug`: `window.__levi` (state, commands, world, npcs, …),
  `window.__leviNet`, `window.__leviClock`, `window.__leviAudio`.
- A phone notification is cleared the moment its app is open (`clear(app)` in `src/ui/notif.ts`), so a player
  with the phone open on Frostagram never shows a feed item in `window.__leviNotif.items` or a banner in its `log`.
  Close the phone, or be on another app, before waiting for a banner.
- Online, `state.time` follows the shared world clock (one game day per 24 real minutes). Use `worldTo()` to
  get a time of day; writing `state.time` only works offline.
- The Frostagram feed is one store for all rooms and a dev server keeps it between runs. It allows one post
  per 30 s per player (feed key) and, in production, one per 10 s per IP address. Every local test player has the same
  address, so the worker for the suite is started with `--var FEED_DEBUG:1`, which lifts the per-network limits
  (`worker/feedLimits.ts`); the per-player ones stay.
- End with `await finish(browser)`. Start the script with the `// e2e: <name> <low|full>` line and one `// covers: <path>` line per file it covers (see jobs.mjs); nothing else is edited, so parallel branches adding tests do not conflict.
- Let exceptions through. `lib.mjs` turns an uncaught throw or an unhandled rejection into a `FAIL exception:` line
  with the stack, screenshots the pages still open, closes the browser and exits 1. A test that wraps its body in a
  top-level `try` hands the exception over with `catch (e) { await exception(e); }`; a bare `try { … } finally {
  await finish(browser); }` would exit 0 and hide it (`tests/e2e-harness-unit.mjs` checks this).
- Keep a test (one job) under about a minute: the suite's wall time is never shorter than its longest job. A long
  test is split into parts that each boot their own state (teleports, debug handles, the clock offset) instead of
  relying on an earlier part: name them `<test>-<part>` in `tests/` and in the `// e2e:` line, so `ONLY=<test>` still runs
  them all, and put the shared setup in `helpers/<test>.mjs`. A check the old test made once stays a PASS line in
  exactly one part; the other parts guard what they rely on with `need()` (`helpers/part.mjs`: a FAIL line only when
  it does not hold), so the number of checks stays the same.

## Measuring performance and the built world

- `power-bench.mjs <url> <label> --vs <url B> [--rounds 2]` compares two builds fairly: both stay open in tabs and every scene is measured on A and B in turn, with the load average beside each row. Run it on a real GPU.
- `render-bench.mjs <url> <out dir> <label> --style kunta --dpr 2 --at "square;ski;drive"` measures one art style standing, skiing and driving on a real GPU (it stops on software WebGL unless given `--software`). It prints the load average, the median, the 90th and 95th percentile, the worst frame, the share over 16.7 ms and the pixel ratio and size drawn beside each stop's frame times. `--venue "v39;v12:bar"` measures inside rooms, alone or together with `--at`. `--dpr` is the screen's ratio, 1 when left out: a MacBook has 2, of which the high tier draws 1.5. `--seed 1` draws the same scene in every run, for comparing two builds at standing stops. `--aurora` holds strong northern lights in a clear night sky and looks up at them (outdoor standing stops only). Every stop, except on software WebGL without `--shaders`, lists the shaders built during it, what asked for each and, except while the player gets up to speed, how long that frame was; one built during a ski run is a hitch and fails the run (shadows and phones excepted). `--shaders --at ski --style kunta --seconds 45` checks just that, without a graphics card, in about two minutes; more seconds ski further.
- `tools/profile-load.sh` builds the game unminified, loads it up to the title screen and prints inclusive and self times under `loadWorld`.
- `world-hash.mjs <url A> <url B>` (or `<url> out.json`, then `--diff a.json b.json`) proves a world-pipeline or world-build change left the finished world identical, ignoring the lift carriers and chair bubbles, window people, tree impostors, kota fire and snowfall that move between any two loads. It builds the Painted world unless `--style kunta` asks for Comic strip, so a change to drawn things needs a run in each. Serve two builds (`npx vite build --bypass-lock --outDir`, then a static server on each) and expect `WORLD UNCHANGED`. `--engines <url>` loads one build in Chromium and in WebKit instead and compares only counts and positions, not looks.
