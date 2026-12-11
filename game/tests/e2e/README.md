# End-to-end tests

Playwright scripts that play the built game against a running server (Worker + Durable Objects), the way a
player would: two browsers for the multiplayer tests, WebKit with an iPhone profile for the iOS smoke test.
Each test prints `PASS …` / `FAIL …` lines and ends with `ALL OK` or `SOME FAILED`; the runner adds them up.

It runs by hand on a machine with a GPU, once per pull request while review is in progress, and before
a release. It does not run in GitHub Actions.

## Which tests to run

Each stage runs its tier once (the tiers are in `CLAUDE.md`, "Checks before you open a pull request"):

- **A pull request:** run `npm run test:pr` from `game/`. It runs T0 and the affected tests plus smoke while
  independent review is running. Merge immediately once the local checks and review pass.
- **A blocking review fix:** run `npm run test:fix -- <reviewed-commit>`. T0 runs again and only tests mapped
  to the fix delta run, without smoke.
- **A release:** the affected tests since the last release tag plus the smoke set, then the live sanity check.
- **The full suite:** only when the owner asks for it. It is not run routinely, not daily and not with the first
  release of the day. When the harness (`run.sh` beyond its job lists, `gate.sh`, `lib.mjs`, `preload.mjs`), the
  sim step (`src/sim/index.ts`, `src/sim/state.ts`) or the world pipeline (`tools/`, `public/world/`, the world
  loader) changed, `test:affected` prints `FULL`: run the tests whose files changed plus the smoke set, and say in
  the pull request that the full suite was not run. Turning on a flag runs that feature's tests.

`npm run test:affected [base]` picks them. It compares `<base>...HEAD` (default `origin/main`; give the last
release tag for a release) plus anything not yet committed, prints each test with the files that chose it, and
ends with one of:

- `ONLY="…"`: run those, e.g. `ONLY="sledhill-run|sanity|ios|touch|feed|social" npm run test:e2e -- <base> 3`;
- `FULL`: the harness, the sim step or the world pipeline changed; do not run the whole suite unless the owner asked, run the tests whose files changed plus the smoke set;
- `NONE`: nothing for this suite (documents, rules or unit tests).

The map is [covers.json](covers.json): each test's job name, its script and the files it covers (a path ending
in `/` covers the folder). The shared files (`main.ts`, `net/index.ts`, `net/protocol.ts`, `sim/types.ts`,
`ui/screens.ts`, `worker/room.ts` and a few more) get the smoke set plus the few tests listed for each (`flow`
and `timescale` for `main.ts`; `pvp` and `sledhill-mp` for the network and the room), a flag turned on in `src/flags.ts` gets the
tests listed for it, and a changed test script or helper gets the tests that use it. A change to `run.sh` that
only adds or removes job lines gets the jobs it adds; any other change to it prints `FULL`. A file the map does not
know is listed with the smoke set: add it to the test that covers it. `node tests/covers-unit.mjs` (part of
`npm run test:unit`) fails when a test has no entry, a mapped path is gone or a job name differs from `run.sh`.

One run per stage: the runner runs a test that fails in the pool once more alone by itself (see "Flaky tests").
Failed in the pool and passed alone means flaky: report it with its first run's output (`<test>.try1.log`) and fix
it; do not run it again to prove it. Run a test three times only when it failed alone.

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
npx wrangler dev --port 8787 --ip 127.0.0.1 --var FEED_DEBUG:1   # terminal 1: local Worker + rooms + feed
npm run test:e2e -- http://127.0.0.1:8787       # terminal 2
```

`sh tests/e2e/run.sh [BASE] [WORKERS]` is the same thing. It lists the failed checks and each skipped test with
its reason, and ends with `SUITE OK: tests: <n> passed, 0 failed, <n> skipped` (exit 0) or
`SUITE FAILED: tests: <n> passed, <n> failed, <n> skipped; …` (exit 1). Tests that failed in the pool and passed when
run again alone follow as `; flaky: <names>`; they count as passed and do not fail the run (see "Flaky tests").
Tests that failed only in checks listed as known failures on main follow as `; known: <name>(#<issue>)`.

| Setting | Argument | Environment | Default |
| --- | --- | --- | --- |
| Server under test | 1st | `E2E_BASE` | `http://127.0.0.1:8787` |
| Parallel workers | 2nd | `E2E_WORKERS` | `3` (each worker is a browser with a WebGL game; an idle 12-core M2 Pro takes 5-6, a busy or smaller machine fewer) |
| Output directory | | `E2E_OUT` | `tests/e2e/out` (gitignored) |
| Subset of tests | | `ONLY` | all, e.g. `ONLY="feed\|pvp"`; `ONLY=ride` runs every `ride-*` part, `ONLY=ride-ends` one part |
| Poll timeout multiplier | | `E2E_SLACK` | `4` |
| Per-test time limit (s) | | `E2E_TEST_TIMEOUT` | `300` |

| All time limits times n | | `E2E_SLOW` | `1` |
| WebGL on the GPU or in software | | `E2E_RENDER` | `gpu` on macOS, `software` elsewhere |
| Draw every frame of a logic test in software WebGL | | `E2E_DRAW=all` | off: only screenshots and phone photos are drawn |
| Low graphics for every test | | `E2E_LOWGFX=1` | off (only the logic tests) |
| No audio device (null sink) | | `E2E_AUDIO=null` | off |
| Run a test that failed in the pool once more, alone, after the pool | | `E2E_RETRY` | `1` (`0`: no second run) |
| Start the shared world at this minute of the day (clock2 only; e.g. `20` = just after midnight) | | `E2E_WORLD_AT` | real world time |

Output: `<out>/<test>.log` per test, `<out>/summary.md` (the result table), `<out>/times.txt` (exit code and seconds per test, total), and
screenshots in `<out>/shots/<test>_<label>.png`.

To test a specific commit without touching your working tree, build it in a git worktree and start
`wrangler dev` from that worktree's `game/` directory; pass `--persist-to <dir>` to keep the server's state
(rooms, feed) out of the way.

## Held-back features

Every feature flag and its default is in `src/flags.ts`. A test whose feature is off in the build prints
`SKIP … _ENABLED is off in this build` (`skipFlagOff()` in `lib.mjs`). To test a held-back feature, switch it
on for that build only, without editing the source:

```sh
VITE_FLAGS=equip npm run build                  # or: npx vite build --outDir <dir>
ONLY="<its tests>" npm run test:e2e -- http://127.0.0.1:8787
```

`VITE_FLAGS` takes flag names (the constant without `_ENABLED`, in lower case), `-name` turns one off, and an
unknown name fails the build. The build prints `VITE_FLAGS overrides: …` and the game logs
`[flags] built with VITE_FLAGS=…` in the console. Overrides reach the client only; the local Worker runs the
defaults, so an override build does not cover a flag's server half. On the dev server (`npm run dev`, never for
these tests) `?flags=equip` does the same per page load. A plain `npm run build` ignores both.

## Sharing a machine

`sh tests/e2e/gate.sh <command>` runs a browser script once enough of the machine-wide browser slots are free
(`E2E_GATE_SLOTS`, default 5). A look script takes one slot; a suite run (`npm run test:e2e -- <base> <workers>` or
`run.sh`) takes one per worker, all at once. Waiters queue: one goes ahead only when the free slots also cover
everyone who has waited longer, so a suite is not starved by look scripts. The gate logs how long the command waited. Use it for every script that
opens a browser when more than one person or agent tests on the same machine.

## Looking at the game

`tests/e2e/look.mjs` opens one browser, enters the game and visits one or more places, taking a screenshot and
frame measurements at each. It is not a test: it prints one line of JSON per stop and exits 1 on page errors.
Run it through the gate, against a frozen build and your own server (the `look` skill has the details):

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8787 /tmp/look --at square --shot square --perf 5 --roots
```

Options: `--at <place|x,z>[@yaw=,dist=,pitch=]` (repeat for several stops; places are `square`, `hotel`,
`frontslope`, `summit`, `mainroad`, `liftbottom`), `--yaw`, `--dist`, `--pitch`, `--time HH:MM`,
`--weather clear|snow|overcast`, `--low`, `--phone`, `--flags=a,b` (only on a dev server; a frozen build needs
`VITE_FLAGS`), `--shot <name>`, `--perf <seconds>`, `--settle <frames>` and `--roots` to measure how many calls and
triangles each top-level scene root contributes.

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
| `ride-basic` | `ride-basic.mjs` | (ride) Riding a reindeer offline: mount (the dice forced), trot / gallop speeds, slow turns, wire code, the "get off" prompt, bucked off and back in the herd |
| `ride-smart` | `ride-smart.mjs` | (ride) The smart animal: galloping into a wall throws (forced), no throw at a trot, village gallop throws per minute before / after (scripted, seeded) |
| `ride-ends` | `ride-ends.mjs` | (ride) Interruptions (punch, crash, police, conga, teleports, vehicle, ice, blackout) end a ride cleanly; bolting / rodeo mounts |
| `ride-herds` | `ride-herds.mjs` | (ride) The paddock herd (Antti's fee, homesick, walks home, fence jump), the forest herder's herd |
| `ridetch` | `ride-touch.mjs` | (ride) Riding on a phone (iPhone 13 profile): mount layout, stick walk / trot thresholds, GALLOP button, steering, whoa, `setGait()` |
| `police` | `police.mjs` | Brawl heat calls the police: the van arrives, officers chase; running away |
| `sanity` | `sanity.mjs` | Minimal HUD, skis as inventory, downhill skiing, driving on snow |
| `settings` | `settings.mjs` | Sound & settings and Help at 1280×720: the panel fits in the window, Esc (also with a select focused), the speaker button and a click outside close it, the keys work again afterwards (Space does not reopen it, H opens Help), Help closes by Esc and by click, every text in both at WCAG AA contrast |
| `music` | `conga-music.mjs` | Conga tune for two clients: fade in/out, same beat phase, kick window, indoor ducking |
| `sledhill-run` | `sledhill-run.mjs` | (sled) Sled hill, offline: a toboggan from the rack (on the wire), sit at the gate, push off, speed trap, run-out, stand up with the sled; heels in is slower |
| `sledhill-tube` | `sledhill-tube.mjs` | (sled) A snow tube spins (on the wire), a fence spill (the empty sled slides on), a pile-up with a sitter in the lane, sledding on a ski piste: warned, then fined |
| `sledhill-kids` | `sledhill-kids.mjs` | (sled) A kid along on the back, a race against a kid; around the hill NPC skiers, traffic and lift riders still run |
| `sledhill-flow` | `sledhill-flow.mjs` | (sled) The hill's NPCs over 90 sim s (= 90 game minutes, 11:00-12:30), played at time scale 4: at least 5 through the speed trap, no jam in the run-out, loose sleds picked up |
| `sledhill-mp` | `sledhill-mp.mjs` | (sled) Two players on tubes: each sees the other's sled, they bump |
| `clock` | `clock.mjs` | Shared world clock: same time of day, no time skips online, day rollover; offline skips |
| `flow` | `flow.mjs` | New player, full graphics: title, character, intro plays, Space skips it, populated village |
| `loading` | `loading.mjs` | Loading: visible real stages, desktop and phone layout, animation and reduced-motion mode |
| `title-intro` | `title-intro.mjs` | Watch the intro from the title, full graphics: I starts it, Space skips it, back on the title with storage, sim state, clock and connection unchanged; a click replays it, a stretch plays unskipped and it ends by itself; then the same by tap on a phone in landscape |
| `title-hotel` | `title-hotel.mjs` | Start at the hotel from the title, full graphics: a trip saved far away resumes at the hotel's door with K (money, quests, items as saved), the other player in the room only sees the arrival there; refused with its reason while wanted and from a vehicle; then by tap on a phone in landscape |
| `conga` | `conga.mjs` | Conga line for two clients: start, join, follow, leave, stop |
| `climb` | `climb.mjs` | (climb) Climbing: vault a fence, leap + hang + pull up onto a parked car, stand on it, walk off, a tall wall only gets a slap; B sees A up on the car |
| `jump` | `jump.mjs` | The charged jump through the real keyboard, on foot and on skis: holding Space never jumps (2 s, key repeat), letting go jumps once at the cap; a blur or Help opened while held drops it. Unit checks for the rest (tap level, hold lengths, the cap, mode changes): `node tests/jump-unit.mjs` |
| `timescale` | `timescale.mjs` | The debug time scale, offline: k = 1 keeps real time and k = 4 runs about four times as fast; a fall played tick by tick ends identically at both, a paddock reindeer walking home on frame time ends within 0.3 m, and back at k = 1 the sim keeps real time again |
| `climb2-hop` | `climb2-hop.mjs` | (climb) A bench: Space beside it hops, facing it standing still hops, W + Space vaults; drunk vaults fail sometimes, never stuck |
| `climb2-car` | `climb2-car.mjs` | (climb) A scripted moving car: no steal prompt on the roof, carried along, thrown off by braking / a hard turn, knocked down on the roof / shoved off it |
| `climb2-top` | `climb2-top.mjs` | (climb) A bus-sized top (ride, thrown off when it swings round), a bonnet slide, a snowy pitched roof drunk |
| `roofstairs` | `roofstairs.mjs` | (roofstairs) Up a stair tower with W onto its roof (another player sees you up there), up the hotel's wall ladder with Space (the other player sees you climb it), up a cabin's ladder onto its roof walkway and back down it. |
| `bus-line` | `bus-line.mjs` | (join) Ski bus line: the coach stands at a shelter at the timetable time on two clients within a second, A boards with E, rides, gets off at the next stop at the right place, B sees A seated moving with the coach. |
| `bus-torch` | `bus-torch.mjs` | (join) Torchlight descent: A takes a torch at the top, B sees it lit, a fall puts it out. |
| `social` | `social.mjs` | (social) NPC invite forced yes / no, the companion follows and leaves, Hold E opens the NPC choice wheel (Esc closes it), a drink given to an NPC; two players: a drink moves exactly once (E pressed twice), an ignored €10 offer lapses with nothing moved; bribing the poliisi: refused (fine numbers) and serious offence (arrest) |
| `meetup` | `meetup.mjs` | Meet-up, two players: B invites A and A says no and mutes B (Shift+K): B hears "can't right now" and cannot taxi / beam to A, still not after reloading, and B's ping puts no taxi / beam line on A's screen; A invites B, B accepts (U), the prompt line offers taxi and beam, the first B only asks and the second B beams next to A for €60 and A sees it; A's "meet me here" ping gives B a taxi / beam line, at a parked car the B key stays the car's (no beam, nothing paid), and U books the taxi; a taxi booked from the phone's Together row follows A when A moves; A leaves the room and B's taxi drives off with nothing paid. Unit checks for the taxi's moving drop and refund: `node tests/meetup-unit.mjs` |
| `voice` | `voice.mjs` | (voice) proximity voice chat, privacy: (voice2) everyone listens by default with no microphone and no dialog, the first T press asks for the mic, no signalling or credentials while far apart, offer / answer when close, every SDP on the wire relay-only (no host / srflx / mDNS, raddr blanked), every RTCPeerConnection relay-only, push-to-talk lights the mic chip and B hears A and sees the speaking mark over A's name tag, a muted player gets no connection / audio element, voice off stops the mic (track "ended") and the server refuses signalling. Needs a TURN relay: with no `VOICE_DEV_TURN` on the dev worker the server answers "unavailable" and the test SKIPs after checking that, and after checking the speaking mark with a simulated received level (a click does not show it, a short pause does not flicker it, it goes when the voice stops, it is at least 5 % of the window height). Unit checks without a browser: `node tests/voice-unit.mjs`, `node tests/voicespeak-unit.mjs` |
| `shotski` | `shotski.mjs` | Shot ski outdoors and at the bar (the Party group of the bar's wheel), full graphics |
| `choicewheel` | `choicewheel.mjs` | The choice wheel by key and by touch: a tap of E opens a quest giver, her pitch on the prompt line, Accept / Not now, Esc and the hub go back, a blocked Accept is answered on the prompt line, S + E commits, E with nothing highlighted leaves, the touch buttons step aside; a bar's counter: the wheel of groups (prices on the group slots), a kossu bought by number key and by tap and the same again with the wheel open, greyed out when the money runs short, Esc / the hub back, × leaves |
| `tuikku` | `tuikku.mjs` | (tuikku) Tuikkuu, two players: A walks up to the door and goes in with E, the window view is painted and on the glass, the food line is a wheel of groups, a munkki bought by key with the wheel staying open, E by a table sits on a chair and a step stands up; B on a phone sees A inside from the snow, goes in with the USE button, sees A in the room, buys a beer at the bar by tap, × leaves the bar; A leaves with E and B sees A gone from the room, B leaves by touch and sees A outside. Unit checks: `node tests/tuikku-unit.mjs` |
| `feed` | `feed.mjs` | Frostagram: post, live pill, like, rate limit, report, offline, delete |
| `feedcomments` | `feedcomments.mjs` | Frostagram comments, two players: A posts a snap; B opens its comment thread (empty), writes a comment with the keyboard (the phone stays open, nobody moves), the post counts 1; A, away from the phone, gets a "commented on your photo" banner, reads the comment and deletes it as the post's author (count back to 0). SKIP unless `feed_comments` is on (`VITE_FLAGS=feed_comments`). Unit checks: `node tests/feedcomments-unit.mjs` |
| `feedtags` | `feedtags.mjs` | Frostagram tags and post banners, three players: a muted author rings nothing, your own post nothing, a line waits while the phone is open; tagging a room-mate (Tab from the caption, then a number key), the tagged player's line names the author and goes before (and drops) the plain line, the others get the plain line, O opens the post with its tag; a second post at once is quiet; a row inserted without naming the tag column (the debug fill) loads. The migration of a database from before tags: `node tests/feedtags-unit.mjs`. Needs the worker started with `--var FEED_DEBUG:1` (three players posting from one address), else SKIP. Unit checks: `node tests/feedtags-unit.mjs` |
| `ios` | `ios.mjs` | WebKit + iPhone 13 profile: boots, renders on the phone budget, no errors |
| `clock2` | `clock-happenings.mjs` | Shared happenings and weather for clients on different trip days |
| `celeb` | `celeb-arrive.mjs` | A celebrity sighting that starts in full view, offline: the crowd walks in from out of sight (nobody pops up), the selfie is offered only at a drawn celebrity within 6 m, the marker follows the drawn celebrity. Unit checks for the route: `node tests/barwalk-unit.mjs` |
| `pvp` | `pvp.mjs` | Player hits player: hit lands, knock-down seen by the other client |
| `reconnect` | `reconnect.mjs` | Two players: a dropped connection resumes the same player with no leave or arrival seen, chat missed meanwhile arrives once, a player who never returns leaves after the 30 s grace, a closed page leaves at once |
| `touch` | `touch.mjs` | Chromium + iPhone 13 profile: touch layout and buttons |
| `sit` | `sit.mjs` | Sitting on a bench (seen by the other client, two sitters per bench) and a terrace chair (Hold E picks it up); the mölkky sign post blocks a walker |
| `molkky` | `molkky.mjs` | Nothing stands on the mölkky pitch (no tree, prop, pole, sign or snow bank between the line and the pins' scatter ground) and its sign stands beside it; a game of aimed and wild throws with the locals: whenever a throw settles, every pin stands on the ground in the field, inside nothing and apart from the others, and the mölkky lies inside nothing |
| `walkers` | `walkers.mjs` | Village walkers keep a walking pace: one knocked 15 m off the pavement and a friend left 10 m behind their group walk back instead of dashing, and no calm walker moves at a run |
| `sweepfix` | `sweepfix.mjs` | (sweepfix)(bum) Sweep fixes, offline: a long counter on the choice wheel from the keyboard (the shop's groups: arrows + Enter into Smokes & odds, Enter / W S + E buy and the wheel stays open in the group, Esc back then out), every failed light-up says so, Q = butt-slide only on a slope, Hold E gives up a slalom run, a reindeer derby heat keeps the camera steady (no bob, no jolt at the start banner) at ~15 fps, thrown out = refused at the door, the second E at a coat-check exit leaves, E gets you out of a hotel bed; bumming a cigarette (a smoker's prompt, asking twice refused, kids / poliisi never, an NPC asks you) |
| `things` | `things.mjs` | Warming up at a fire basket (coat chill falls faster than away from fires), the Rahaa ATM on the choice wheel (one withdrawal a day, the wheel stays open and Withdraw is greyed out after), the vending machine wheel (hand warmers, a jam thumped free), mailbox / outhouse / woodpile, a log on the fire (Hold E by a door or bench beside it, with and without the aurora), a notice board / slope map opens and closes |
| `drops` | `drops.mjs` | Two players: A drops a rifle and a beer from the equipment wheel (hold I, arrows, G), B picks both up with E (the rifle keeps its rounds, the beer its sips) and A sees them gone; both press E on a dropped shovel at once and the room gives it to exactly one |
| `knock` | `knock.mjs` | (knock) Knocking props over on foot and building snowmen, two players: G (shove) tips a bin and the other player sees it go over, F (jab) beheads a village snowman and V (kick) flattens it, a standing shove doesn't move a bench but one with a run-up does, three Hold E on open snow build a snowman the other player sees, it is solid, a kick flattens it on both screens |
| `snowball` | `snowball.mjs` | (snowball) Snowballs and Lumisota, two players: scoop, throw, the ball at the same place on both screens, the victim's client decides the hit, a tourist laughs it off, a Lumisota match with the same roster and score on both screens (full graphics: the ball is sampled every frame) |
| `daily` | `daily.mjs` | (daily) Daily challenges, two players: today's three + bonus, the Achievements app list, a pack + money per challenge, the all-three bonus, one room line, reload grants nothing again, the next day's list and streak |
| `radio` | `radio.mjs` | (radio) Radio Poronkusema for two clients: the same item / song / bar in one car and in a radio venue, K toggles, a crash cuts it, walking away stops it |
| `wxseason` | `weather-season.mjs` | (wx) (season) Two clients agree on the weather event and the season period: live, fast-forwarded into the next blizzard, and a ?date= override |
| `maps` | `maps.mjs` | The reworked minimap and big map, offline: M opens the big map centred on you, a mouse drag pans, the wheel zooms about the cursor, − / = and the − button zoom, arrow keys pan, the centre button and C come back to you, a click on a place opens its card and Set waypoint makes it the target; after M closes it, the minimap points at the target from its rim in the right direction with the distance, and steps aside while the phone is open. A hotspot's card offers Teleport, which puts you there; straight after it says it is recharging, and on a lift it says why not. At 22:00 both maps go dark (never under the open big map) and pale again by day. Then on a phone (iPhone 13 landscape): Menu → Map, a one-finger drag pans, a pinch zooms, the − and centre buttons, × closes; a small minimap beside the clock, clear of the touch buttons and the money plate, opens the big map when tapped and steps aside for the phone and a wheel. Unit checks: `node tests/maps-unit.mjs` |

## Local-only

The suite is local: a standard hosted runner has no GPU, so Chromium draws WebGL
with SwiftShader at a few frames a second, the simulation falls behind real time, and the tests time out (the
profile screen's click and the intro alone took minutes; WebKit drew 3 frames in 5 s).

The software-rendering settings are still here for a machine without a GPU (slow, but it works):

- `E2E_RENDER=software`: Chromium draws WebGL with SwiftShader (`--use-angle=swiftshader
  --enable-unsafe-swiftshader`); every Chromium page then gets a device pixel ratio of 0.5 (`E2E_SCALE`).
- A logic test (`low` in the job list) in software WebGL draws only the frame each `shot()` shows and the frame a
  phone photo copies; every other frame, the title screen included, runs everything but the draw. Drawing is about 90%
  of a frame there, so this makes the simulation several times faster (a 4-core cloud container: 0.3 → 2-7 frames a
  second), and a start takes ~17 s instead of ~28 s (no shader compile for a first frame). `E2E_DRAW=all` draws every frame. Visual (`full`) tests draw every frame unless `E2E_LOWGFX=1` makes them logic tests.
- `E2E_LOWGFX=1`, `E2E_SLOW=4` (every time limit times four), `E2E_AUDIO=null` (no sound device), `E2E_RETRY=1`.

A test that cannot mean anything on the machine prints `SKIP <reason>` and stops (`skip()` in `lib.mjs`):
`ios` when WebKit has no WebGL 2 there, `music` when there is no running audio clock, and `clock` and `music`
(they measure real time) when the game draws fewer than 10 frames a second (`needRealTime()`). A skip is listed with
its reason and counted as skipped in the summary; it is never counted as a pass.

```sh
E2E_RENDER=software E2E_LOWGFX=1 E2E_AUDIO=null E2E_SLOW=4 E2E_WORKERS=1 npm run test:e2e -- http://127.0.0.1:8787
```

### Flaky tests

A test that fails in the pool is run once more, alone, on a fresh room, after the pool has finished (`E2E_RETRY=0`
turns this off). If the second run passes, the test is listed as `flaky: <names>` at the end of the summary line, and the
summary shows the checks that failed the first time (its first log is kept as `<test>.try1.log`). A flaky test counts
as passed and does not fail the run; a test that fails alone too is a real failure, and so is one that failed in the
pool and skipped when run alone. A test that shows up as flaky more
than once is a bug in the test or the game: fix it, do not raise the retry count.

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
the matching and that every entry names a test in `run.sh`.

### The baseline of main

`.github/workflows/e2e-baseline.yml` runs the smoke set and every test named in `known-failures.txt` on `main` when
someone starts it (software WebGL, `E2E_SLOW=2` on a 2-core runner; it skips a commit that has a baseline), and records
the results on the `e2e-baseline` branch: `main.json` for the latest and `runs/<sha>.json` for each commit. Each
test has its `result` (`pass`, `flaky`, `skip`, `known`, `fail`, `crash`, `no-verdict`) and its `FAIL` lines;
`knownNotSeen` lists entries of `known-failures.txt` that held. Read it with
`gh api -H 'Accept: application/vnd.github.raw' 'repos/jannelaiho/LeviSimulator/contents/main.json?ref=e2e-baseline'`.

When a run of `tools/run-e2e.sh` fails, it runs `node tests/e2e/baseline.mjs compare <out>`, which reads the
baseline of the branch's merge base (or the latest) and prints, for each failed test, whether its failed checks also
fail on `main` (numbers in a `FAIL` line are ignored when matching). Use that instead of running `main` again.
`E2E_BASELINE_COMPARE=0` leaves the comparison out. It has no schedule, to spend Actions minutes only when needed:
start it with "Run workflow" (optionally `force`) or
`gh api -X POST repos/jannelaiho/LeviSimulator/actions/workflows/e2e-baseline.yml/dispatches -f ref=main`, which
`compare` prints when it has no baseline of the branch's base.

## How it works

- `run.sh` runs the job list through a pool of workers (`xargs -P`), longest tests first, then gives the
  verdict: a test passed only if it exited 0, printed no line starting with `FAIL`, at least one `PASS` line, and
  ended with `ALL OK`. One that exited 0 after `SKIP <reason>` is skipped; anything else (a non-zero exit, or exit 0
  with no verdict) failed in the pool and runs once more alone; its verdict is that second run's.
- `preload.mjs` is loaded into every test with `node --import`. It gives each test its own multiplayer room
  (`&room=`), makes `page.goto` wait for the response instead of the load event, stamps log lines with the
  elapsed seconds, and stops a test that hangs. Tests marked `low` in the job list (logic tests) also get
  `&lowgfx=1` and redraw at 20 fps, which keeps many browsers on one GPU usable; `full` tests render normally.
- `lib.mjs` has the shared steps: `boot()` (title, character, skip the intro), `until()` (poll a condition in
  the page), `simWait()` (wait on sim time), `worldTo()` (move the world clock), `check()`, `shot()`, `finish()`.

## Writing a test

- Wait for conditions, not for time: `await until(page, () => window.__levi.state.…)`. Fixed sleeps make the
  suite slow on a quiet machine and flaky on a busy one. `until()` never throws; turn its result into a `check()`.
- When something has to happen for a while (a key held, the world left to run), wait on sim time, not wall time:
  `await simWait(page, 1.5)` returns once the game's simulation has run 1.5 s, however slowly the machine draws;
  a sim that does not run (paused, or a stalled page) throws, so the test fails with "the sim stalled".
  `window.__levi.simClock.ticks` counts the fixed sim steps; a function pushed onto `window.__levi.simClock.probes`
  runs on every step (take it off again when done), for recording something that lasts only a few steps.
  `untilSim(page, fn, arg, seconds)` is `until()` with its limit in sim seconds, for what the game does in its own time
  (a taxi driving up, a ride).
- A long stretch of sim time can run faster: `window.__levi.timeScale(4)` runs four frames of the same length for
  every drawn one, so the sim takes exactly the steps it takes at real time (`timescale.mjs` checks this). The extra
  frames do not send the player's state to the room. Time such a stretch with `simWait`, and set the scale back to 1
  for anything read on drawn frames or in wall time: the prompt line, a sampler on `requestAnimationFrame`, the
  shared world clock, network round trips.
- The page exposes debug handles with `?debug`: `window.__levi` (state, commands, world, npcs, …),
  `window.__leviNet`, `window.__leviClock`, `window.__leviAudio`.
- Online, `state.time` follows the shared world clock (one game day per 24 real minutes). Use `worldTo()` to
  get a time of day; writing `state.time` only works offline.
- The Frostagram feed is one store for all rooms and a dev server keeps it between runs. It allows one post
  per 30 s per player (feed key) and, in production, one per 10 s per IP address. Every local test player has the same
  address, so the worker for the suite is started with `--var FEED_DEBUG:1`, which lifts the per-network limits
  (`worker/feedLimits.ts`); the per-player ones stay.
- End with `await finish(browser)`, add the test to the job list in `run.sh` and give it an entry in `covers.json`.
- Let exceptions through. `lib.mjs` turns an uncaught throw or an unhandled rejection into a `FAIL exception:` line
  with the stack, screenshots the pages still open, closes the browser and exits 1. A test that wraps its body in a
  top-level `try` hands the exception over with `catch (e) { await exception(e); }`; a bare `try { … } finally {
  await finish(browser); }` would exit 0 and hide it (`tests/e2e-harness-unit.mjs` checks this).
- Keep a test (one job) under about a minute: the suite's wall time is never shorter than its longest job. A long
  test is split into parts that each boot their own state (teleports, debug handles, the clock offset) instead of
  relying on an earlier part: name them `<test>-<part>` in `tests/` and in the job list, so `ONLY=<test>` still runs
  them all, and put the shared setup in `helpers/<test>.mjs`. A check the old test made once stays a PASS line in
  exactly one part; the other parts guard what they rely on with `need()` (`helpers/part.mjs`: a FAIL line only when
  it does not hold), so the number of checks stays the same.
