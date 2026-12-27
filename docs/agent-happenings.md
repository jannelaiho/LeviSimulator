# Adding a happening

> Maintainers' pipeline. Read before adding a surprise happening or encounter to the village day.

A happening is one entry of `dayPlan` (`game/src/events/schedule.ts`). The surprise kinds each live in their own
file in `game/src/events/kinds/`, so two threads adding kinds touch different files.

## Checklist

1. **Create `game/src/events/kinds/<kind>.ts`.** Copy a small one (`wedding.ts`, `drone.ts`). It declares the kind with
   `declare module "./registry" { interface RegisteredKinds { <kind>: true } }` and calls `registerKind({...})`:
   - `plan({ day, P, storm, add, rnd, has })`: push the happening with `add` when `rnd("<kind>") < odds`. `rnd(kind, salt)` is the
     per-day hash; `has("lost", ...)` is true when an earlier kind in the plan is already on the day.
   - `alert`: the phone pop-up and the encounter beacon (`at: true` points at the happening).
   - `destination: false` when it is not a place to go to, `inToday: false` to keep it off the Today card,
     `hideBeaconWhenDone: true` to drop the beacon once `doneEncounters` has it, `pos` for a moving happening.
2. **Add three things elsewhere;** the type check or a unit test fails without them:
   - `game/src/events/kinds/index.ts`: `import "./<kind>";`.
   - `game/src/events/kinds/hashes.ts`: the kind with the next free number, as the last line, so that two branches taking the
     same number conflict in git (give the later one the next number). It seeds the day's random draw, so never change or reuse one.
     The kinds' plans run in this order.
   - `SURPRISE_NEWS` in `game/src/radio/scripts.ts`: the two lines the radio reads, while it runs and once it is over. A kind the
     radio should not mention goes in `silent` in `game/tests/radionews-unit.mjs` instead.
3. **Put the behaviour in a feature,** `game/src/<folder>/<name>.late.feature.ts` (see `game/src/features/README.md`).
   It finds today's happening with `events.rules.active(time, "<kind>")`.
4. **Errand markers:** call `events.setErrand("<kind>", target)` and `events.setErrand("<kind>", null)`. Each owner has its own
   slot, so clearing yours never wipes another errand's marker.
5. **Errands that share the village main road** (lost, stranded, flight, wedding) must not land on the same day:
   guard with `has(...)` in `plan`, and extend the clash checks in `barwalk-unit.mjs`.
6. **Timers in real seconds** (`realSecs` in `huskyrun/sim.ts` converts a happening's game minutes).
7. **Shared between players:** name the happening in a message with `seedDay(h)`, never `seedT(h)`. Online, scheduled
   happenings start around minute 899,000,000 and `validQuest` cuts numbers at 10,000,000, so the receiver would drop
   the message. Refuse a cut number in the kind's own check (`validHusky`, `validTree`) and send a realistic start
   through `validQuest` in the unit test. Test with two players on a **scheduled** happening (`toScheduled(pages, "<kind>")` in
   `game/tests/e2e/helpers/scheduled.mjs` moves the clocks there): a debug `force()` one has a small start time and hides the fault.
8. **Unit test** the rules in `game/tests/<name>-unit.mjs`; E2E is not needed.

Core scheduled kinds (torch, fireworks, bus, ...) still live in `schedule.ts`. Do not add one there: slots 0 to 18 are taken and a
new kind belongs in `kinds/` with the next free number.

Two errands can show markers at once; give each a distinct owner key.
