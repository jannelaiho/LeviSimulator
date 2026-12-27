# Features

A feature is added in its own folder and registers itself. `main.ts` does not import it, construct it, or
call it every frame.

## Adding a feature

Create `src/<folder>/<name>.late.feature.ts`, or plain `<name>.feature.ts` (for example `src/player/bear.feature.ts`) when it cannot load after the title (see below). A feature only one place has goes in `places/<id>/content/<name>.feature.ts` instead; the registry globs only the chosen pack's folder. Every file matching
`src/**/*.feature.ts` is found by `registry.ts` (or `late.ts`, see below) through Vite's `import.meta.glob`; there is no list to edit.
A simplified sketch (the real bear has no flag and no frame hook):

```ts
import { defineFeature } from "../features/context";
import { BEAR_ENABLED } from "../flags";
import { BearGlue } from "./bearGlue";

declare module "../features/context" {
  interface Handles {
    bear: BearGlue; // what mount() returns is published under the feature id, typed by this line
  }
}

export default defineFeature("bear", BEAR_ENABLED && {
  after: ["wheels", "brawl", "police"],
  mount(ctx) {
    const wheels = ctx.get("wheels");
    const bear = new BearGlue({ npcs: ctx.npcs, drive: ctx.drive, getState: ctx.state, emote: () => wheels.emote });
    ctx.onFrame("afterNpcs", (f) => bear.update(f.paused ? 0 : f.dt));
    ctx.debug("bear", bear); // window.__levi.bear
    return bear;
  },
});
```

The real files are the best examples: `src/player/bear.feature.ts` (publishes a handle), `src/fx/banks.feature.ts`
(frame hooks ordered with `after`), `src/player/ice.feature.ts` (prompt override), `src/things/things.feature.ts`
(a flag that is off, menus) and `src/voice/voice.feature.ts` (a lazily loaded chunk).

- **`ctx` (`AppContext` in `context.ts`)** carries the shared services: renderer, scene, camera, world, HUD,
  controls, avatar, NPCs, camera rig, vehicles, the command queue, `state()`, `push()`, `toast()` and the menus
  (`ctx.ui`). Other systems are published by name: `ctx.get("net")`, `ctx.get("interiors")`, … are typed by
  the `Handles` interface. Use `ctx.get()` at mount time for names you list in `after`, and `ctx.maybe()` for
  something you only read later and that may not exist yet.
- **`after`** lists what must exist before `mount()` runs: feature ids, or names `main.ts` publishes with
  `host.provide()`. Use it for real dependencies and for order that matters: hook chains (a feature that wraps
  `net.onWelcome` after another), and E / Q actions of equal priority, which tie in registration order. A
  feature that is switched off counts as done. A cycle or a name nobody provides stops the game at startup
  with the names involved, and `tests/features-unit.mjs` checks every feature file for it.
- **Every feature file is started by `tests/featurestart-unit.mjs`** in both looks, on stand-ins: the title screen, on foot, inside,
  driving, and with nothing happening. A new file is included by itself. It fails when a feature throws, or logs an error it caught,
  at the start, in its hooks and timers, in the label of an E / Q / C action, or in running one that is on offer there (most are not).
  It does not check that the feature does the right thing.
- **Flags.** Import the flag from `src/flags.ts` and pass `FLAG && { … }`. With the flag a constant `false`
  the whole spec, and the modules only it imports, are left out of the production build. A `VITE_FLAGS`
  override build (see `src/flags.ts`) turns the feature on with no other change. Load a heavy feature after the title (see below).

## Loading a feature after the title

Name the file `<name>.late.feature.ts` and its code leaves the download that the title screen waits for. Nothing else changes: all
late features come as one script (`late.ts`), asked for as soon as the title shows, and are mounted together when it arrives.
**No trip starts before that** (`waitForRest` in `src/boot/trip.ts`), so a late feature is there before the first key, message or
save of a trip. A failed download is asked for again; when that cannot help (a release took the file away) the page opens again
and goes on with the same start.

This is the way for every feature the title screen does not need. A feature may be late when:

- no feature that loads at once names it in `after`, or reads it with `ctx.get()`, and nothing in `boot/` needs it before a trip
  (`ctx.maybe()` that copes with `undefined` is fine). Move the features that wait for it with it;
- it does nothing on the title screen: no `profiles.carry` (a save can arrive from another device there), no `onWorldLive`, nothing
  seen behind the title or in the arrival film;
- what it registers keeps its place by itself (next section), or does not depend on start order.

What code that loads at once imports from the folder stays at once: import types only (`import type`), or keep shared rules in small
files of their own. The build stops when such code imports a late feature file, and `tests/features-unit.mjs` checks `after`,
`carry` and `onWorldLive`. `npm run test:pr` counts "before the title: download", which should fall (`tests/weight-limits.json`:
lower the limit with it).

## A late feature keeps its place in the start order

A late feature mounts after all others, but the host gives it the place it would have had at the start: between the two features
it would have mounted between, by its file name (without `.late`) and its `after`. What it registers **during `mount()`** is sorted
in at that place, so on equal terms nothing changes when a file is renamed to `.late.feature.ts`:

- frame and step hooks, prompt notes, prompt overrides and piste names (`host.ts`);
- E / Q / C actions of equal priority (`registerAction`);
- the wheels' `emoteExtras` and `equipExtras`, the quest panel's `sections`, the records app's `extras` and the counters' rows (`placedList`);
- the functions that features wrap: `avatar.emote`, `avatar.toss`, `net.emoteBits`, `net.mountBits`, `net.onWelcome` and
  `net.onRename` (`Layered`). A wrapper's saved previous value reaches a feature that arrives later under it.

`tests/lateorder-unit.mjs` mounts every feature both ways and compares all of these. Anything else that is chosen by order (a new
shared list that features push to, another wrapped function) is not kept until it uses `placedList` or `Layered` from `place.ts`
and is added to that test. What a feature registers long after its mount (in a timer, after a download) goes last either way.

`tests/latechecked-unit.mjs` names what is left to look at in a late feature: a shared list or wrapped function whose order is not
kept and that another feature uses too, people or ground shapes that can be seen behind the title, and a frame hook that never asks
`playing` (a webcam opened at the title shows what it draws). Look at each, then write why it is fine in `late-checked.json` beside
the feature file: `{ "featureId": { "npcs.extras.push()": "a stand-in that is hidden until a trip plays" } }`. Before moving a
feature, `node tests/latechecked-unit.mjs kokko trulli` (from `game/`) prints what the test will ask. It does not see everything; among
what it misses are meshes that `mount()` adds to the scene, hooks set through an imported module (except the groomed ground), a
wrapped function inside an object or set with `??=`, a frame hook that asks `playing` only for part of what it does and draws
at the title all the same, and what is done only later, in a trip.

## Hooks

| Hook | Use it for |
|---|---|
| `mount(ctx)` | Build the feature, register actions, scene objects and hooks. Return a value to publish it. |
| `ctx.onFrame(phase, fn, { after })` | Per-frame work. `phase` (`FramePhase` in `context.ts`) is the point in the frame where `fn` runs; `after` orders it behind other features' hooks in the same phase. `fn` gets one `FrameInfo` object reused every frame: do not keep it, and do not allocate in `fn`. |
| `ctx.onTick(phase, fn)` | Work on each fixed simulation step: `"steer"` runs right after the controls are sampled into the step input, `"beforeStep"` before `step()` (for features that change the input or state), `"preStep"` and `"stepped"` right before and right after `step()` itself (observers only: the replay recorder), `"afterStep"` after it and the systems main.ts ticks. |
| `ctx.onPromptOverride(fn)` | Replace the whole prompt line while `fn` returns text, and hide what E does: danger, cutscenes and minigames only. |
| `ctx.onPromptNote(fn)` | A passing message in the prompt line: an action in reach stays beside it. |
| `ctx.onPisteName(fn)` | The trail name on the HUD when the player is on no downhill piste. |
| `ctx.onWorldLive(fn)` | While `fn` returns true off-trip (the title screen), the NPCs keep moving. |
| `ctx.debug(name, value)` / `ctx.debugGlobal("__leviX", value)` | Debug handles for tests, published only in dev builds and with `?debug`. |
| `ctx.onDispose(fn)` | Undo listeners and scene objects. The game does not tear down today; tests can. |

A hook that throws while playing is logged once and turned off; the frame goes on.

## Systems still built in main.ts

Most systems are still constructed in `main.ts`. It publishes each one with `host.provide(name, value)` as
soon as it exists, and the features waiting for that name mount at that moment, so both styles run side by
side. When `main.ts` code needs a feature to have mounted first (it chains a hook after it), it says so with
`host.require("id")`, which fails at startup if the order is broken. Moving a system out of `main.ts` means
deleting its block, its loop call and its `provide`, and writing its feature file with the same id.

`window.__leviFeatures` (debug builds) lists the mount order with `=name` where `main.ts` published a system.
