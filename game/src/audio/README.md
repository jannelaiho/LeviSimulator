# src/audio — game sound

Procedural Web Audio (no assets). `audio` (singleton, `src/audio/index.ts`) **polls the game state every
frame**, so most sounds need no wiring: footsteps, ski hiss / edge chatter / powder, wind, jumps and landings,
crashes, lifts (station machinery, tower clacks, creaks, gondola doors), venue music leaking from doors and
playing inside, crowd chatter, fire baskets, traffic engines with doppler (and honks), the police siren,
ravens / frozen-tree cracks / a distant dog at night, drunk filtering, the heartbeat, blackout tinnitus, the
hangover muffle, cash / glass / lift-pass beeps / fun jingles and the UI clicks and toast pops.

## Hooks (main.ts)

```ts
import { audio } from "./audio";
import { mountAudioSettings } from "./ui/audioSettings";
mountAudioSettings();                                   // speaker button + sliders, N = mute
audio.update(dt, state, camera, world, { playing, paused, menu: menu.isOpen, map: map.isOpen, help: help.isOpen, npcs });
```

The AudioContext is created / resumed on the first click or key press (the title-screen click). Nothing is
heard until `playing` is true, so the title screen and the intro (which has its own audio) stay clean.

## Event API (for other modules)

```ts
import { audio } from "../audio";
audio.play(name, pos?, opts?);   // returns false if skipped (unknown name, voice cap, audio not started)
```

- `pos`: world position `{ x, y, z }` → spatialised (listener = camera). Omit / `null` for non-positional.
- `opts`: `{ gain?: number; pitch?: number; variant?: number; delay?: seconds; bus?: "sfx" | "amb" | "ui" | "music"; ref?: metres (full-volume distance, default 5); reverb?: 0..1 }`
- The `"ui"` bus bypasses the drunk filter.

| name | what | variants |
| --- | --- | --- |
| `punch`, `thump` | fist / body impact | |
| `door` | latch + door shutting | `variant: 1` adds a shop bell |
| `horn` | car horn | `0` car, `1` short toot, `2` deep (bus / truck) |
| `engine` | engine start + rev | |
| `brake` | tyre / brake screech | |
| `cash` | "ka-ching" | |
| `glass`, `gulp` | glasses clinking, a swallow | |
| `steal` | sneaky zip + pizzicato | |
| `beep` | lift-pass reader | `1` = error buzz |
| `click`, `open`, `close` | UI | |
| `toast` | notification pop | `0` info, `1` good, `2` bad, `3` drunk |
| `jingle` | level-up / milestone | |
| `whoosh`, `land`, `tumble`, `clatter`, `groan`, `scrape`, `pole` | player body / skis | |
| `step` | footstep | `0` squeaky cold road, `1` deep snow, `2` wood floor, `3` piste |
| `breath` | breath | `0` in, `1` out |
| `clack`, `clunk`, `creak`, `gondolaDoor` | lifts | |
| `raven`, `dogHowl`, `treeCrack`, `fireCrackle` | nature | |
| `hiss`, `splash` | sauna löyly, ice hole | |
| `laugh`, `kippis`, `cheer`, `snore` | voices (formant synthesis) | |
| `heartbeat` | lub-dub | |

Examples: `audio.play("horn", { x, y, z }, { variant: 2 })`, `audio.play("cash", null, { bus: "ui" })`,
`audio.play("steal", null, { delay: 0.2 })`.

Settings: `audio.getSettings()`, `audio.setSettings({ master, music, sfx, ambience, muted })` (0..1, saved in
localStorage `levisim.audio.v1`), `audio.toggleMute()`, `audio.onSettings(fn)`.

## Budget

At most 24 transient one-shot sources at once (`Engine.maxVoices`; extra one-shots are dropped), plus about 16
persistent looping sources (shared noise, 2 music emitters, 3 vehicle engines, siren, tinnitus, LFOs). Music
loops and the crowd babble are pre-rendered once into looping buffers with an OfflineAudioContext when the
context is created. `audio.update` costs about 15 µs per frame and creates no nodes per frame.

## Reading other systems (read-only)

Traffic, honks, the police van and nearby pedestrians are read from the NPC system's internals
(`npcs.vehicles.list / groomers / police`, `npcs.ctx.bodies`). If those change shape the sounds simply stop.
A small public accessor on NpcSystem would be cleaner.

## Debug

With `?debug`: `window.__leviAudio` (`.rms()` master output level, `.voices`, `.updateMs`, `.state`).
`src/audio/offline.ts` renders scenarios to WAV through the same code (dev only, not bundled):
`(await import("/src/audio/offline.ts")).renderScenario("ski_fast", __levi.world, __levi.state)` returns a base64 WAV.
