# Coding conventions

How code in this repository is written. It covers the decisions a formatter or linter cannot make; layout and
syntax are left to [Biome](https://biomejs.dev), configured in `game/biome.json`: run `npm run format` and
`npm run lint` in `game/`, and `npm run check` checks both without writing as the local PR gate does. For how
work flows (branches, pull requests, checks), see
[CONTRIBUTING.md](CONTRIBUTING.md) and [CLAUDE.md](CLAUDE.md).

When existing code breaks a convention here, follow the convention in new code and fix the old code when you
are already changing it. Do not mix a clean-up into an unrelated pull request.

## Where things go

| Kind of code | Lives in | Rule |
|---|---|---|
| Game state and rules | `game/src/sim` | Plain serialisable data, advanced on the fixed `TICK` by commands. No three.js, no DOM, no `Date.now()`, no `Math.random()` without the sim's seeded source. It must run in Node |
| What the player sees and presses | `game/src/player`, `ui`, `render`, `fx`, `world`, `npc`, … | Reads sim state; changes it only by pushing a command |
| A feature's wiring | the feature's own folder | A feature is added in its own folder as a `*.feature.ts` file and registers itself (see `game/src/features/README.md`). `main.ts` is not where features are wired up |
| Messages between players | `game/src/net/protocol.ts`, checked in `game/worker/room.ts` | See "The wire protocol" |
| Server | `game/worker` | Imports nothing from the client except modules written to be shared, which import nothing from three.js or the DOM |
| Generated data | `game/public/world` | Written by `tools/`, never by hand |

- **A rule the server enforces is written once** in a module both sides import (`net/protocol.ts`,
  `voice/proto.ts`, `worker/chatKeep.ts`), so the client and the server cannot disagree, and it gets a unit test.
- **Pure logic is separated from its glue.** Decisions (who the police can see, which voice peers to keep,
  which key a wheel slot gets) go in a function with no side effects that a unit test can call. The class
  that touches the scene, the HUD or the network calls it.

## TypeScript

- `strict` stays on. Do not add `any`, `@ts-ignore` or `@ts-expect-error`.
- **`as unknown as` is a last resort.** It is acceptable at a real boundary the types cannot describe: parsed
  JSON, a `window` debug handle, a third-party object. It is not acceptable for reaching a private field of
  another module or for skipping a type you could write. If another module needs something, export it with a type.
  Lint rejects a new one (`game/lint/no-unknown-cast.grit`); the files that already had one are listed in
  `game/biome.json` and only warn. A real boundary gets a `// biome-ignore lint/plugin/no-unknown-cast: <why>`.
- Validate at the boundary and trust inside. Anything from the network, storage or a URL is checked once
  where it enters, into a typed value; code past that point does not re-check.
- Prefer a union of string literals or a discriminated union to booleans that only make sense in combination.
- Numbers that mean something get a named constant with its unit in the name or a comment: `SILENT_MS`,
  `VIEW_BASE` (metres). Tunable values sit together at the top of their module.
- Angles are radians, distances metres, speeds metres per second, sim time seconds, wall-clock time
  milliseconds. Say so in the name when a value is anything else.

## Performance

The game runs on phones. Code that runs every frame or every tick is held to a stricter standard.

- **No allocation in a hot path.** No object or array literals, closures, `new THREE.Vector3()`, `map`/`filter`
  or string building per frame. Reuse module-level scratch objects (named with a leading underscore: `_v`,
  `_q`) and preallocated buffers.
- Do expensive checks on a timer, not every frame, and bound them: a few times a second, with a cap on how
  many things are examined.
- Draw many similar things as instances or one merged mesh, never one mesh each. Say what a visual change
  costs on the low graphics tier.
- Dispose of what you create: geometries, materials, textures, listeners, timers.

## The wire protocol

- Old clients stay connected for minutes after a deploy, and a new client can meet the old server. Every
  change must work in both directions.
- Add, never change: a new optional trailing field, a new capability bit announced in the hello, a new
  message type that old peers ignore. Never renumber, reuse or reinterpret.
- The server validates every field of every message, rate-limits it, and never relays a value it did not
  check. A client is never trusted about another player.
- Each change comes with a unit test covering old-with-new and new-with-old.

## Features and flags

- An unfinished feature is behind a flag that is off by default, and with the flag off none of its code
  runs and none of its data loads.
- A feature with its flag off costs players nothing: it is not in the production build.
- One feature never flips another feature's flag.
- A flag is temporary. Once its feature has been live switched on for a day with no reason to turn it off, the
  flag is deleted with its off-path code, its test patches and its `// flag:` header lines in the E2E scripts (the `switch-on` skill
  files that follow-up). `game/src/flags.ts` lists only features that are unfinished or still a kill switch.

## Comments

- **Do not add a comment unless it is absolutely necessary.** Prefer a better name or a smaller function. When one is needed, it says **why**: the constraint, the bug it prevents, the unit, the non-obvious order. It does not
  restate the code, and it does not record history or authorship; git does that.
- **A lint suppression says why.** `// biome-ignore <rule>: <reason>` on the line above, never a bare one. A
  rule that fights a pattern this code uses on purpose is turned off in `game/biome.json`, not suppressed line by line.
- **No feature tags.** Older code marks lines with tags such as `(loot)` or `(policefix)`. Do not add new
  ones, and remove them from lines you rewrite.
- A comment sits on the line above the code, not at the end of a long line. One idea per comment.

## Naming and layout

- Files are `camelCase.ts`, named for what they hold. Classes are `PascalCase`, functions and variables
  `camelCase`, module-level constants `UPPER_SNAKE`.
- Names are for the reader who has never seen the feature: `lastKnownPosition`, not `lkp`, outside a small scope.
- Keep lines readable without scrolling sideways. A call with a long bag of options goes one option per line.
- Player-visible text is plain, short English, with Finnish for flavour where the place would use it. Keys are
  shown through the existing key-cap style, never typed into a sentence.
- Persistent keys in browser storage start with `levisim.` and are read through a function that tolerates
  storage being blocked.

## Errors

- Fail loudly while starting up and in tests; fail soft while a player is playing. One broken feature must
  not stop the frame loop: catch at the feature's boundary, log once, and carry on without it. The feature
  host already does this for every frame and tick hook a `*.feature.ts` registers.
- Never swallow an error silently. An empty `catch` carries a comment saying why nothing needs doing.
- No `console.log` left in shipped code. Warnings and errors are for things someone should act on.

## Tests

- **Unit tests** are `game/tests/<topic>-unit.mjs`, run by Node with no browser, print `PASS`/`FAIL` lines and
  end with `ALL OK` or `SOME FAILED` and the matching exit code. New pure logic gets one.
- **End-to-end tests** are in `game/tests/e2e/tests`. They wait on game state, never on a fixed delay, and pin
  what would otherwise vary: the seed, the time of day, the weather, the daily content, where characters stand.
- A test asserts what a player would notice, through the debug handles (`window.__levi…`). If a test needs a
  hook the game does not have, add a small one to the debug handle; do not reach into private fields.
- A test that fails for a reason unrelated to the change is reported, not retried until it passes, weakened
  or deleted.
