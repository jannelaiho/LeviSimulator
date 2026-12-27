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
- The `"ui"` bus bypasses the drunk filter. `Engine.stage` does too and follows the Music slider (karaoke).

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
| `whistle` | a referee's whistle | |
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
| `applause`, `cutlery` | a room clapping, fork on a plate | |
| `flush`, `deskBell`, `knock`, `ding`, `scratch` | interiors (toilet, reception bell, cubicle door, lift, DJ scratch) | |
| `droneHum`, `ufoHum` | a drone show overhead, a UFO; overlap them with a `Repeat` for a steady hum | |
| `crank`, `zap`, `saw` | a starter motor that will not catch, electric sparks, one stroke of a hand saw | |
| `hoho`, `hail`, `sob` | Santa's laugh, a shout for help from far off, crying | `hoho` 1 = the voice cracks |
| `splat` | a cake hitting the ground | |
| `toot` | what pea soup does to a skier | `0` plain, `1` long, `2` short |
| `dogTeam`, `pant` | sled runners and paws at a run (takes `opts.speed`), dogs out of breath | |
| `cannonHum`, `cannonKnock` | a snow cannon running well (overlap with a `Repeat`), and one with ice in its fan | |
| `hoof`, `snort` | a reindeer's step in snow with its tendon click, a reindeer blowing | |
| `bandNote` | one note of the street band (`places/levi/content/streetlife`), from the instrument bank; `opts.pitch` is the rate, `opts.speed` the seconds | `0` tuba, `1` accordion, `2` clarinet |
| `fizz` | half a second of a burning sparkler, outside the 24 voices; `season/sparklerCrowd.ts` strings them together for the two nearest | |
| `sledDistant` | a snowmobile far away on the fell (positional, use a large `ref`) | |

`step` also takes `opts.speed` (m/s): slow steps roll heel-to-toe and crunch longer, running steps are sharper.

`audio.playOutdoors(name, x, y, z, opts?)` is `play` for things out in the world: it does nothing while the player is
indoors or out of earshot (30 times `ref`), so it can be called without checking either. Repeat a sound with
`Repeat` (`repeat.ts`), which picks a new gap each time and stands still while `dt` is 0. A moving engine that is not
traffic adds one object to `audio.motors` and updates it in place (`type` as in traffic, or `ROTOR`).

`opts.outside` marks a placed sound that is out in the open and should still be heard indoors, such as the fireworks:
while the player is in a room it goes through one shared low-pass and a lower gain (the wall) and gets no room echo.
`audio.roomMusicDown` (1 is the room's own level) turns down the music of the room the player is in; the season sets it
over a New Year's midnight (`roomMusicAt`, `season/newYear.ts`), so that the bangs are heard under it.
It works for a placed sound on the ambience bus only (`bus: "amb"` and a position); any other is played as usual. In a
room the camera is not in the world, so such a sound is placed as heard from the player's spot at the door.
`opts.share` caps how many voices all sounds given a share hold together, so that a crowd of them (a firework finale)
leaves room for the player's own sounds.

Examples: `audio.play("horn", { x, y, z }, { variant: 2 })`, `audio.play("cash", null, { bus: "ui" })`,
`audio.play("steal", null, { delay: 0.2 })`.

Levels: `node tests/soundlevels-unit.mjs --table` (from `game/`) prints the loudness of every effect at gain 1. Keep a
new one near its kind: menu sounds -42 to -29 dB, steps and other small things about -38, voices and animals -36 to -25,
knocks and crashes -28 to -18, horns, shots and engines -20 to -14. Below -39 it is lost even on a quiet road. An
effect that claims most of the 24 voices (the second argument of `def`) is dropped whenever anything else sounds.

What a feature sounds like in a played game: in a step of `tools/run-e2e.sh --players 1 --steps DIR` call
`await lib.recordSounds(A)`, play the feature, then `await lib.saveSounds(A, "/tmp/feature.json")`. For a sound heard
indoors do all of it in one step, or give the later steps `export const keep = true`: a steps run puts the player outdoors
before any other step, and the save then warns that the player left the room. It notes every
`audio.play` the game makes, with where the listener was and whether the voice limit let it sound. Then
`sh tests/e2e/gate.sh node tests/e2e/sound-replay.mjs /tmp/feature.json` (from `game/`, after the players' run has
ended; about a fifth of the recorded time) plays those calls through this code in an offline scene at the recorded place
and hour, and prints the loudness of the whole and of every 10 seconds (`--window`, the last one may be shorter), the same as a phone speaker plays it (nothing under 400 Hz: a bass sound can vanish there), and
the sounds the 24 voices refused. `--scene square|quiet|bar|club|cafe|hotel|restaurant` and `--hour 23.9` put the
listener elsewhere, `--only sfx,ambience,music` renders one slider at a time, `--wav FILE` saves it to listen to. The
file is plain JSON (`{ seconds, events: [{ at, name, rel, opts }] }`, `rel` in metres from the listener), so a sound
that is not built yet can be tried by writing one by hand and naming a scene. The scene gives
only what loops (street, crowd talk, music): every single sound comes from the file, the recorded steps, laughs and
glasses too, so nothing is heard twice. It has no traffic or weather, and times are the recording machine's wall time.

A quiet sound in a loud room (a bang through a bar's wall under its music) cannot be read from that render. `--events-only`
renders the recorded sounds alone, in the same scene (the room, its echo, the wall) with the scene's loops and music
silent, then the room without them, and prints the sounds' loudest 0.4 s over the room's mean in each octave from 125 Hz
to 8 kHz, and the clearest octave, also for a phone speaker (500 Hz and up). As a rule of thumb a sound that is above
the room in some octave is heard, one more than 10 dB under it in every octave is not, and between the two only
listening tells. The sounds alone miss the limiter's share of a loud room. A sound from outside that was recorded
indoors is placed from where the player went in, as the game places it. `--room-music 0.25` plays the room's music at that
share of its own level, as `audio.roomMusicDown` does in the game (a bar over New Year's midnight).

Settings: `audio.getSettings()`, `audio.setSettings({ master, music, sfx, ambience, muted })` (0..1, saved in
localStorage `levisim.audio.v1`), `audio.toggleMute()`, `audio.onSettings(fn)`.

## Music (procedural songs)

`songs.ts` generates original songs per genre: seeded key, tempo, progression, melody motif, instruments, pattern
variation and an intro / verse / chorus / break|solo / outro arrangement (2–4 min). `bank.ts` synthesises the
instrument samples (drums, Karplus-Strong guitars / basses, wavetable accordion, organ, strings, brass...) once
per context; `SongPlayer` schedules one bar at a time just ahead of the audio clock. `playlist.ts` maps venue
styles (`sim/venueStyle.ts`) to genre palettes and schedules each venue's 8-song playlist on the wall clock, so
the song you hear outside continues when you walk in, and every player hears the same song.

| venue style | genres |
| --- | --- |
| apres | schlager, humppa, polka, eurodance |
| pub | rock pub, boogie, polka, "Lapland metal" |
| karaoke | karaoke backing tracks (with the last-chorus key change), schlager, tango |
| club | eurodance, techno, house (a club with "après" in its name adds schlager / humppa) |
| arena | house music: schlager, rock, boogie; 21–01 the live band (places/levi/content/interiors/band.ts setlist, synced) |
| lappish / seafood | tango, polka, jazz / lounge, jazz, tango |
| asian (fusion) | reggae, latin, lounge |
| fastfood | pop backing, eurodance, reggae, rock |
| cafe / hotel | jazz, lounge (+ muzak in hotels) |
| kiosk / shop / rental | muzak (+ radio schlager / rock) |

(congamusic) Conga lines play their own tune (`congaMusic.ts`, genre `jenkka`: letkajenkka-style accordion / tuba /
snare at the conga beat, 132 bpm): one looping song per line, seeded from the line id and phase-locked to the shared
conga clock (`player/emotes.ts` `congaClock`, the server clock online), positional at the line's head, at most 2
lines audible, fading in / out; indoors it ducks the venue music. `player/conga.ts` feeds `audio.congaLines()`;
debug `__leviAudio.congaInfo`.

**Radio Poronkusema 87.6** (`src/radio`): one parody station whose programme is a
pure function of the shared clock (`congaClock`, the server clock online) and the real date (Christmas songs in
December): 15-minute blocks of ident + news, then songs (a 20-record library over 9 genres incl. the radio-only
`ambient`, `joulu`, `iskelma`, sung by a formant singer through `SongPlayer.melHook`) between presenter links,
adverts and specials. Speech is a synthesised mumble (`radio/voice.ts`) with radio-styled subtitles written from
the listener's game state (`radio/scripts.ts`, `radio/world.ts`). One feed (`radio/feed.ts`) taps into speakers:
cars with a cab (K: low / loud / off), radio venues (`GameAudio.radio.takesVenue()` replaces their house playlist by
day; jukebox / DJ / band overrides win; conga ducks it), lift huts, other players' cars (muffled). Nothing is
synthesised while no speaker is audible. Offline render: `(await import("/src/radio/offline.ts")).renderProgramme(sec, 300)`;
debug `__leviRadio` (`.info`, `.nowOnAir`, `.seek(kind)`).

Live band songs get a stick count-in, drum fills, humanised timing, crash cymbals and a big ending; the crowd
cheers between songs. Party venues (après, karaoke, pub) applaud after songs. Outside, music is low-passed
through the walls (only the thump gets out far away) and opens up at the door; inside, a room reverb matching
the venue size (`Engine.setSpace`). Interiors' jukebox / DJ / cabin stereo / band call
`audio.setInteriorMusic(style, vol)` via `interiors/audio.ts`; `audio.musicBeat()` / `musicBar()` drive lights.

Mix: per-genre trims + a gentle glue compressor per player, then the master limiter and a soft clipper that caps
the output at about -1.1 dBFS. Music / sfx / ambience sliders scale the buses as before.

## Budget

At most 24 transient one-shot sources at once (`Engine.maxVoices`; extra one-shots are dropped), plus about 16
persistent looping sources (shared noise, 3 vehicle engines, siren, tinnitus, LFOs). Music: at most 2 song
players (one inside, or the two nearest venues outside), each capped at 56 simultaneous note sources; a note is
one buffer source (+ one gain for pitched notes), disconnected when it ends. The crowd babble is pre-rendered
once with an OfflineAudioContext; the ~45 instrument samples (~4 MB) are synthesised lazily / a few per second.

A silent branch costs as much as a loud one: browsers work out every sample behind a gain of 0. So every looping sound
goes through a `Fader` (`engine.ts`), which unplugs the branch once it has faded and plugs it in when it sounds again.
Call its `set` every frame. While the sound is off the loops and the reverb are unplugged too; music and radio notes are
not, because an unplugged note has no end and would sound when it is plugged in again.

## Reading other systems (read-only)

Traffic, honks, the police van and nearby pedestrians are read from the NPC system's internals
(`npcs.vehicles.list / groomers / police`, `npcs.ctx.bodies`). If those change shape the sounds simply stop.
A small public accessor on NpcSystem would be cleaner.

## Debug

With `?debug`: `window.__leviAudio` (`.rms()` master output level, `.voices`, `.updateMs`, `.state`,
`.nowPlaying` (slot / genre / title / bpm / key / position), `.musicSources` (live note sources, peak)).
`src/audio/offline.ts` renders scenarios to WAV through the same code (dev only, not bundled):
`(await import("/src/audio/offline.ts")).renderScenario("ski_fast", __levi.world, __levi.state)` returns a base64 WAV;
`renderSong("tango", seed, seconds, fromSec, live?)` renders one generated song (base64 WAV + its facts).
