# Art styles

A player can choose how the game looks on their own screen. New players, and everyone who has not picked a style, get
`FIRST_STYLE` in [styles.ts](styles.ts). The world without a style (`NO_STYLE`, id `today`, "today's look" below) is what
every style is drawn on top of. It has no code here and is no choice in the menus. Every style is one folder, `art/<id>/`, whose `index.ts` exports an `ArtStyle` ([hooks.ts](hooks.ts) lists and types
every hook).

Try one with `?style=<id>` in the address, also in `gallery.html`; `?style=today` shows the world without a
style, to compare with. Opening one so leaves the saved choice alone.

## How it loads

`start.ts` runs before anything else. It loads the chosen style, puts it in place, and only then runs `main.ts`,
because the game builds its shaders, colours and models as its modules load. So:

- **The style is fixed for the life of the page.** Module-level code may depend on it, and changing it reloads.
- **A style never imports a module that uses `art/hooks`,** such as `render/style.ts`, `world/sky.ts` or `npc/rig.ts`:
  that module would be built before the style is in place. Import `three`, your own files, types and small helpers;
  take the rest from what the hook passes you. `artstyles-unit` checks it, and at run time the game logs an error
  and shows today's look.
- **Nothing outside `art/<id>/` imports the style's files,** so players of other styles never download them.
- **A style that crashes the graphics twice in 10 minutes makes way** for the first style (one opened by address, for the
  saved one). If the first style crashes twice,
  the game switches to the lightest graphics, and after two more crashes to today's look, called `Plain` in the menus while it
  shows. `?style=` is cleared and one line on the title screen says what happened (`stepBack`). On touch devices a page
  that died on screen counts too.
- Put changes to three's `ShaderChunk` in `setup()`, not at the top of a file.

## Adding a style

1. Make `art/<id>/index.ts` with `export default { … } satisfies ArtStyle;`.
2. Add a line to `ART_STYLES` in [styles.ts](styles.ts) with `ready: false`. The name is one or two words that
   say what the player will see, and never a real artist, studio or comic.
3. When it is finished, set `ready: true`. That puts it in the settings and the main menu.
   To drop a style, set `ready: false` again: players who had picked it get `FIRST_STYLE`.

## The hooks

| You want to change | Use |
|---|---|
| How light falls on everything | `shaders.lightRamp`, `shaders.rimLight`, `shaders.hillShade`, or three's chunks in `setup()` |
| Snow on the ground | `shaders.snow`, `shaders.snowNormal`, `shaders.snowGlow` |
| Rooms indoors | `values.roomPlan` (wall colours, lamps; a room's `built` says what floor, walls and ceiling are made of, so new colours alone never change the construction), `values.lampBeat`, `materials.room`, `materials.roomSign`, `values.signOrder`, `values.karaokeStrip`, `materials.iceHole`, `materials.roomMist`, `materials.clubHaze`, `materials.danceFloor`, `materials.panorama` (the view from the fell-top restaurant) |
| Snow, road and track marks | `shaders.snow`, `shaders.snowGlow` for the ground; `materials.ground`, `roads`, `paving`, `skiTrails`, `snowPiles`, `tracks`, `skiSpray`, `snowPuffs`, `pisteMarkers`, `lampHalos`, `footShadows` |
| Weather and snow in the air | `materials.snowfall`, `snowfallNear`, `looseSnow`, `spindrift`, `smoke`, `cannonSpray`, `breath`, `coldBreath`, `eventFlames`, `eventPuffs`, `eventVeil`, `fireworks` (the village event), `rocketSparks` and `rocketStreaks` (New Year and players' rockets, with [burst.ts](burst.ts)), `signHalo`; `shaders.villageLight`; `values.stormFogTint`, `values.flakeShare`, `values.rocketFlicker` |
| Roofs lower than the game's | set `feet` on what `bendBuilding` returns; people and loot are then drawn standing there ([drawnRoofs.ts](../world/drawnRoofs.ts)) |
| More things in the village | `models.villageExtras`: ask `free()` for a clear spot, then `stand()` claims it |
| Paint that follows the slope | `onWorld`: `bakeSlopes` from [slopeMap.ts](slopeMap.ts), then `HILL_GLSL` (which way the fell falls, how steeply) and `RUN_GLSL` (the way a piste goes, metres from its middle line and along it) with `slopeUniforms` |
| A postal carrier with a kick sled who does a daily round | `values.postRound` ([postround](../postround)) |
| The board over each venue's door | `models.venueBoard` |
| Any other material | `materials.<slot>`: you get the finished material; replace `fragmentShader`, add uniforms, or wrap `onBeforeCompile` |
| Sky colours | `paintSky` once, `onSky` whenever the sky changes (also the light and the fog); a style that draws its own sun places it with [sunDisc.ts](sunDisc.ts) |
| Shadows, outlines, snow on roofs | `values` |
| Low graphics colours, where there is no final pass | `shaders.lowTone` with `lowColor` |
| Buildings: paint, trim, the shape of a finished building | `values.buildings`, `models.bendBuilding`, `materials.walls`, `logs`, `roofs`, `fittings`, `signs` |
| Dry grass standing in the snow (none today) | `models.groundPlant` |
| Trees and people | `models`, `values.peopleParts`, `materials.people`, `materials.body`, `values.body`, `values.snowShoveller` |
| Vehicles, lifts and event props | `values.vehiclePart`, `materials.things` (called for each paint), `fleece` (the coats and masks of the goats on 13 January, after `things`), `standing` (event huts and poles, the sled hill's hut, the helicopter pad), `glass`, `bubbles`, `sparks`, `fairyLights` (Christmas bulbs); `materials.lampPools` and `models.layHeadlights` for the light they throw; mission markers are `beacons` and `beaconIcons`; a dream's light is `guidingLight` |
| Parked cars and other village props | `values.parkedPart`, `materials.props` |
| Menus, HUD, phone and map frames | `css`: `import css from "./ui.css?inline"`; see below |
| Animals (`npc/beast`) | `materials.animals` |
| The maps' own drawing (land, roads, runs, icons) | `values.map` |
| The final picture, keeping the game's passes | `materials.picture`, `materials.outline`, `onFrame` |
| Ground shadows on Low graphics | `onWorld: castWorld`, then `castFrame` and `CAST_GLSL` from [castMap.ts](castMap.ts) |
| The final picture, with your own passes | `screen()`, which also runs on Low graphics |
| The final picture on Low graphics only | `lowScreen()`; ground shadows there come from [castMap.ts](castMap.ts), with `onWorld: castWorld` |

`onSky`, `onFrame` and `models.layHeadlights` run every frame: allocate nothing in them. `layHeadlights` gets one car's pool or the
instanced mesh of all traffic's.

In `ui.css`, put every rule inside `:root[data-art="<id>"] { … }` so it wins over the game's sheets. Phone and touch rules
are `&.phone …` and `&.touch …` there. `@keyframes` and `@font-face` go outside the block, with the style's id in their name. A rule the
game marks `!important`, or sets from code, needs `!important` in yours too.

**A hook is missing?** Add it to `hooks.ts` and call it with one line where the game builds that thing. Pass today's
value in and use what comes back, so today's look cannot change. Do not write `if (anime)` in the game's code.
