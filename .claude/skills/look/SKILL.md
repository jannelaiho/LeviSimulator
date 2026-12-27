---
name: look
description: Take screenshots and frame measurements of the game at chosen places, on normal or low graphics, desktop or phone, with game/tests/e2e/look.mjs. Use to judge how a change looks, to compare flag off and on, or to measure its cost.
---

# Looking at the game

`game/tests/e2e/look.mjs` opens one browser, enters the game and visits the places you name, saving a PNG and
measuring frames at each. Use it instead of writing another ad-hoc look script.

## Rules

- **Run it through the gate**, always: `sh tests/e2e/gate.sh node tests/e2e/look.mjs …`. On software WebGL (cloud containers) it takes every browser slot, so look runs there wait for each other instead of timing out; with a GPU it takes one.
- **A time limit goes to the gate, never `timeout` around it:** `E2E_GATE_LIMIT=300 sh tests/e2e/gate.sh node tests/e2e/look.mjs …`. It counts
  seconds from when the run gets its slot, so a queued run is not ended before it starts; past it the gate says so and exits 124.
- **One browser per script.** Several places are several `--at` stops of one run, not several runs.
- **A frozen build**, never a hot-reloading dev server and never another checkout's `dist`:
  `npx vite build --bypass-lock --outDir <dir>`, and your own `npx wrangler dev --local --port <free port> --ip 127.0.0.1 --persist-to <fresh dir> --var FEED_DEBUG:1`
  in the worktree whose `dist` you built (the e2e skill). Stop it by its process id afterwards.
  To look at the game by hand rather than scripted, `../start-local-env.sh` (at the repo root, run from `game/`) boots the worker and client together.
- It closes its browser itself. Check that none of yours is left.

## Use

```sh
cd game
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --at square --shot square --seed 1
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --low --at square --at mainroad --shot low --perf 5
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --at square --time 12:00 --shot noon --time 22:00 --shot night --weather heavysnow --shot storm
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --phone --at liftbottom@yaw=1.2,dist=10 --time 22:00 --weather snow --shot phone
```

## Options

| Option | Meaning |
|---|---|
| `--at <place or x,z>` | A stop; repeat for more. `square`, `hotel`, `frontslope`, `summit`, `mainroad`, `liftbottom`, `statue` (the reindeer statue on the village square), or `x,z` in game metres. `@yaw=…,dist=…,pitch=…` after it sets that stop's camera, and `@cam=x/y/z/lx/ly/lz` a fixed one of its own (see `--cam`). Where something solid stands at `x,z`, the player stands at the nearest free point and the run says where. Default: `square` |
| `--venue <id>[:<point>]` | A stop inside a venue, such as `--venue v12:bar --venue v10:bar`; repeat for more, in any order with `--at`. It stands on the first point of that kind, or just inside the door without one. A venue that cannot be entered prints `{"stop": …, "error": …}`, the run goes on and exits 1. Not with `--ski` or `--roots` |
| `--tree <kind>[@dist=m]` | A stop at the nearest tree of that kind that stands by itself, near the `--at` before it (`square` without one), such as `--at frontslope --tree pine --tree birch@dist=3`; repeat for more. It takes the place of that `--at`, which gets no picture of its own. `spruce`, `snow` (a spruce buried in snow), `pine` or `birch`. The camera stands `dist` metres from the stem (default 4) at eye height, with nothing in between and the player behind it. A tall pine shows only its stem at 4: take 12 or more for the whole tree. The line gives the tree's place, height and the real distance under `tree`. Without a graphics card add `--gfx high`, as the low graphics picked there draws other trees. Not with `--yaw`, `--dist`, `--pitch`, `--front` or `--ski` |
| `--yaw`, `--dist`, `--pitch` | Camera for every stop. The yaw is the player's: forward is `(-sin yaw, -cos yaw)`, and the camera sits behind. Default yaw 0 |
| `--date YYYY-MM-DD[THH:MM]` | Day of the year, for the season and the sun (`?date=`; also `MM-DD`). The optional `THH:MM` is the Helsinki wall-clock time on that date for the date parser (default 12:00); the game-world time of day is the separate `--time`. Several pictures may each have their own. Each new date waits about ten seconds of game time for the roads to follow the season; people already dressed keep their clothes |
| `--time HH:MM` | World time of day. Offline (no Worker) it is set directly instead of waiting for the shared clock |
| `--weather <name>` | Holds the game's own weather at one moment, with the daylight and wind that go with it: `clear`, `overcast` (the most cloud the game has without snow, about half), `lightsnow`, `snow`, `heavysnow`, `storm` (a blizzard at full strength) and `whiteout` (the whiteout errand's thickest moment). Village aurora and snowstorm events are left out while it is held; without it a picture taken after a time jump can still show the last event fading |
| `--size WxH` | Viewport in CSS pixels (default 1280x720, phone 844x390). A small viewport makes a normal or high graphics picture cheap on software WebGL |
| `--dpr n` | Device pixel ratio (default 1, phone 2). `--size 640x360 --dpr 2` gives a readable 1280x720 HUD picture. Under `run.sh` the harness sets it with `E2E_SCALE` instead |
| `--title` | Only saves the main menu, at desktop and phone size, without the 3D view behind it; places and picture options are ignored |
| `--freeze` | Renders the picture itself, with the game's own drawing held off. Code around the draw call in `game/src/boot/frame.ts` therefore does not show in the picture. With `--settle 0` the last `--do` and the render share one page call with no frame between, which catches an effect shorter than a software frame (about a second), such as breath or ski spray; a last `wait:`, `frames:` or `--print` does not count. A `--do` that needs the game to run on (entering a venue, a teleport) wants the default settling. Needs software WebGL: on a Mac put `E2E_RENDER=software` in front of the whole command, `E2E_RENDER=software sh tests/e2e/gate.sh node tests/e2e/look.mjs …`. Not with `--perf` or `--roots` |
| `--cam x,y,z,lx,ly,lz` | With `--freeze`, or with `--film` (see "Moving pictures"): puts the camera there and looks at the second point, in the world or the room being shown. Frames an exact spot inside a venue, where `@yaw/dist/pitch` stay behind the player and within the room. People the game's own camera does not see are not drawn, so a `--cam` picture can come out empty of them: turn the player's camera their way too, with `@yaw=` on the stop. Ladders and yard things also need the player near: more than 60 m away the run warns, so bring the player there with `--at` or a teleport in `--do`. It holds for every stop and every later picture until `--cam off`; a stop with its own `@cam=`, the six numbers parted by slashes, uses that instead, for all its pictures. Close-ups of several places in one run: `--freeze --at 10,20@cam=12/205/24/10/203/20 --at "-30,40@yaw=1.2,cam=-28/206/44/-30/204/40" --shot near` (also after `--venue`, not with `--tree`) |
| `--low` | Low graphics as a weak phone gets it (`&lowgfx=1`). Not the same as `--gfx low`, a computer with the graphics setting on low |
| `--phone` | A touch device profile (844x390, touch, the intro skipped by a synthetic key) |
| `--flags=a,b` | Adds `?flags=`. It works on a dev server only; a frozen build needs `VITE_FLAGS=a npx vite build` |
| `--query "a=1&b=2"` | Adds these parameters to the address, also with `--title`, such as the switch of a prototype |
| `--style <id>` | Opens the game in that art style (`game/src/art/README.md`), finished or not. Without it you get the one new players get; the plain look the game falls back to after crashes is `--style today`. An unknown id stops the run |
| `--front` | Camera in front of the avatar (also `@front=1` on one stop) |
| `--do <js>` | Repeatable, run in order; `wait:<ms>` waits real time and `frames:<n>` waits that many animation frames. An expression with `L` = `window.__levi`, run at each stop before the picture: emote, spawn an NPC at a distance, teleport, open an app. A returned value is printed under `do`. It is read when its step runs, before the settle frames: for a value that matches the picture, such as the prompt line at a new place, put a `--do frames:60` before the step that reads it |
| `--print <js>` | Repeatable. Draws one frame, then prints the value of the expression (`L` as with `--do`) as its own line, `{"print": …, "stop": …}`, at its place among the `--do` steps. The script holds the camera itself (`L.rig.autoFollow = false` at every stop), so camera state such as `L.rig.free` reads as taken everywhere: `--do "L.rig.autoFollow = true"` first hands it back for the step. On software WebGL nothing is drawn between pictures, so code in an art style's `onFrame` does not run there: a `--do` after `frames:20` still sees the old state, and `--print` sees it brought up to date. `--at square --print "L.state.player.x"` |
| `--shot <name>` | Saves `<out dir>/<name>.png`, or `<name>-<stop>.png` with several stops. Repeat it for several pictures in one start: each takes the `--do` steps given since the `--shot` before it, and `--date`, `--time`, `--weather` and `--cam` hold until given again (with several stops, give the first picture its own `--date`, `--time` and `--weather` if a later one has them). One line of output per picture; `--perf`, `--profile` and `--roots` measure once a stop, after the last |
| `--hide <mesh>` | Repeatable. Leaves out every mesh under objects of that name, for the next `--shot` only. `*` stands for any letters (`"tuikku*"`), and `roads#2` is the second mesh under `roads`, for one without a name. Shadows go too. The line gets `hidden`, the number of meshes left out; a name that is not there stops the run and lists the names that are |
| `--only <mesh>` | Repeatable. Draws nothing but those meshes, for the next `--shot` only; same names as `--hide`, which can take some out again |
| `--crop x,y,w,h` | Draws that part of the picture (CSS pixels of the whole one) as large as fits, without the HUD, for the next `--shot` only. It is rendered again at that size, not enlarged. On `--gfx high` the soft corner shading of an off-centre crop is a little off |
| `--film <every>[x<pictures>]` | With `--seed`: the next `--shot` becomes one sheet, `<name>.jpg`, of a picture every so many frames (60 a second; 12 pictures without a number), with the game's own camera and HUD, or with a fixed camera when `--cam` or the stop's `@cam=` is given. Filming a thing or a movement: add `--no-hud`. See "Moving pictures" |
| `--no-hud` | Every picture shows only the 3D view: no HUD, map, prompts, menus or phone |
| `--perf <seconds>` | Measures drawn frames at each stop. `limit` in the line says what held them back: normally the display's rate and the game's 60 fps, so on a fast computer 16.7 ms before and after hides what a change costs |
| `--uncapped` | With `--perf`: turns off the display's rate and the game's own limits, so a frame takes as long as its work and `limit` is `none`. An open menu, map or phone still holds the game to 30 fps: `limit` then says so, and the times are not the frames' own. Use it for every cost comparison on a real graphics card |
| `--profile <seconds>` | CPU profile of the game's per-frame JS with GL draws stubbed: `profile.{frames,calls,triangles,cpuMsPerFrame,usPerDraw,steady,top,costs}`. `costs` shares the whole time among the features, the drawing and the rest (see below). `--heap` adds what each allocates. `--ski` skis the stop (holds W) and `--top n` sets the list length. Use `tools/profile-frame.sh`, which builds unminified and serves |
| `--slowest <n>` | With `--profile`: names the n slowest single frames, see "Which frames stutter?" below |
| `--during <js>` | With `--profile`: steps like `--do` (`wait:` and `frames:` too, not `print:`), run while the profile records and before its seconds are counted. Repeatable |
| `--raw <file>` | With `--profile`: writes the whole CPU profile, the heap profile (with `--heap`), the number of frames, the draw calls a frame and the start of every frame on the profile's clock (µs) as JSON: `{ profile, heap, frames, calls, frameStarts }`. The part under `profile`, saved as a `.cpuprofile`, opens in Chrome's DevTools. A relative path counts from where `look.mjs` runs, which with `profile-frame.sh` is `game/`; the line gives the whole path. With several stops the stop's name is added to the file's |
| `--trace <file>` | With `--profile` and `--seed`: writes for every frame the kind, place and heading of the villagers, animals and cars, how many people were drawn, and the sum of their bones. To prove that a faster build moves everybody the same, run both builds with the same options and compare the files with `cmp`; a frame is a line, so `diff` names the first that differs. It plays without sound, as pictures do, and its own work is in the profile: measure the time in a run without it |
| `--draws` | Draw calls a frame by the names above each mesh (`draws.groups`, at most `--top`), `picture` and `shadow` apart, averaged over four directions; `most` is the worst direction. Quick on software WebGL |
| `--live` | Leaves today's season and the game's own weather on, as players have them (with `--seed`, today's date in the seeded world). Without it a run has neither, so the Christmas market costs nothing (`--date` alone brings back the season) |
| `--settle <frames>` | Drawn frames to wait after the camera is placed (default 30, or 120 with `--seed`) |
| `--seed <n>` | Same characters, positions, clock and draw counts on every run with the same options: use it for every before and after pair (see below). It holds the page's clock, so a time measured in the page (`performance.now()` or `Date.now()` around some work in a `--do`) comes out as 0: leave `--seed` out when timing, or read `window.__seed.realNow()` |
| `--crowd <people>` | With `--seed`: up to 39 made-up players walk, ski and drive near the stop, without a server, the same way in every run |
| `--against <url>` | Compares the script time of two builds side by side, see "Does it cost more?" below. `--switch <name>` compares two ways inside one build, `--turns <n>` sets how long |

**What one feature costs:** `tools/profile-frame.sh --at square --venue v39 --profile 10 --heap --draws --live --gfx high --size 640x360 --seed 1`
(just over a minute). A ski run is measured on its own, with `tools/profile-frame.sh --ski`: with no `--at` it skis down piste 5.3 at about 9 m/s with `--seed 1`. In `profile.costs`, `features` lists each feature's hooks (`ctx.onFrame`, `ctx.onTick`), dearest first,
and `topOthers` what the frame loop calls outside them, such as the villagers; with `drawing` they add up to `all`. A feature that
the frame loop calls directly (`events`), and work in a timer or a callback of another system, is in `topOthers`, not under its name. Milliseconds move by a fifth between runs: compare
shares, or take the middle of three.

**Which frames stutter?** `profile.top` and `costs` are averages, in which a single slow frame does not show. `--slowest` looks at each frame by itself:

```sh
../tools/profile-frame.sh --at square --gfx high --size 640x360 --profile 20 --slowest 5 --during 'L.phone.open("home")' --during wait:2000
```

`profile.slow` has the number of `frames` and how many of them were `drawn` (all, but only half under an open phone or menu and two a second under the open map), `medianMs` of the drawn ones, how many of all took over 25 and 50 ms (`over25`, `over50`) and the `slowest`: when (`atSec`), how long (`ms`), garbage
collection in it (`gcMs`), and the `functions` that took longer than in the middle drawn frame (`ms` against `usualMs`, each with all it called), so read down to the last that still has most of the time.
It is script time, with timers between frames; the drawing itself is left out. Counts of slow frames differ up to threefold between equal runs: compare builds in turn, three runs each.

To find which mesh causes a glitch, take one picture per suspect in one run:
`--crop 600,300,80,45 --shot all --crop 600,300,80,45 --hide roads --shot no-roads --crop 600,300,80,45 --only roads --shot roads`.

On software WebGL (cloud containers) it draws only the frames a picture needs (about a minute a stop); `--perf` and
`--roots` need every frame and are slow there. Normal or `--gfx high` pictures: use `--size 640x360` (or smaller), one `--at` stop and `--freeze` or a small `--settle`; a normal run on the fell takes minutes and a lot of memory in the cloud, so try low first. Don't write a `run.sh --one` script just to get past the character
creator: look.mjs does it. Needs a built `dist` served on a free port. For a quick offline look: `sh tests/e2e/look-serve.sh [--dist DIR] [port]` from `game/` builds into a private temp directory, serves it with `vite preview` and prints vite's "Local:" URL line when ready (`--dist DIR` serves a build you already have instead, and `VITE_FLAGS=<name>` in front goes into the build it makes); stop it by its process id, and its server stops with it. A port that is already in use is refused before the build, so an old server cannot answer in place of yours. A second serve is refused by vite's command lock unless `--bypass-lock` is passed; the script passes it, as each serve has its own directory and port.

**The ground picture** (aerial photo) shows only beyond 450 to 950 m, and never in Comic strip, so close views compare equal whatever you
change: use far views in Painted (`--freeze --cam 100,720,100,-2204,194,-806`), with a control pair that is meant to look different.

**The sky** (clouds, moon, stars, northern lights, snowfall): `--at "-905,-1939@yaw=-1.0,pitch=-0.02,dist=8"` is open. At `frontslope` and
the ski rental the slope pushes the camera up, so the picture is mostly ground. Snowfall in motion is several pictures of one run:
`--seed 1 --settle 0 --weather heavysnow --do frames:6 --shot a --do frames:6 --shot b`.

**Only the sky, in seconds: `sky.mjs`.** For work on clouds, moon, stars, northern lights, dusk or smoke, the game's own sky and render
passes over a few boxes and chimneys, without a build or a server, in Painted and Comic strip side by side (`sheet.png`):

```sh
node tests/e2e/sky.mjs /tmp/sky --shot "h=22&activity=1&yaw=-0.9&pitch=0.45" --shot "h=12&cloud=0.6&snow=0.7" --shot "h=19&aim=moon&pitch=0"
node tests/e2e/sky.mjs /tmp/sky --shot "h=22&activity=1&yaw=-0.9&pitch=0.45" --shot "h=22&activity=1&yaw=-0.9&pitch=0.45&t=5"   # 5 s later
```

A `--shot` takes `h` (hour), `date=YYYY-MM-DD` (default 2026-12-23), `cloud`, `snow`, `activity` (northern lights, 0 to 1), `event` (the
village's lights happening), `wind`, `yaw`, `pitch` (radians), `fov`, `gfx=low|medium|high`, `aim=moon` (then `yaw` and `pitch` are counted
from the moon) and `t`, the seconds that pass before the picture. A shot that differs from the one before in anything but `t` is given time
to settle first, so give the shots of a movement one after another. `--style` (repeatable) and `--size` (default 640x360) as usual. It
shows no falling snow, land or people: use `look.mjs` for those, and `look-pairs.mjs` before the review all the same.

**Out of your own eyes** (on foot, on skis, in a lift): `look.mjs` sets `L.rig.autoFollow = false`, which the game reads as "something else has the
camera", so the view never comes on until a step sets it back. Then one scroll in at the closest zoom, after a rest, turns it on:

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --size 640x360 --seed 1 --at square@dist=2.5 \
  --do "L.rig.autoFollow = true" --do frames:30 \
  --do 'document.querySelector("canvas").dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }))' --do frames:30 \
  --do "L.rig.ownEyes" --shot eyes
```

The last value under `do` must be `true`: rooms, falls, tricks and fights are always seen from outside (`eyesFit` in `game/src/player/ownEyes.ts`).
For skis, put `--do "L.setup.ski()" --do wait:2000` first. The driver's view in a vehicle is the V key, not this.

## A change to looks: `look-pairs.mjs`, always

Before the review of any change to how the world, its people or its things are drawn, take the fixed set of pictures.
It builds this tree and the commit it left `main` at (it prints which), takes the same fourteen seeded pictures of both in Painted and Comic
strip, and saves `sheet-painted-of-<mark>.jpg` and `sheet-kunta-of-<mark>.jpg` (no mark with `--only` or after a fault; it tells `tools/open-pr.sh` which change they show, so keep the names and the link texts `tools/pr-assets.sh` prints): before, after, and the changed pixels in magenta (amber: changed a little).

```sh
node tests/e2e/look-pairs.mjs /tmp/pairs                                  # from game/, about 4.5 minutes in the cloud; a rerun takes only the new side
node tests/e2e/look-pairs.mjs /tmp/pairs --only night --style painted      # some of it, while tuning
node tests/e2e/look-pairs.mjs /tmp/pairs --before <commit> --after <commit>  # any two commits, such as another pull request
```

- The rows, not in the order of the sheet: `people` (seven outfits from close by, someone with skis on the shoulder, someone with a snowboard and a backpack), `street` (a car at speed with wheel snow, exhaust and wreck smoke frozen behind it, a sign, houses), `yard` (a village yard
  from above), `chairs` (a chairlift with hoods),
  `piste` (a floodlit slope at dusk: a jump, a snow cannon and its heap), `track` (snow, forest, the start of a ski track), `night` (the same people, lamp light, an owner who chases a thief),
  `sky` (the square under northern lights), `room` (a bar with guests), `window` (the same bar's window and glass front door at noon), `low` (the street again, on low graphics), `phone-cars` (parked cars) and
  `phone-yard` (the yard, pools of lamp light), both at night as a phone draws them, and `animals`
  (moose, reindeer, sled dog and fox, from the model gallery, not the game). Each stands for a fault that went live unseen.
- A change to a file in an `interiors` folder or to a style's rooms adds four rooms from close by: `concert`, `club`, `kitchen` and
  `counter` (from `rooms.html`, not the game; about 40 seconds more). `--only club` asks for one at any time.
- Every row but `low` and the two `phone-` ones is on **high** graphics, what a computer with a graphics card gets; each heading says which. Low is switched on
  in the running game, as in Settings, so what the game leaves out only when it starts on low (Painted's lights under the eaves)
  still shows there. The `phone-` rows come from a game started as a phone, which also builds simpler things and smaller maps
  than a computer on low: a fault that only phones have shows there and nowhere else.
- **Look at every row, not only at the one you worked on.** Something you did not mean to change is a fault of the change:
  fix it before the review. A thing that looks wrong on both sides is an older fault: file it.
- Under about 1 %, scattered snowflakes, or a chair, a skier or a villager a step further on is no change of looks:
  the clocks of two builds can be a frame apart. More than that has a reason; find it.
- A build that only makes more or fewer three.js objects gives the same pictures: their ids have random numbers of their own. A build that calls
  `Math.random` more or less often does not, so exhaust, sparks and the like may differ in it without a fault.
- Seeded pictures and films run without sound (`--perf` and `--profile` keep it) and stop trying to reach the server; no seeded page backs up the save, and timers left from the title screen start again on the page's clock: all of these follow real time, and moved smoke between runs of one build.
- A row that says it was taken some seconds apart compares two moments, not two looks: run the command again.
- It exits 1 when a pair is missing. A commit from before 23 December 2026 lacks `L.setup.row` and `L.setup.chaser`, so `people` and `night` fail on it, and one from before 25 December lacks
  `L.setup.wheelSnow`, so `street` and `low` do.
- A new thing that no stop shows gets its own pair with `look.mjs --seed 1` as well. When a fault in looks slips through, move or add a stop
  (`STOPS`, or `PHONES` for the phone), and keep the whole run under five minutes. Each change of `--time` between two stops costs ten seconds or more, so the night stops
  stand together, then the day ones.
- A new effect, or a thing made only when it is first needed, can stop the game for a moment while its shader is built. Serve the build and run
  `node tests/e2e/render-bench.mjs <url> /tmp/bench ski --shaders --at ski --style kunta --seconds 45` (then `--style painted`): it exits 1 and
  names what asked for a shader during the run. A hidden stand-in in the scene, or a style's own `warm`, gets it built ahead.
- The pictures are 640x360. More of a phone: `look.mjs --phone --low`. Menus: below.

## An arm pose or anything held: `pose-pairs.mjs`

For a change to how somebody stands, holds or carries something, a row of six people at six moments of the pose, this tree beside
the commit it left `main` at, in Painted and Comic strip, on one sheet (`sheet.png`), without a build or a server:

```sh
sh tests/e2e/gate.sh node tests/e2e/pose-pairs.mjs /tmp/poses --pose drill --pose shovel   # from game/
```

- The shot ski row holds one ski, so it is one moment: `--pose shotski:<seconds of the count>`, 5.9 without it.
- A wrong name prints the poses it knows. `emote:<id>` draws any emote or shared pose by its id (`player/emotes.ts`).
- A new pose is one line in `POSES` in `game/src/debug/poses.ts`.
- `--build small --build average --build large` draws a row for each body, from the smallest player to the largest: use all three when a hand
  has to meet something. Without it the row has one average body.
- **A move, not a pose:** `--film 0.3` draws one person at six successive frames from that second of the pose, eased as the game eases a
  friend. A row without it leaves the easing out, so an arm that whirls on its way between two good poses looks right there. Repeat
  `--film` for more of the move, and add `--step 3` for every third frame (six then cover 0.27 s): `--film 0 --film 0.3 --film 0.6 --step 3`.
  For `emote:<id>`, `chop`, `drill`, `shovel` and `angel`; what a feature draws itself, such as the saw's blade, is not in the picture.
- `--before <commit>`, `--yaw 2.4,0.5` (the turns along the row), `--gap <m>` (between people), `--style <id>`.
- The commit before draws with this tree's page. A pose whose code it lacks says "no picture" there.
- It comes on top of `look-pairs.mjs`, which does not show these poses.

## The phone's action button

For a change to what the button says or which picture it has, or to how it is drawn, the same script takes the whole phone screen
(844x390), before and after, in Painted and Comic strip, only when asked for:

```sh
node tests/e2e/look-pairs.mjs /tmp/button --only button-pickpocket --only button-talk   # from game/, about 3 minutes in the cloud
```

- `button-pickpocket` and `button-talk` (a villager near the square), `button-order` (a bar counter), `button-sit` (a terrace chair)
  and `button-car` (getting out, which is a small button above Gas with no words on screen: the words quoted for it are hidden ones).
- Each row of `sheet-<style>.jpg` says the button's words, both when they differ. The full 2x pictures are in `/tmp/button/before/` and `after/`.
- Another button is one entry in `BUTTONS`: the `--do` steps that put the player where it is offered, using only handles that the older commit has too.

## Menus: use `look-menus.mjs` first

For the menus and the HUD, `look-menus.mjs` opens every common state by itself on desktop and phone size, in
every art style players can pick (`--style <id>` for another, `today` for the world without one): title, creator, HUD, map and legend, Controls, pause menu, Settings (and each of its groups, where it has them), Today, day so
far, each phone app, the wheel, the touch menu or chat, driving and a bar order. It also pictures the screens a player
acts in, as `screen-skis`, `screen-lift`, `screen-gun` (aimed), `screen-reindeer`, `screen-molkky`, `screen-darts`,
`screen-karaoke`, `screen-race` and `screen-fight` (`look-menus-screens.mjs`). It builds and serves the game itself.

```sh
sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs /tmp/menus                                    # everything
sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs /tmp/menus --style kunta --device phone        # one style, one size
sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs /tmp/menus --only hud --only settings --base http://127.0.0.1:8895
sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs /tmp/menus-safari --webkit --device phone      # in Safari's engine
sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs /tmp/menus --film pause --film settings       # how they open and close
```

- `index.html` shows the pictures with one column a style. `report.md` lists, per state, text under 11 px, text cut off, letters cut off at the bottom,
  overlapping plates, (phone) tap targets under 40 px and text under 4.5:1 contrast (3:1 from 24 px). Text on a picture or
  SVG plate, over the 3D view or fading is only counted, as its contrast cannot be measured: look at it yourself. A fault the HUD already has is listed under the HUD only.
- Each is a lead to check in the picture, not a verdict: a plate that meant to lie over another is listed too.
- It exits 1 when a state did not open or the page logged an error. One style on a phone takes about two minutes on
  software WebGL.
- It serves offline, so the phone apps show their offline screens. Give `--base` with a Worker behind it for the online ones.
- **How a menu moves:** `--film <state>` (repeat for more) saves `<style>/<device>-<state>-film.jpg`: the opening and the closing, each at 0, 40, 90 and
  250 ms, and above each row what moved. Add `--webkit` for Safari's engine, which draws masks and clips differently, and give it its own out directory.
  It holds the page's animations and timers and sets their time, so it shows CSS motion at any machine speed, but not motion that code steps itself (the open map's
  zoom, running numbers). The 3D view stands still, so states drawn in it (driving, `screen-…`, a bar order, the phone camera) have no film.
- A new menu belongs in its `playStates` list, with whatever must be up first as its `before`; phone apps are read from `phone.ts`.

## Rooms: use `rooms.mjs` first

For how an interior looks (materials, lamps, an art style), `rooms.mjs` builds the room and draws it with the game's own
render passes, without starting the game: about a second a picture, on normal or low graphics. It serves the working
tree itself, so nothing has to be built first.

```sh
sh tests/e2e/gate.sh node tests/e2e/rooms.mjs /tmp/rooms --room v12 --room "v40@hour=23&from=0,2,2&to=0,2,-7" --gfx high,low --style kunta
```

- `--room` repeats. It takes a venue id, `airport`, `cabin`, or any name with a kind (`"party@kind=cabin"`). A made-up id with `kind=club` draws one of the real
  club layouts (disco, techno or lodge, picked from the name). After `@`: `from` and `to`
  (camera and the point it looks at, room metres), `fov`, `hour` (21), `date` (2026-12-23), `cloud`, `snow` and `activity` (northern lights, 0 to 1; what the windows show), `t` (seconds into the animations), `bar` (music bar, moves the club lights),
  `steam` (sauna steam, 0 to 1; put `from` in the sauna room, as the haze is only drawn from inside it).
  Without a camera it looks in from the door. The JSON line of a picture lists the rooms' extents and the lamps, to place one.
- The fell restaurant (`v22`) has its view out of the windows upstairs; `hour` picks day or night. The view is painted once, at the
  first tier asked for.
- `--gfx high,low`, `--style <id>` (repeat for several), `--flags a,b`, `--size 800x450`, `--empty` (no people).
- **As a phone builds it:** `--phone`. `--gfx low` alone draws a computer's room on low graphics; a phone also builds it with fewer sides and
  leaves parts out. It draws on low unless `--gfx` says otherwise, works with `--before` and `--style`, and adds `-phone` to the file names.
- **Before and after in one command:** `--before <commit>` (such as `origin/main`) also draws the same rooms from that
  commit, in a temporary checkout that is removed afterwards, and saves `sheet-<style>.png` with before on the left and
  after on the right. The working tree's dependencies are used for both.
- **How long a room takes to draw:** `--perf` then prints the milliseconds a drawn frame of each room takes, the lowest of five rounds, and with `--before`
  `beforeMs` and `afterMs` from the two commits taking turns. It is the drawing alone (no animation or people's steps), each frame waited for. On software WebGL
  (`"software":true`, any cloud container) it says nothing about a graphics card: compare the two sides only, and run it on a Mac for real numbers.
- The same command (same rooms, same order) gives the same picture, byte for byte on software WebGL, so a difference in a before and after pair is the change.
- By hand: `npm run dev`, then `/rooms.html?room=v12&hour=23&gfx=low&style=kunta` (`people=0` for an empty room, `lowgfx=1` for a phone's).
- It leaves out the player, the HUD, steam, the sauna's ice-hole water, a club's house lights at closing time and anything a feature adds to a room at run time. Check the final result once with `look.mjs --venue`.

## What a room costs: `room-cost.mjs`

`rooms.mjs` counts only the rooms it draws. A thing used in many rooms costs most in one you did not picture, so count them all, in seconds and without a browser:

```sh
node tests/e2e/room-cost.mjs                          # every room with a door, heaviest first
node tests/e2e/room-cost.mjs --before origin/main     # only the rooms that changed, the largest change first
```

- `--after <commit>` compares two commits instead of the working tree. `--style kunta` counts the other look (default `painted`); for a commit from before
  that look use `--style today`.
- `low` is a phone or another weak device, which loads fewer shapes. A strong computer set to low graphics draws the `high` count.
- It counts the whole empty room: no people, no steam, nothing a feature adds at run time, and no second pass for shadows or post effects.
- A room marked `(after only)` is new in that comparison, not grown. State the largest growth, not the pictured rooms', in the pull request.

`gallery.html` (every person and animal in a row), `rooms.html` and `movement.html` exist only on the dev server (`npm run dev`). A built
preview silently opens the game at those addresses instead.

## How people move: use `movement.mjs` first

For walking, running, skiing, snowboarding, stairs, jumps, crashes and lift rides, `movement.mjs` runs the game's own simulation steps and draws the
player's body on made-up snow, without starting the game: about a second a strip of eight pictures. Nothing has to be built first.

```sh
sh tests/e2e/gate.sh node tests/e2e/movement.mjs /tmp/moves                                              # every case in Painted and Comic strip, about a minute and a half
sh tests/e2e/gate.sh node tests/e2e/movement.mjs /tmp/moves --case stop --case "up@deg=30&every=2" --style kunta
sh tests/e2e/gate.sh node tests/e2e/movement.mjs /tmp/moves --case flip --before origin/main                         # the strip of that commit above the one of this tree
```

- It saves one strip a case, with the time and speed over each picture, and `sheet-<style>.jpg` with them all (`sheet-<style>-2.jpg` for those that do not fit). There is a mark across the snow
  every half metre: a foot that stands must stay beside its mark.
- Cases (`CASES` in `game/src/debug/movement.ts`; add one there): `walk`, `front`, `run`, `start`, `stop`, `runstop`, `turn`, `runturn`,
  `turnspot`, `up`, `down`, `across`, `runup`, `rundown`, `stairsup`, `stairsdown`, `stand`, `hop`, `deer` (on a reindeer). On skis: `ski` and `skifront` (linked turns), `plough`, `tuck`, `pole`,
  `skijump`, `kicker`, `flip`, `spin`, `crash`, `puton`. On a snowboard: `board`, `boardskid`, `boardkicker`. On a lift: `tbar`, `platter`,
  `chair`, `chairoff` (jumping off), `gondola`.
- After `@`, any of: `keys` (held keys by step, 60 steps a second: `0:W+Shift,90:` runs and lets go after 1.5 s; W, A, S, D, Shift, Space;
  C puts skis on or off, E leaves a lift), `ride` (`walk`, `ski`, `chair_lift`, `gondola`, `t-bar`, `platter`), `gear` (`none`, `skis`, `board`; carried on foot), `speed`
  (at the start of `ride=ski`, m/s), `ground` (`flat`, `up`, `down`, `across`, `stairsup`, `stairsdown`, `bumps`, `kicker`), `deg` (slope, 20), `from`, `every` and `frames` (first step, steps between
  pictures, how many), `angle` (camera: 0 behind, 90 from the right, 180 in front), `dist`, `road=1`,
  `act` (from the first picture on: `wave`, `shrug`, `toss`, `pickup`, `gun`, or `deer` to sit on a reindeer), `drunk` (0 to 100), `gfx`.
- The same command gives the same strips, so a difference between before and after is the change.
- By hand: `npm run dev`, then `/movement.html?case=stop&style=kunta`; without `case` it shows them all.
- Space jumps when it is let go: `80:Space,133:` crouches and then jumps. A trick needs a moment without keys in the air first (see `LEAP`).
- It leaves out villagers and friends, cross-country skis, vehicles, footprints and ski tracks, the empty chair and the puff of snow after a jump off a lift, and how deep a foot sinks into the snow. Check the final result once in the game, with `film.mjs` below.

## People and places in the running game: `film.mjs`

For villagers, footprints, lift decks, the roof stairs and anything else that needs the real village, `film.mjs` starts the game (nothing has to be
built first), holds real keys and draws the same kind of strips from a camera that follows one person, or stands still to watch a road or a
happening: about 20 seconds a strip in the cloud, after half a minute to start.

```sh
sh tests/e2e/gate.sh node tests/e2e/film.mjs /tmp/film                                                   # every case in Painted and Comic strip
sh tests/e2e/gate.sh node tests/e2e/film.mjs /tmp/film --case villager --case "me@at=-1433,-1826,3.14&keys=0:W+Shift,70:" --style kunta
sh tests/e2e/gate.sh node tests/e2e/film.mjs /tmp/film --case footprints --before origin/main                         # the strip of that commit above the one of this tree
```

- Cases (`CASES` in `game/tests/e2e/helpers/filmCase.mjs`; add one there): `me`, `villager`, `villagerfront`, `footprints`, `stairs`, `deck`, a skier's turns down piste 5.3 from behind (`skiturn`; `skiturn@time=22:00` for another hour), the snow plough in traffic (`plough`, `ploughturn`, `ploughhill`), and the fixed cameras `road` and `derby` (the start and finish line).
- After `@`, any of: `at` (`x,z` or `x,z,yaw`; several parted by `;`, and the first where the person can be seen is used), `time` (`12:00`), `do` (a setup
  such as `L.setup.ski()`, run at each place tried, with a fresh game for the next case; a text answer is a refusal and fails the case; write `&` in it as `%26`), `who` (`me`, or `villager`: the nearest one walking in the clear), `keys`, `from`, `every`,
  `frames`, `angle`, `dist` (as in `movement.mjs`), `up` (camera height over the feet, in metres), `clear=0` (film although something seems to hide the person), `before` (below).
- It looks for trees, walls, snowbanks and other villagers between the camera and the person when the film starts, not along the player's whole way. A sign or an awning over a
  high camera is not noticed.
- **Traffic:** `who=traffic` puts a vehicle on `at`, drives it the way `at` faces and films it from a camera that turns with it, so `angle` stays its own
  side: 0 behind, 90 its right. `kind` (`plow`; car, taxi, van, pickup, bus, snowmobile, snowcat, police), `speed` (m/s), `turn` (degrees a second to the left,
  from the start; `from=0` shows the lean begin). The player waits behind the camera. For a slope give `at` a place on one, as `ploughhill` does. Night and fresh
  powder: `time=23:00`, `do=(window.__leviWx.force("powder"),1)`. `--gfx low` films on low graphics, `--low` as a weak phone gets it (`&lowgfx=1`, fewer particles).
  A bus through a right turn: `--case "plough@kind=bus&speed=8&turn=-12&from=0&every=15"`.
- **A fixed camera:** `cam=x,y,z&look=x,y,z` (as `look.mjs --cam`, `y` is the height in the world, about 207 on the village streets) with any
  case that names no `who`, `angle`, `dist`, `up` or `clear`; a `y` of `+3` is 3 m above the ground there; `fov` is 45. Pictures are twice as wide. The line gives the `ground` height under `cam` and
  `look`, and a camera under the ground is refused with the height there. `do` runs just before `from` is counted, so a forced happening is filmed from
  its start: `--case "road@cam=-1545,212,-1880&look=-1531,208,-1889&do=L.huskyrun.force(L.state.time)&from=1&every=20"`. Without `at` the player stands
  a few metres behind the camera; give `at` if they are in the way of traffic there, or if what is filmed needs them near.
- **Keys before the film:** `before` is written as `keys`, and is pressed after `do`; the film's steps are counted from the last step it names, and keys
  still held then stay held until `keys` names a step. A first key without a step is tapped: `before=E,60:W,580:W` presses E, holds W from step 60 and starts
  the film at step 580. A Big Air jump of your own, from the judges' table (E registers and takes you up):
  `--case "road@time=15:46&at=-1245.6,-1370.5,0&do=L.setup.ski()&before=E,60:W,580:W&from=20&every=20&frames=9&cam=-1274.3,+3,-1394.9&look=-1265.7,+2.5,-1369.8"`.
  Nothing says whether the contest took you in, so look for yourself in the pictures. A following camera
  presses `before` again at each place it tries, in the same game, so give `at` one place.
- **A moment of a derby heat:** `derby` starts heat 1 as it begins. Name another heat and second with `do`:
  `--case "derby@do=L.setup.derby(3, 40)&frames=12"`. With a fixed camera the first picture is `from` frames after that second; a camera that follows
  also lets 150 frames (2.5 s) pass first. A `--before` commit without `L.setup.derby` gives no derby strip.
- **The computer's slalom racers and Big Air riders:** the contests follow the game's clock, so set it to just after the contest opens (13:00 and
  15:30). The first racer leaves at once, the next 34 s later (Big Air 36 s). The slalom past its first gate, and a rider over the kicker's lip (7.1 s after the start):
  `--case "road@do=void(L.state.time=780.01)&from=60&every=30&frames=9&cam=-1090.5,+3,-1434.5&look=-1087,+1,-1417"` and
  `--case "road@do=void(L.state.time=930.01)&from=390&every=20&frames=9&cam=-1224.7,+3,-1364.5&look=-1250.7,+6,-1349.6"`.
- The game's own camera does the filming, because villagers only move their legs where it sees them.
- The same command films the same people, so `--before` compares like with like; how a step falls can still differ by a frame. Each style has its own villagers.

## A whole day in one style: `style-day.mjs`

After a change to an art style, `style-day.mjs` walks one game day (square, lift, run, cabin, night drive, storm, party, sky, dream, club, phone, sunrise, goats) and puts Painted beside Comic strip (`kunta`, the only other style it takes) in `sheet.jpg`. It is a hand tool, not part of `test:pr`.

```sh
sh tests/e2e/look-serve.sh 8901                                               # in the background
node tests/e2e/style-day.mjs http://127.0.0.1:8901 /tmp/day kunta             # everything, about half an hour in the cloud
node tests/e2e/style-day.mjs http://127.0.0.1:8901 /tmp/day kunta storm club  # some groups; an unknown name lists them
```

A group that has all its pictures is not shot again, so a stopped run goes on where it was. Give each build its own out directory. A group whose step fails, such as on a renamed debug handle, keeps no pictures and the run exits 1.

## Moving pictures

A person on foot, on skis, on a board or on a lift: `movement.mjs` or `film.mjs` above, with a camera of their own.

**How the game's own camera moves** (a lift ride, a walk round a corner, a drive), as the player sees it: `look.mjs --film`. It settles first, runs the
`--do` steps and films from the next frame on, so the last step is what sets the movement off:

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8901 /tmp/film --seed 1 --phone --style painted --at=-1339,-1611 \
  --do "void (L.state.stats.hasLiftPass = true)" --do "void L.commands.push({ type: 'rideLift', liftId: 'lift23483657' })" --film 15x20 --no-hud --shot board
```

**Add `--no-hud` when you film a thing or a movement:** at 640x360 the game's text boxes cover about half of each picture, enough to hide that
the thing stands still. Leave it out only for a film of the texts themselves.

The line gives the largest `step` (metres) and `turn` (degrees) the camera made in one frame, and `at` which second of the film, counted in every frame and not only in the
pictured ones: a jump that lasts one frame shows there. Film that second again with a small number, such as `--film 2x20`, after `--do frames:<n>`. The camera follows the player
as in play. Walking: `--do "void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))"` last. Fades of the HUD run on the browser's clock and may
look unfinished. Not with `--freeze`, `--crop` or `--tree`. A film's name may not end in `-2` or another number: those are the further sheets of a long one.

**A small thing in front of the player** (a street scene, a thing on the ground) is hidden behind them in such a film. Give the film a fixed camera with
`--cam` or the stop's `@cam=`, without `--freeze`: the camera is put there after every move of the game's own, also in a room (`--venue v12:bar@cam=0/2/-1/-3.5/1/-3.3`,
in the room's own metres) and while the player drives, so the game still runs and draws as in play.
The line then gives `fixed`, the camera, in place of `step` and `turn`. A place on a set date and at a set time, in one command:

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8901 /tmp/film --seed 1 --style painted --date 12-31 --time 23:30 --at square \
  --cam=-1331,205.5,-1658,-1339,204,-1659 --film 20x8 --no-hud --shot square
```

The player stays where `--at` put them, in the picture if the camera looks their way: stand them beside or behind the camera. What `--cam` says about people,
ladders and yard things far from the player holds here too. `--cam` holds for the pictures after it, and a still with it is refused without `--freeze`: give `--cam off` before the
next `--shot` to end it (`--film 20x8 --shot scene --cam off --shot after`). A stop's own `@cam=` cannot be ended. A story film that takes the camera itself is not filmed this way.

To picture other movement at speed in the game, leave out `--freeze`, hold a key down in `--do` and let some frames pass:

```sh
--do "L.setup.ski()" --do wait:2000 --do "void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))" --do frames:40 --shot moving
```

The key stays down for the pictures after it, until a `keyup` of the same code.

## Before and after pairs

Give both runs the same `--seed 1` and the same other options, each on its own frozen build. Without it the
outfits, the crowd and the draw counts differ on every run; with it two runs of one build give the same picture, so what
differs is the change. The random numbers come from the seed and every frame is 1/60 s, counted instead of timed.

- Take both pictures with the same version of the tool: a change to `look.mjs` can move the camera or the crowd a little.
- A seeded run always plays offline, even with a Worker behind the build: a room's clock and players differ every run.
- `wait:<ms>` is counted in frames too. For a short effect use `--freeze --settle 0`, as the default settling is two seconds.
- Toasts are hidden, and `--perf` measures the same frames each run (12 on software WebGL, whatever the seconds).
- `--profile` covers the same frames each run, 30 for every second asked; compare its `steady`, not `cpuMsPerFrame`.
- Frame times on a real GPU: `render-bench.mjs … --seed 1` starts the same way, so two builds draw the same scene and one round of
  each is a fair pair. Standing stops only, not `ski` or `drive`.
  A room is a stop too: `--at square --venue v39` measures the square and then the shop (`--venue v12:bar` stands at the bar).
- A change that itself draws random numbers, or adds or removes a character, can still move the others.

## Does it cost more? Two builds side by side

Two separate runs of one build differ by up to a fifth in script time, more than most changes. `--against` opens both builds in one browser,
where they play the same seeded frames and take turns every ten of them. Serve each build with `look-serve.sh` on a port of its own, the new one first:

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --seed 1 --gfx high --crowd 39 --at square --against http://127.0.0.1:8896
```

One line per stop: `after` (the first address) and `before` (`--against`), each with `ms` of script per frame, `calls` and `triangles`; `changePct`, with
the `range` another run would most likely give; `perRoundPct`; and a `verdict`. A stop takes about four minutes in the cloud. Read it like this:

- **Under 2% is no difference.** A build against itself came out 0.4 to 1.3% apart in four runs. `--turns 270` (default 90) narrows the range; under 60 there is no verdict.
- It is measured in two rounds in fresh pages, because the page opened first runs 1 to 2% faster; `perRoundPct` shows both.
- `calls` and `triangles` barely move between equal builds, so look there first. Not at all is too much to ask: sound stays on, and its loading can shift a few random numbers. Drawing is left out: on a real graphics card use `render-bench.mjs`.
- Only what runs inside a frame counts: work moved behind an `await` or into a worker's answer drops out of `ms` without being saved.
- A `--venue` that only one build has ends that stop with an `error`, and puts the builds out of step for the stops after it: measure those in a run of their own.
- Turn the camera to what changed (`--at x,z@yaw=…`): a crowd behind the player costs little.
- `--do`, `--time`, `--weather`, `--style` and `--low` count for both sides. The builds need not be unminified.
- Two ways inside one build: let the code read a name on `window` (not committed) and give `--switch __newWay` instead of `--against`.
  It is `true` in the turns of `after`. Both sides are one page here, so they play frames next to each other, not the same ones.

## Output

One line of JSON per stop (per picture with several `--shot`): `stop`, `x`, `z`, `low`, `phone`, `cam` (the camera's real distance from the player
in metres), `rig` (the distance asked for), `clock` (with `--seed`: the page's time in ms), `shot` (the path, with the `calls` and `triangles` of that picture) and, with `--perf`, `frames`, `medianMs`, `p90Ms`,
`worstMs`, `limit` (what held the frames back), `calls` and `triangles` (medians per frame), `textures` and `geometries` (the renderer's counts).
On stderr, a run that spends over a minute on one step says which step, and how much memory the browser holds. In the cloud a
run stops with an `error` that names the step and the memory when under 1.5 GB is left on the machine, instead of hanging or crashing the page.
A last line `{"errors": …}` or `{"error": …}` and exit code 1 mean page errors or a failed step.
A shader that does not compile is a page error and comes first in `errors`; its picture is not worth reading.

## Instant states (`L.setup`)

`--do` runs against `window.__levi`, and `L.setup` (src/debug/setups.feature.ts) puts the game in a state at once, so a
check never has to play its way there. Each returns `true` or a short reason. Other handles that already exist:
`L.yeti.spawnHere()`, `L.ufo.spawnHere()`, `L.popups.forceCut = 1` (power cut), `L.encounters.force(L.state)`.

| Call | State |
|---|---|
| `L.setup.app("feed")` | A phone app by id: home, feed, quests, friends, selfie, taxi, ski, scores, tours, achv, guide, cabins, extra |
| `L.setup.derby(3, 40)` | The clock that the reindeer derby and its friends' news share is put 40 s after the start of heat 3 (below 0: the line-up; a heat is 100 s), and runs on from there. Answers a reason unless the derby is on (10:30 to 12:00) |
| `L.setup.postSheet()` | The Frostagram post sheet over the game with a test photo (needs the online room) |
| `L.setup.post("caption")` | Posts that photo to the feed (local worker only) |
| `L.setup.hold("beer", 5)` | A drink in the hand, with that many sips |
| `L.setup.gun("rifle", true)` | Owns a loaded gun and draws it (`false` holsters); rifle, shotgun, flaregun, pistol |
| `L.setup.coop("group_photo", 2)` | Joined co-op group with two fake players standing near (needs the online room; it relays the fake roster, so use a local worker only) |
| `L.setup.row(5, 0.7)` | Seven villagers in a row that far ahead and that far apart, in fixed outfits and jacket colours, facing the player. A third argument `true` adds one with skis on the shoulder and one with a snowboard beside them |
| `L.setup.chaser(4, 1)` | The owner of stolen skis, arms up, about to run after the player |
| `L.setup.remote(4, 0, "Testi")` | A fake second player `dist` m ahead and `side` m across; `clearRemotes()` removes them |
| `L.setup.bear(30)`, `L.setup.moose(30)` | A bear or moose that far away (forest only; a reason string if nothing fits) |
| `await L.setup.interior("v12", "bar")` | Walks through a venue's door and stands on its first interaction point of that kind (bar, bed, stage, …), so E starts the action; without the kind it just goes inside. Venue ids are in `L.world.features.venues` |
| `L.setup.ski()` | Gives skis and puts them on (`ski(false)` takes them off); only from walking |
| `L.setup.traffic(x, z, yaw)` | A standing traffic car at that spot, pitched to the road, with its lamps and headlight pool when dark; `traffic(null)` takes it away. Nothing collides with it. `L.setup.traffic(x, z, yaw, { kind: "plow", speed: 6 })` places any kind (car, taxi, van, pickup, bus, plow, snowmobile, snowcat, police) with its driver and drives it straight on at that many m/s |
| `L.setup.vehicle("car", 0)` | Climb into a car, van, taxi, pickup, police van, snowmobile, kicksled or snowcat that far ahead (up to 5 m). The vehicle you already sit in is taken away for it. Throws with the reason when you do not get in |

Example: `--do "L.setup.remote(4)" --do "L.setup.vehicle('car')"`. A frame of a short effect: `--do "L.setup.ski()" --do wait:2000 --do "<js that starts the effect>" --freeze --settle 0 --shot fx`.

**A thing put on the ground.** From behind, the player stands between the camera and the thing. Drop it, step the player aside and
look back at it from the far side, low. It lands 0.58 m ahead of the player (−z at yaw 0); here the camera is 1.3 m beyond it
and 0.7 m above the square's ground (203.2):

```sh
sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:8895 /tmp/look --seed 1 --size 640x360 --at=-1339,-1663 \
  --do 'L.commands.push({ type: "crime", cmd: { a: "take", w: "baguette" } })' --do frames:30 \
  --do 'L.commands.push({ type: "crime", cmd: { a: "drop" } })' --do frames:120 \
  --do "L.state.player.x += 2.5" --do frames:30 \
  --freeze --no-hud --cam=-1339,203.9,-1664.9,-1339,203.2,-1663.6 --shot dropped
```

Elsewhere, `--print "L.world.heightAt(x, z)"` gives the ground's height.

## Reading it

- **Look at every PNG you take.** A `cam` far below `rig` means a wall pulled the camera in to the player's head:
  move the stop (`x,z`) or turn it (`@yaw=`).
- Compare like with like: `--seed`, same places, same time, same weather, same graphics tier, on builds made the same way.
  The numbers move with machine load; frame time is a guide, draw calls and triangles are exact.
- For a feature, compare a build with its flag off against one with it on (`VITE_FLAGS=<name>`), on normal and
  with `--low`, and put the pictures on `pr-assets` (the `integrate` skill).
