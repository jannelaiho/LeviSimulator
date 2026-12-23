# Running tests safely

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

Read this before starting a browser script or `test:pr`. Which tests: [agent-testing.md](agent-testing.md); the gate:
[agent-testing-pr.md](agent-testing-pr.md).

Headless browsers are heavy on this game, and several agents may share one machine:

- **Start every script that opens a browser through the gate:** `sh tests/e2e/gate.sh node my-look.mjs`. It
  waits for one of a few machine-wide slots. The suite runner counts as one script; give it 2 or 3 workers where browsers render on the GPU, and 1 on software WebGL (see "Workers on 4 cores").
- Name a throwaway script `game/tests/e2e/zz-<name>.mjs`: git and Biome ignore those, so it finds the helpers there and does not stop `tools/open-pr.sh` or `test:pr`.
- Launch Chromium with `--use-angle=metal --ignore-gpu-blocklist --enable-gpu` on macOS; without them it
  renders on the CPU.
- Use `&lowgfx=1` unless you are judging looks. One browser per script; a multiplayer look opens its two or
  three clients in that one browser. Always close it, and check nothing of yours is left running.
- Test a frozen build (`npx vite build --bypass-lock --outDir <your own directory>`), never a hot-reloading dev server and
  never another checkout's `dist`.
- Start a server you will have to stop with `node` itself, from `game/`, so that `kill $!` stops it:
  `node node_modules/vite/bin/vite.js preview …` or `node node_modules/wrangler/bin/wrangler.js dev …`. Killing the
  `npx` wrapper of `vite preview` or `wrangler dev` leaves the server on its port, and the next try talks to the old one.
- To compare two builds, give each its own server. A second `npx vite preview` refuses to start without
  `--bypass-lock`: `npx vite preview --outDir <the other build> --host 127.0.0.1 --port <another port> --strictPort --bypass-lock` (without `--host` a Mac listens on IPv6 only, and `127.0.0.1` is refused).
- Prove logic with a unit test where that shows the same thing.
- Memory growth (a leak no unit test sees): `sh tests/e2e/gate.sh node tests/e2e/look-growth.mjs <url>` prints what a phone and a computer hold at the title screen and after each round of places (`--rounds 20` for a long run), and exits 1 when a later round grew by more than `--limit` MB.

**Detached start.** A cloud shell call stops at 600000 ms, and a full `test:pr` can take longer. Start it detached from `game/` and wait for it in the same turn: `nohup npm run test:pr -- --log /tmp/test-pr.log > /tmp/test-pr.out 2>&1 &` (plain `nohup` works on Linux and macOS; `setsid` is Linux only), then block on the log with the wait loop below, as often as it takes. Do not end the turn while it runs.

**Stopping a run.** `npm run test:pr -- --stop`, from `game/` of the same checkout or worktree, ends your run with everything it started (build, Worker, browsers, runner slot). Do not kill the noted process id: that ends only `npm` and leaves the run going.



**One-off script through the runner.** `tools/run-e2e.sh --script PATH [--gfx low|full]` runs one uncommitted script through the same build, Worker, lock and gate as a listed test, with no header and no change to `tests/`. The script imports the helpers as `../lib.mjs`, like the ones in `tests/` (the runner copies it beside `tests/` for the run and removes the copy). `--tests '<regex>'` instead runs committed scripts whose `// e2e: <name> <low|full>` header name matches. Take pictures with `shot()`: the page switches all box and text shadows off to run faster, so a plain `page.screenshot` shows buttons without them. End it with `check(...)` calls and `await finish(browser)`: a script with no check counts as failed. The runner exports `ONLY`, so a script must not read a variable of that name for itself (every step would be skipped without a word). A plain Playwright script outside the runner stalls at character creation, because the world is built before the page can be used.

**Several players, many tries.** `tools/run-e2e.sh --players 2 --steps DIR` opens the players once (about a minute after the build) and keeps them open, so each further try takes seconds. Only one run holds the machine, so stop a finished steps run (`touch stop` in its folder) before starting another; while a run waits for that slot, `DIR/ready.out` says `waiting:` and the other run's process id. Start it detached, wait until `DIR/ready.out` says `2 online` (stop waiting also when it says `ended`, or when the runner exits before the file appears, as after a failed build), then save step files into the folder (files already there run at once). Add `--phone` to open every player as a phone (844x390, touch), or call `await openPhone()` in a step to bring one more in as a phone. `--as "phone+kunta,painted"` gives each player a screen and an art style of its own. `--webkit` opens the players in WebKit, Safari's engine (with `--phone`, as an iPhone, 750x342); step files run the same, `lib.touchHands` included (in WebKit the page makes the touch events itself). `--query "&date=2026-12-24"` is added to every player's address. For a time of day, `await lib.worldTo(A, 18 * 60)` moves that page's shared clock forward. For several players use `const off = await lib.worldTogether(players, 18 * 60)`, which keeps them together (`lib.worldTogether([page], null, off)` gives it to one that reloaded), and `lib.dateTogether(players, "2026-12-31")` for the season. Those move the pages only, and a reload keeps the time `worldTo` or `worldTogether` set (not the date of `dateTogether`). To move the server's day as well, start with `--clock 2026-12-31T21:55:00Z` (Linux; the clock runs from then, through the build, so leave a few minutes) and move on with `await clock("2026-12-31T22:00:30Z")` in a step. It takes six seconds a minute jumped, so it refuses more than ten minutes: `await clock("2027-01-03T12:00:00Z", { reload: true })` writes the time at once and reloads every player. Use a new folder for every run. What differs from a player's game:

- A page is online. For offline behaviour (sleeping, the day pass, check-out) open the player, then `await page.evaluate(() => window.__leviNet.client.stop())`.
- With `debug` the Today card does not open by itself and the "Day N" recap never comes: `--query "&notices"` shows both as a player gets them (`&today=1` only the Today card). The recap comes when one game day passes while playing.
- The server holds a dropped player's place for 6 s, not the real 30: for a locked phone start with `E2E_REAL_HOLD=1 tools/run-e2e.sh --players 2 …`. For a slow line, `await lib.slowLine(B, { delay: 250, jitter: 150, stallMs: 1500, everyMs: 8000 })` (`null` ends it; the first call reloads that player; a close is not delayed, so messages still waiting then are lost).
- A time set with `lib.worldTo` or `worldTogether` now stays through a reload. The open hut and the score boards are shared with `--query "&scoretest"`.
- The airport is off (`&noairport`): to fly in, open the page's own address without it in a step.
- Scores and the open hut say "You are offline" to a debug page: add `--query "&scoretest"`.
- `net.client.start()` without a room name joins the default room, not the run's: pass `new URLSearchParams(location.search).get("room")`.
- A `debug` page earns no achievements unless its address also has `&achvtest` (`--query "&achvtest"`).
- Give `page.waitForFunction` a function, not a string: the page's content security policy refuses a string (`EvalError: unsafe-eval`).
- `page.setViewportSize` fails; send `Emulation.setDeviceMetricsOverride` over CDP instead.

A step file:

```js
export default async ({ A, B, players, browser, lib }) => {
  await B.reload();
  await lib.resumeGame(B, { online: true });
  return B.evaluate(() => window.__leviNet.selfId);
};
```

The result or the error of `NAME.mjs` lands in `NAME.out`, also an error in work the step did not wait for. A picture in the result (`return lib.shot(A, "door")`, or several in an object or a list) is saved beside it as `NAME-1.png`, `NAME-2.png` and so on, and the result gives the path. Save or `touch` the file to run it again, a linked one too; `rm -f NAME.out; touch NAME.mjs` when you then wait for the new result. Node keeps the first version of a helper it has imported: a `WARNING changed on disk` line in the result names those you have edited since, and a new run loads them. To edit a helper of your own during a run, load it with `await import(path + "?" + Date.now())`. `lib.until` gives `null` when its time runs out and the step carries on, so check what it returned, or a condition that never came true reads as passed. Its time limit is multiplied (by four on software WebGL), so for a short wait that may fail use a plain loop. Player A joined first, so it has the lowest id and is the keeper of shared villagers. `touch stop` in the folder ends the run within ten seconds, also during a step (its result then says `CUT OFF`) or a `rebuild`, as do half an hour without a new step, two hours in all and a browser that crashed, and `ready.out` then says `ended`. A step starts when its file has not changed for half a second. A `WARNING` line in the result names players whose pause menu is open, where keys do nothing. A step may take ten minutes. One that takes longer fails but keeps running and pressing keys; later results say so, and a new run ends it. A result also lists the warnings and errors with an `Error` that a page logged during the step (`PAGE A: …`), and those from before it under their own heading: the player may be half broken until a `rebuild`. End the run before any other browser run, because it holds the runner slot. After a code change, `rm -f rebuild.out; touch rebuild` in the folder: the client is type-checked and built again, the Worker picks up its own changes, and every player reloads and rejoins in the same browser (positions and set-up are lost); it waits for the running step only, and `rebuild.out` says `done`, or the type or build error.

**Playing with real keys.** Pages of the runner, the players tool and `watchErrors` send made-up key events for `page.keyboard.press` while nothing on the page has focus. The browser itself ignores those, so Tab never starts moving the focus. To send a real key, give it a length (`page.keyboard.press("Tab", { delay: 50 })`) or use `page.locator(…).press("Tab")`. On software WebGL the tests grab a pretend mouse: Esc only frees it and the page never gets the key, as in Chrome (with a real one a script's Esc does not free the mouse); `window.__e2eEscReachesPage = true` plays Safari, which sends both. `lib.play` (`game/tests/e2e/helpers/play.mjs`) walks, talks, shops, skis and rides lifts with the keys a player presses, for a step file or a one-off script; do not write these again. Walks go round walls and standing villagers; a goal over 60 m away is first brought near with a teleport, so to time or test the way itself use `walk`, which never does. Each call throws, saying where the player stands and what the game offered, when it did not get there. To put the player somewhere in a test, use `teleport(page, { x, z, yaw })` from `lib.mjs`, which waits and throws the same way, not a bare `commands.push`.

```js
export default async ({ A, lib }) => {
  const { play } = lib;
  await play.takeQuest(A, "teemu", "lonkero"); // walks up to him, E, skips his scene, picks from the wheel
  await play.enter(A, "v28"); // a venue's id
  await play.counter(A);
  await play.buy(A, "lonkero");
  await play.leave(A);
  const pay = await play.handIn(A, "teemu", "lonkero");
  await play.rideLift(A, "lift23483657"); // buys a pass when there is none, holds Space on the way
  const line = await play.startRun(A, "piste33513164"); // skis on at the top of the piste
  return { pay, run: await play.ski(A, line, { top: 12 }) };
};
```

`walk(page, { x, z }, { stop, run, max, cond })` goes anywhere on foot (it takes the skis off) and throws at once when an open wheel or phone would take the keys (`closeWheel(page)`); `cond` is a function run in the page that ends the walk. Indoors `point(page, "kiuas")` walks to the room's point of that kind and returns once E offers it (else it throws with what E offers instead), and `walk` takes any spot in room metres. `sit(page, { type: "chair" })` walks to a free seat, indoors or out, sits with E and returns it, and `stand(page)` gets up. `goNear(page, point)` teleports to a free spot beside a point, and `toasts(page)` lists what the game has said since the last call. Also: `takeCar(page, { kind: "van", near })` walks to the nearest parked vehicle of that kind and gets in, `drive(page, line, { top: 12 })` steers whatever the player sits in, car, snowmobile, kick sled or groomer, along `[x, z]` points (`top` is m/s: 7 for a kick sled, 6 for a groomer), `sledRun(page, { tube, lane })` takes a sled and rides the sled hill, `ski(page, line, { push: 8, max: 560 })` with `line = await trailCourse(page)` skis along the cross-country time trial (2.5 km, longer than one step may take: the next step goes on with the rest, `line.slice(i)`), and `holdKey(page, "KeyE")` holds E, which takes the second offer (it checks nothing, so look at the result yourself). A player needs skis (`startRun` gives them), and an empty hand to carry a drink out. `standAt(page, "cash")` (or `"vend"`, `"board"`, `"busk"`; `{ near: { x, z } }`) stands the player in front of one until E offers it, and `roadLine(page, "Leviraitti")` gives the right-hand lane of a road, cut to the map, for `drive`. `await __levi.setup.post("caption")` (in the page) posts a test photo to the local feed. `putInHand(page, "beer")` puts a drink in the hand (writing `state.carry` yourself saves a game that crashes on the next load).

**Old and new version together.** A release never reaches everybody at once: open tabs keep the old game while the server and new arrivals are new. For a change to messages, to what other players see, or to what is saved with others, run `tools/run-e2e.sh --versions v1.0.75,here,here --steps DIR`: one player per build in one room, on the server of the last one (`--server` names another). A build is a release tag, `main`, a commit, or `here` (this checkout, uncommitted changes too). `here` is built after the builds named before it, and an edit made meanwhile may or may not be in it: edit nothing until the players are online. When `here` runs the server, edit nothing the Worker uses until the run ends: wrangler reloads it from your source. The run prints the commit and the uncommitted files as that build starts. Commits are built once in `/tmp/levi-versions`, with the packages installed here, and reused; remove those with `git worktree remove --force`. The step files are the same as for `--players`; `page.version` says which build a player runs. Play each thing both ways, the old player starting it and the new one, and compare what each screen shows.

To open a build older than this tool (an old save, an old client), build the tag in a worktree with its own `--outDir`, serve that with `vite preview` and open it with today's helpers (`suppressDraws`, `enterGame`); this worked back to v0.1.55.

To play through a release, start everybody on the old build and name the new one as a spare, so it is built before the players open: `--versions v1.0.75,v1.0.75 --server v1.0.75,here`. In the middle of the activity call `await server("here")`, which restarts the server on the same data, then set `A.version = "here"` and reload A. Files an old page asks for after that are the new build's; `A.missing` lists those it did not find. `server.log` in the steps folder is the Worker's output. `touch rebuild` does not work here. With `--turn` (here and with `--players`) Chromium players get a pretend microphone that is always allowed. Only the newest build's page errors are worth fixing: an old client cannot be changed any more, so make the new side bear with it.

**A full room.** `node tests/e2e/helpers/crowd.mjs --server http://127.0.0.1:8798 --room NAME --players 39 --mix 6,2,2 --seconds 60` (from `game/`) puts simulated players (walkers, skiers, drivers) in a room of a local Worker and prints the messages and kB per player and minute by kind, sent and received. It refuses a server that is not local. In a step file import the same script: `fillRoom({ server: lib.BASE, room })` joins 39 of them (`count` sets another number; past 40 in all they go to the next room) with the open player (`window.__leviNet.client.room` is the room), `crowd.add({ path, job })` adds one on a line of your own, `crowd.add({ interior: "v12", x: 1, z: -2 })` stands one in a venue, at metres of that room (as `state.interior.x` and `z`), `player.leave(4000)` then `player.join(room)` is a dropped connection, and `tallyPage(page)` counts what a real player sends and receives. The simulated players only move and chat, so count a shared encounter with real ones.

**Fingers.** `lib.touchHands(page)` plays a phone page with real touches, several fingers at once: `down(id, at)`, `move(id, at)`, `up(id)` and `tap(at)`, where `at` is a selector or `{ x, y }`. A step that holds the stick and jumps with a second finger:

```js
export default async ({ A, lib }) => {
  const hands = await lib.touchHands(A);
  const stick = { x: 150, y: 280 }; // the stick appears under a finger on the left half
  await hands.down(1, stick);
  await hands.move(1, { x: stick.x, y: stick.y - 50 });
  await hands.tap(".tc-jump", { id: 2 });
  await hands.up(1);
};
```

**Thumbs.** `await lib.thumbs(page)` plays a phone page as a person does, best in WebKit (`--webkit`), which plays in real time. `walk({ x, z })` goes round walls with the stick while a second finger turns the camera, and `ride(line, { top })` skis or drives along `[x, z]` points, with the pedals in a car (`getOut()` brakes and leaves it); both say how they ended (`there`, `jammed at …`, `ended 3.2 m short`, `time ran out`), and `wait: false` returns at once. `tap(selector, text)` taps a button that is shown and gives its size and what covers it, `act("Enter")` waits for the action button to say that, `sees("the hotel", condition)` throws when it never comes true, and `pick("rental")` taps a slice of the open wheel. `film(name, { seconds, fps })` steps the game's clock and saves one sheet of frames with the buttons in the picture; a `ride` or `walk` with `wait: false` goes on during it. `record(name, during)` saves the game's sound as a wav file with its loudness and clicks. `vitals()` gives frame and script times since the last call. The `playtest` skill has a whole round of these.

**Close-ups and the action key.** `shot()` uses the game camera. `lib.closeUps(page, label, { x, z }, { side: [4, 1, 0], top: [0, 6, 0.1] })` saves one picture of that point from each camera offset. Without `y` it aims 1 m above the ground or floor, so give `y` for anything in the air; `null` for the point means the page's own player, at their height. Indoors the result's `outside` lists the views whose camera stands outside the room of the point: those show a wall. Call `lib.warmCloseUps(page)` before the players do anything together (in a script, before the second one joins): the first picture blocks the page long enough for the other player to think it has left. `await lib.pressAction(page, "lift")` presses E and returns the id of the action that ran; with an id it throws, naming what E offered, instead of pressing when something else stands nearer.

**Pictures when `shot()` times out** (two players at a large size in a cloud session). `lib.canvasShot(page, label, { at, offset: [4, 2, 0], when })` reads the scene from the game's canvas, without the HUD; `when` runs in the page and the frame is drawn in the moment it first returns true (a punch landing, a ball in flight).

**Things that appear only out of view.** A waiting ski class, or a skier or walker of the other player, never appears while the player looks at the spot, so a step that teleports there sees nothing. Teleport to 12 to 40 m from it, face it, then call `await lib.lookAway(page)`: it turns the camera round for 1.5 s and back.

**After a reload** use `resumeGame(page, { online })`, not `enterGame`, which looks for the new-character button.

**Quiet start for flow checks.** On software WebGL (a cloud container) `lib.mjs boot()` builds every world chunk first, which can stall the page past a click's timeout in an ad-hoc script. `startQuiet(page, { query, online })` starts a new trip instead with draws suppressed (only `shot()` frames, frames asked for with `window.__e2eDraw` and the frame a phone photo is read from are drawn), as `look.mjs` does through `suppressDraws(page)`. For two players in vehicles, `helpers/pair.mjs openVehiclePair({ kind })` returns `{ browser, A, B, close }`.

**The title screen.** `sh tests/e2e/gate.sh node tests/e2e/look.mjs <url> <out> --title` (with a build served, as for any look) saves the main menu at desktop and phone size, `title-desktop.png` and `title-phone.png`, in about half a minute; the 3D view behind the menu is left out, since a screenshot with it times out on software WebGL.

**Per-frame profile.** `tools/profile-frame.sh [--at frontslope] [--ski] [--profile 15] [--top 20]` (no arguments means `--ski`) builds an unminified copy, serves it, enters the game quietly (reliable on software WebGL, about a minute end to end) and prints one JSON line with draw calls, triangles, CPU ms per frame and the top self-time functions. It is `look.mjs --profile <seconds>` (with `--ski` to ski the stop, holding W) behind a build and a server, so any look option (`--low`, `--gfx`, `--time`, `--weather`, `--yaw`) works. `--ski` without `--at` or `--venue` is the measured ski run: down piste 5.3 from 429.4,-444.4 with `--seed 1`, the same route every time, at about 9 m/s. Ski numbers taken before 23 December 2026 cannot be compared with later ones: the default then crawled on the front slope. The GL draw calls are no-ops, so the numbers are JS and three's traversal, not GPU time; compare two builds by running it in each checkout. Compare `steady`, never `cpuMsPerFrame`: raw milliseconds move by a fifth between equal runs, while `steady` divides them by `usPerDraw`, the time three.js took for one draw call in the same run, and mostly stays within 5%. Take the middle of three runs or more of each build, in turns, with `--seed 1` so that both play the same frames (30 for every second asked). `steady` is null in a room, which draws too little to tell the machine's speed. `--heap` adds what every frame allocates. `costs` in the same line says what each feature takes, and `--draws` counts draw calls by group (the `look` skill, "What one feature costs"). If the page crashes or stops answering, it measures once more; the peak memory of each run goes to stderr.

**Firefox.** `tools/run-e2e.sh --players 2 --firefox --steps DIR` opens the players in Firefox, and it plays in real time. Once per machine, from `game/`: `npx playwright install firefox`. On a machine without a screen the helper (`helpers/firefox.mjs`) starts `Xvfb`, because Firefox has no WebGL without a display, even headless. Things to know:

- Sound stays "suspended", and everyone in a call silent, without a sound device: run `pulseaudio -n --daemonize=yes --exit-idle-time=-1 -L "module-null-sink" -L "module-native-protocol-unix auth-anonymous=1 socket=/tmp/pulse.sock"` and start the run with `PULSE_SERVER=unix:/tmp/pulse.sock`.
- With `--turn` the microphone is a pretend one, and a shared screen is the real (empty) one. For a Chrome player beside them, launch `chromium` in a step.
- Firefox's own keys (Quick Find, the menu bar) and its own mouse grab work only in a window: launch with `headless: false` under `Xvfb` and `openbox`, set `E2E_POINTER_LOCK=real`, and press keys with `xdotool` (`setxkbmap fi` for a Finnish keyboard).

**What a first visit downloads.** `node tests/e2e/first-visit.mjs <build folder>` (from `game/`, through the gate) serves a build packed as Cloudflare packs it, opens it on a 10 Mbit/s line and prints MB, files and seconds before the title and before the game, then the ten largest files. The trip starts in the village: what the arrival hall adds for a new player is left out. Compare MB: the seconds are those of a machine without a graphics card.

**Oldest browsers.** The build is made for Chrome and Edge 111, Firefox 114 and Safari 16.4 (Vite's default). A browser function newer than these needs a fallback; TypeScript's `ES2022` library already refuses newer JavaScript.

**Voice and screen share.** A run that selects a test with a `// needs: relay` header line (`voice`) starts a local TURN relay by itself, `test:pr` included; `--turn` does it for `--script` and `--players` (`tests/e2e/turn.mjs`: coturn when `turnserver` is installed, `apt-get install coturn`; else the `node-turn` package, which drops every link after about 40 seconds, so install coturn before playing calls by hand) and passes `VOICE_DEV_TURN` to the Worker, so the voice test checks sound and a shared screen in a cloud container too (its links last under 40 seconds, so `node-turn` is enough). When the relay cannot start, the test skips that part, and the `test:pr` summary (`NOT TESTED`) and its record (`Not tested:`) say so. `tests/e2e/turn.mjs [port]` runs the relay alone.

**Scripted walks.** Software WebGL frames are slow, so a walk that teleports the player once per wall-clock tick covers less ground than it appears to, and a straight line to a door is often blocked by a building. Step the walk by the game's own dt: set the position or input, `await simWait(page, seconds)` (it counts sim ticks, not wall time), and repeat in short hops along a path that goes around buildings, checking the position after each hop.

**The ski bus in a simulated day.** `__levi.join.bus` is the bus line: `debug()` gives its stops, timetable and coaches. It follows the shared clock, so a day stepped faster than real time replaces that clock and steps the bus beside the villagers (`bus.clock = () => T`, then per step `T += dt; npcs.update(dt, …); bus.update(dt, state)`, with `dt` at most 0.1 s, the longest step the villagers take) and puts it back at the end (`delete bus.clock`). A bus that is not stepped stands in the road and holds up all traffic. Simulate on one page at a time: two pages of one room that both do it see frozen copies of each other's walkers, which stand in the road and hold the bus for 90 s.

**Workers on 4 cores.** Use 1 worker (the default on software WebGL). Two workers doubled CPU use, slowed every test and ran the container out of memory, so the run was no faster.

**Shortened timers in tests.** The test Worker (`FEED_DEBUG=1`, set by `tools/run-e2e.sh`) keeps a dropped player's slot for 6 s instead of `RESUME_GRACE_MS` (30 s); `reconnect` waits on that. Add other test-only shortenings the same way, gated on `feedDebug(env)`, never on a client query. A shader or profile cache does not help: logic tests compile shaders only for `shot()` frames, and `chromium.launch` cannot take a persistent profile.

**Job order.** Jobs run longest first from `node_modules/.cache/e2e-times.txt`; a fresh checkout falls back to the committed `tests/e2e/times-seed.txt`. Refresh it with `node tests/e2e/jobs.mjs seed > tests/e2e/times-seed.txt` after a full run.

**One run at a time, and finish it before the turn ends.** A run that is still going when an agent's turn ends can be stopped with the session, which wastes the ten minutes. Start `test:pr` detached as under "Detached start", its output in a log (`npm run test:pr -- --log /tmp/test-pr.log` prints only the stages and a closing summary of each stage, the failing tests and the record), and do not end the turn (a status reply included) until it has ended. Block on the log in the foreground with the longest shell timeout (600000 ms in a cloud session), and again if that call times out before the run ends, for example `for i in $(seq 1 39); do kill -0 "$PID" 2>/dev/null || break; sleep 15; done; tail -n 5 /tmp/test-pr.out` with `PID=$!` noted at the start (about 590 s, no `timeout` needed, so it works on macOS; it also ends when the run stops before any test, which prints neither word), as often as it takes. Never start a second run, or kill a runner, while one is going: two runs share one worker port and one memory limit, and killing a worker by pattern takes the other run's server down.

**Pointer lock.** On software WebGL the runner, `startQuiet` and `look.mjs` give the page a pretend pointer lock: a real one floods
headless Chromium with pointer events and the page drops to about a frame a second. A Playwright script outside them needs
`await page.addInitScript(fakePointerLock)` (`game/tests/e2e/helpers/pointerLock.mjs`) before `goto`. `E2E_POINTER_LOCK=real` in front of a run keeps the browser's own.

**Waiting on background work:** wait on a process id (`while kill -0 $PID`) or a marker line in a log, always
with a time limit. Never loop on `pgrep -f <pattern>`: the loop's own command line matches the pattern and
it waits forever.
