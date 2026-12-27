# Things to know before changing code

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

Loaded only for code work. Read it before touching the game or the worker;
[CONVENTIONS.md](../CONVENTIONS.md) says how code is written.

- **Simulation and rendering are separate.** `game/src/sim` holds plain serialisable state, advanced on a fixed
  tick through a command queue. Rendering reads it and never writes it.
- **Coordinates.** `x = E − 409000`, `z = 7521000 − N` (ETRS-TM35FIN metres). Forward for a yaw is
  `(−sin yaw, −cos yaw)`.
- **Place data lives in `places/<id>/`.** Code never names a lift, piste, road or building id or a village
  coordinate: use `place.core` (`game/src/place`) and `featureAnchor(name)` / `pointAnchor(name)`
  (`game/src/place/anchors.ts`). A new set of anchors is its own `places/levi/anchors/<area>.json` plus one import
  in `anchors.ts`; `place-unit` checks every feature anchor exists in the world data.
  Code imports pack files from `places/levi/`; a `PLACE=<id>` client build redirects those imports to
  `places/<id>/` (`game/placePack.ts`), so every pack needs each file the game imports, except under `content/`: a Levi-only content file the pack lacks falls back to the inert stand-in of the same path in `game/src/place/emptyContent/` (a `*.feature.ts` there is dropped when the pack has a feature of that id). `tools/smoke-place.sh [id]` builds a pack, starts its Worker and has two players meet; `places/test` is the empty pack it uses. Unit tests and the type
  check always use Levi; place-only features live in `places/<id>/content/*.feature.ts`, which the registry finds for the chosen pack only (a bare import such as `three` there resolves from `game/`); the Worker gets only `place.json`, through `__PLACE__` (`game/wranglerPlace.mjs`).
- **Saved times.** Joining a room can set `s.time` back by hours. A state field that keeps a time to wait for or to count from (`s.time + 30`) needs its line in `game/src/net/clockBack.ts`, or the wait grows by those hours.
- **Horizon.** The land beyond the map is painted by the sky shader (`game/src/world/skyline.ts`) from three rings of real
  hill heights in `places/<id>/skyline.json`, baked with `tools/build_skyline.py`. Heights are stretched with distance, so do not measure from it.
- **Ground height.** `World.heightAt` includes the drawn road surface and the paving of the square. Stand things on it; do not add your own offset.
  Drawn figures are the exception: on snow they are sunk by `batch.sinkAt`, so clothes or props laid over one
  (`Actors.onDrawn`, `placeFigure`) float above it unless sunk as much.
- **Things that fly** land on roofs, crates and the ground through `game/src/world/landing.ts`; `heightAt` alone is only the ground.
- **Controls** are registered in `game/src/player/actions.ts`. Three rules pick the key: E acts on the world
  (talk, sit, open, ride, get off), Q uses what is in the hand (`game/src/sim/equipped.ts`), C is the skis. Every wheel slot, phone tile and menu entry has
  exactly one key (`game/src/ui/wheelKeys.ts`).
- **Touch buttons keep to the edges.** `layoutOk` in `game/tests/e2e/tests/touch.mjs` fails a visible touch button (`.tc.on .b`) that is under
  44x44 px, overlaps another, is blank, lets a touch at its centre land on its icon instead, or reaches into the middle of the view (30% to 70% of
  the width, 20% to 70% of the height), on a phone held sideways. When a change adds or moves a touch button, run the `touch` test before the review ([agent-testing.md](agent-testing.md)).
- **Players move keys.** `game/src/ui/keyBinds.ts` swaps the keys of a real key press before any other listener sees it, so code reads the
  game's own keys (`e.code`, never `e.key` for a letter) and only menus ask `physicalCode(e)`. A text that names a key goes through `keyText()`
  once, where it is drawn, with the key as a cap (`<b>E</b>`), after "Hold", "Press", "·" or ":", or in brackets, so that
  `ownKeys.ts` finds it; other wording needs a line there and in `keybinds-unit`. A new action on a key of its own gets a row in `keySettings.ts`.
- **E picks one target** (`arbitrate` in `game/src/player/actions.ts`). Actions that have an `at()` position compete
  by cost: distance (minus `at().r`, so a big thing such as a door or vehicle is reached from its edge) divided by
  how squarely the player faces it; the lowest wins. A faced door has its cost cut to a fifth, so a new E action
  at or beside a venue door loses to the door unless it sets `blocks: true` (the first fitting action in
  `PRIORITY` order stops the search) or a wide `r`. An action that goes before others names them in `beats` where it is registered (`waitsFor` is the other way round); add no new rule to `arbitrate`. People (talk, pickpocket, give) are pushed behind a door,
  an encounter or a conga. The action already on the prompt keeps a small bonus, so it does not flicker.
  `debugTargets(s)` lists each action's cost and distance; check it before you reach for an E2E run.
- **The wire protocol** is in `game/src/net/protocol.ts` and validated in `game/worker/room.ts`. Old clients
  stay connected for minutes after a deploy: a protocol change must keep working with the previous client and
  the previous server. Add capability bits or optional trailing fields; never renumber or reuse.
- **The Worker type-checks some of `src/` without the page's types.** Declare shared types in `game/src/types.ts` itself, not as imports
  from files that use the page (such as `world/lifts.ts`), and check with `npm run typecheck`: `tsc --noEmit` alone misses it.
- **A pose friends see** takes the next free emote id (31, then 32 and up) and one line in `POSES` (`game/src/player/emotes.ts`); type checking refuses an id
  used twice there. Give `emoteToBits(id)` to `net.emoteBits` unchanged: `|` loses an id above 31. Older versions show a plain player.
- **Quest messages** (`net.sendQuest(op, id, data)`) carry what a feature shares online. `op` is one of the eight words in `QUEST_OPS` (`game/src/net/protocol.ts`): `open`, `roster`, `join`, `leave`, `done`, `pass`, `mark`, `prog`. The server drops a message with any other word, and a feature's own unit test with a stand-in `net` does not notice, only `questchecks-unit`; say what the message means in `data` instead. Listen with `net.listenQuest(id, handler)`; it
  returns the function that stops listening, so pass it to `ctx.onDispose`. The server relays an id it does not know. To have it refuse bad
  messages, add `game/worker/questChecks/<feature>.ts` (one `checkQuest(id, …)` call), its import line in `questChecks/index.ts`, and a case in
  `tests/questchecks-unit.mjs`; do not add checks to `room.ts`. Use `net.sendCatchUp` instead for what the player did not just do (asking the
  room on arrival, answering those who ask) and try again when it returns false: it leaves room for the player's own actions. `sendQuest` and
  `sendCatchUp` take a `QuestOp`, so type checking refuses another word, and a development build warns in the console of a message the
  server would drop (the word, the id's letters, more than eight values).
- **A server check that needs the sender's state** (a `checkQuest` reading `q.state`) drops, without a trace, a message sent before the server has seen
  the player. That is the whole "Near players" start, while `net.holdSend` is true: wait for it to end before sending, and let an arrival's
  "tell me yours" word pass without a state. The server gives a leaver's number to the next arrival at once, so "is this number in the room"
  does not mean "is this player still here".
- **A remote player's slot stays held for 30 s after they drop** and nothing announces it, so their last state keeps being drawn. A feature that needs
  to know the player is still live asks `RemotePlayer.heardWithin(serverNow, ms)` and sends its own heartbeat bit (state is otherwise sent only on change, keepalive 20 s).
- **Every deed has an achievement.** `deed(s, "x")` (`game/src/sim/deeds.ts`) counts something an achievement waits for; `achievement-deeds-unit` fails for one without.
  To remember something else, use an optional field of the feature's own state in the save, or read what is there already (`workedBar` in `game/src/sim/crime.ts`).
- **Saves and server tables only gain fields.** After a bad release the version before it runs with what the newer one wrote: never
  rename, drop or give a new meaning to a saved field, a stored key or a column. A new Durable Object class (a migration in
  `wrangler.jsonc`) cuts the way back to every version before it, so ship it alone, in a release of its own.
- **One character, several tabs.** The tab that started a character last plays it; the one before saves, stops and says so
  (`game/src/profiles/playingTabs.ts`). Save through `profiles.save`, which refuses in a tab that lost its character. A store that keeps
  its data in the page and writes it by itself (on a timer, on `pagehide`) asks `pageMemory.old()` first and adds its writer to `pageMemory.writers`.
  Two tabs may also play two characters: never write a block they share from the page's own copy. `KeptChars` (`profiles/keptJson.ts`) puts in only the
  characters this tab changed (`touch(id)`); what belongs to the whole browser is joined with the disk first (`daily/join.ts`); what lies
  piste by piste goes through `PerPiste` (`ghost/perPiste.ts`).
- **Rewording a player text.** `game/src/ui/touchTexts.ts` matches texts word for word, and `onlyKeyHints()` in `ui/touchWords.ts` hides a
  touch message that is only key hints (a leading "A " reads as the key A): check both (`touchtexts-unit` fails only for a line of
  `PHRASES` that no text matches any more). A text edit can delete the statement beside it with every
  check passing, so after a large one read the removed lines that are not text.
- **The privacy page stays true.** A change that stores, counts or sends something new about a player, keeps it for another time, or changes when
  the microphone sends, changes `game/public/privacy.html` in the same pull request. `privacystore-unit` fails for a server table, column or stored
  value that is not on its list, and `privacytext-unit` when a time limit it knows no longer matches the page. What is sent, counted under a new name,
  heard by others or put inside a value stored already has no test, so read the page.
- **Open snow stays mostly empty.** `Calm` (`game/src/world/openYards/calm.ts`) decides which scenes of the open-area dressing stand: by a wall, a road or
  a path, with room before the next. A scene that is left out still gets its ids, and its records lie at `OFF_MAP`: code that builds something for
  every knockable or takeable (a seat, a sign) skips those with `isLeftOut`; a search by distance needs nothing.
- **Ids are stable.** Venue, lift, piste, road and spawn ids in the world data are referenced by saves and by
  other players. Append; never renumber.
  The same goes for the found things: a loot spot's number is its line in `places/<id>/loot.json`, whatever is moved or
  taken away around it. Add spots at the end (at most `MAX_SPOTS`), and never make such a list by walking the world.
  An empty list, as in `places/test`, falls back to such a walk: a place needs its own list before it goes live. What lies at a spot
  comes from `CAT` (`game/src/loot/defs.ts`): after a change there, friends on the old and the new version see different things until both reload.
- **Characters only appear and disappear out of sight** (`unseen()` in `game/src/npc/common.ts`).
- **Debug handles** for tests live on `window.__levi` (state, commands, world, npcs and most systems),
  `window.__leviNet` and `window.__leviQuests`. They exist in dev builds and with `?debug` in the address.
  `__levi.impacts.lastHits` is a ring of the last 8 traffic hits (time, vehicle type, source, distance, height
  difference, player mode; oldest overwritten, so sort by `t`), for diagnosing "hit by something I couldn't see".
- **Faults reach the owner's statistics page.** `game/src/telemetry` reports uncaught errors, and any `Error` passed to `console.warn` or
  `console.error`: when you catch a fault and carry on, log it with a fixed text and the error itself (`console.warn("[shop] prices", e)`), never swallow it
  or put a player's text in it. A fault that throws nothing calls `report()` (`telemetry/report.ts`). `node tools/where.mjs v1.0.120 '<where>'` turns a
  report's place into the line of code. Nothing is sent from localhost or with `?debug`.
  After changing how faults are reported, run `node tests/e2e/break-check.mjs` in the game folder: it breaks a local build in the ways players could
  meet and fails when one leaves no report. It is run by hand, not by `test:pr`.
- **Features register themselves.** A new feature is a `*.feature.ts` file in its own folder, found
  automatically ([game/src/features/README.md](../game/src/features/README.md)). It gets the shared services
  through `AppContext`, lists what it must come after, and hooks into the frame, the prompt line and the debug
  handle. Do not add construction or per-frame calls for a new feature to `main.ts`. A feature that the title screen does not need is
  named `*.late.feature.ts`: its code loads after the title, and no trip starts without it.
- **Where the game is assembled.** `main.ts` only calls the stages in `game/src/boot/`: `setup.ts` builds the
  shared systems in order into one `Game` object (`game.ts`), `input.ts` binds the keys, `frame.ts` is the per-frame
  loop and `promptLine.ts` the prompt line. A stage reads only what earlier stages made; later ones are reached
  lazily through `g.` inside callbacks.
- **Lamps and shaders.** The number of visible lights in the scene is part of every shader: adding, hiding or removing one
  rebuilds them all in the middle of a frame, which froze teleports for seconds. An outdoor lamp goes through
  `world.addLight` (the nearest eight shine), never a `PointLight` of its own; `outdoorlamps-unit` checks it.
- **Jumping far.** Move the player far away with `ctx.ui.jump(message, go)` (`game/src/boot/cover.ts`): it shows the loading screen,
  runs `go`, builds the shaders and lets the player see the new place once it draws smoothly.
- **Shared files.** `game/src/main.ts`, `net/index.ts`, `ui/screens.ts` and `sim/types.ts` are touched by most
  features. Keep edits there small and additive, and rebase often; never reformat or reorder them.
- **Art styles.** `game/src/start.ts` runs first and puts the player's chosen style in place before `main.ts` loads; render code asks it through the one-line calls from `game/src/art/hooks.ts`. Read [game/src/art/README.md](../game/src/art/README.md) before touching a style or a hook. Keep the hook call when you change the code around it.
- **Model gallery.** `npm run dev`, then open `/gallery.html?set=vehicles` (or `sleigh`, `small`) to look at a model on its own; it prints the triangle count in `document.body.dataset.tris`. Dev only, not in the build.
- **Seats.** `/gallery.html?set=seats&kinds=taxi,van,gondola&who=me,helmet,pensioner&yaw=1.57` fills every seat of a vehicle as friends see it; `&xray=1` draws the vehicle as wires. Check both `style=painted` and `style=kunta`, whose heads are taller, `&scale=0.9` and `&scale=1.1` (the smallest and largest player), and `who=me,helmet,shirt,pensioner`. Add a new pose field to `NUM_KEYS` (`game/src/player/poseKeys.ts`): the gallery does not blend poses, so it hides a missing one.
- **Room gallery.** Pictures of interiors in any art style without starting the game: `tests/e2e/rooms.mjs`, described in the `look` skill. By hand: `npm run dev`, then `/rooms.html?room=v12&style=kunta`. Dev only, not in the build. What a change costs in every room: `node tests/e2e/room-cost.mjs --before origin/main`.
- **Movement film.** Film strips of people on foot, skis, a board and lifts in seconds, without starting the game: `tests/e2e/movement.mjs`. Villagers, footprints and real places, in the running game: `tests/e2e/film.mjs`. Both are described in the `look` skill. By hand: `npm run dev`, then `/movement.html?case=stop&style=kunta`. Dev only, not in the build.
- **Things placed inside each other.** `node tests/placed-overlaps.mjs` from `game/` (about 1.5 minutes, `--style kunta` for Comic strip) lists what stands inside something else (also a row of equal things inside each other), reaches through a wall or roof, or flickers because two faces share a plane, with the place and depth. Run it after placing or reshaping anything in the village, and compare with `main`. A picture on a board needs 1 cm of air.
- **Car doors and climbing on.** `game/src/drive/doors.ts` cuts the doors out of a car's body only while one stands open. A part of a vehicle that goes through a doorway is added with `addAtDoor` in `vehicleLook.ts`: `floor` is cut away inside the doorway, `keep` stays whole. `game/src/player/climbIn.ts` draws the way into any seat: through a door, up `steps` to a high one, or onto a snowmobile or kick sled (no doors in the list). Look with `/gallery.html?set=climb&kind=car&at=0,0.3,0.6,0.9&way=in&seat=0&yaw=2.5` (`way=out`; seats 0 to 3; `kind=van`, `snowmobile`, `kicksled`, `snowcat`; `side=1`; `scale=1.1`). Run `npm run test:unit -- cardoors` after a change to a vehicle's shape.
- **Animal bodies.** One skinned mesh per species, posed and drawn by `game/src/npc/beast` (`BeastBatch`). A species is `tools/animals/<species>.mjs` (the shape; run `node tools/animals/build.mjs <species>`), a line in `beast/list.ts`, its poses and coats in `beast/`, and `game/src/debug/beasts/<species>.ts` for the gallery. An animal of the forest also gets a line in `beast/forest.ts`. A body that does not stand on four legs brings its own pose-to-bones function, as the Yeti does (`solveYeti` in `beast/yeti.ts`). Paws and gaits are in `beast/paws.ts`; `debug/forestShow.ts` shows a forest animal through its own states. Birds share `beast/birdPose.ts` (wings on the front leg and ear bones, sculpted open) and `tools/animals/bird/parts.mjs`. Look with `/gallery.html?set=beasts&kind=reindeer&act=stand,graze,gallop&at=0.2,0.5&coat=0,4&wears=3,12&yaw=1.3`.
- **Character body.** People are one skinned mesh (`game/src/npc/body`). Change the shape in `tools/character/shape.mjs` and run `node tools/character/build.mjs`; paint and outfits are in `body/shader.ts`. Look with `/gallery.html?set=people&act=walk,ski,sit&wear=bare,knit,fur&yaw=3.7&sunz=3`.

## Camera pitch sign and piste steepness

- `CameraRig.pitch` (`src/player/cameraRig.ts`) is the camera's elevation above the player: the camera sits at
  `target.y + sin(pitch) * dist`, so a positive pitch looks down on the player and a negative one up (clamped to
  -0.25 to 1.3). `look.mjs` `@pitch=` and `--pitch` set it; read it in a script as `window.__levi.rig.pitch`.
- A piste's steepness is not stored. Measure it from a script: take `L.world.features.pistes` points (`{x, z}`)
  and compare `L.world.heightAt(x, z)` between neighbours: `Math.atan2(h0 - h1, Math.hypot(dx, dz))` is positive
  going downhill along the point order.
