# How to build a multiplayer browser game set in a real place, with AI agents

December 2026 · Based on the Levi Simulator project.

## What this guide is

You can build a large multiplayer 3D browser game set in any real place, mostly with AI coding agents and on free hosting. The place comes from open elevation and map data, so you choose it with a few settings: a centre point, an area size and a map projection. This guide shows the whole recipe, and you can swap in your own town, mountain, island or city.

The worked example throughout is Levi Simulator, a comedic multiplayer game set in a ski resort village in Finnish Lapland. Its fell, pistes, lifts, roads and buildings come from open data; its bars, brands and characters are made-up parodies. Where the guide quotes a number or a file name, it comes from that project, and the section "Choose your place" says what to change for yours.

For scale: by December 2026 that client was about 196,000 lines of TypeScript and the server about 20,000, with 77 unit test files and about 65 browser tests. On a busy day the agent pipeline merged 45 pull requests and shipped four releases, with one person setting direction.

The guide has two halves:

- **The tech:** how the game is put together so it runs on phones, uses real terrain, and stays multiplayer-safe across deploys.
- **The process:** how a coordinator agent and many parallel agent threads build it, and the guard rails that keep `main` releasable.

Each part ends with what went wrong and what to copy.

## Choose your place

Put every place-specific setting in one config file that the map pipeline and the game both read. Changing the location is then a config edit and a rebuild, not a code change. (Levi Simulator keeps these in a small `area.py` plus constants in its build script; one file is the better pattern.)

```json
{
  "name": "Levi",
  "crs": "EPSG:3067",
  "centre": [409000, 7521000],
  "rawSize": 6400,
  "playSize": 5400,
  "heightGrid": 1025,
  "textureSize": 4096,
  "latitude": 67.8,
  "timezone": "Europe/Helsinki",
  "osm": ["piste:type", "aerialway", "building", "highway", "natural=water", "amenity", "tourism"],
  "attribution": ["Elevation and orthophoto: national mapping agency, CC BY 4.0", "Map data: OpenStreetMap contributors, ODbL"]
}
```

| Setting | What it controls | How to pick it |
| --- | --- | --- |
| `crs` | The metric map projection | A national grid if your country has one, otherwise the UTM zone of the place. One unit must be one metre |
| `centre` | Game origin (0, 0) in that projection | The middle of the action: the village square, the top lift, the harbour |
| `rawSize`, `playSize` (m) | Area downloaded, and area players can reach | 3 to 8 km across keeps phone memory sane. Download a margin around the playable area for the horizon |
| `heightGrid` | Height samples per side | 2^n + 1 (513, 1025, 2049). Aim for 4 to 6 m between samples; 1025 over 5.4 km is about 5.3 m |
| `textureSize` (px) | Ground texture painted from photos and features | 4096 is the safe maximum for phones |
| `latitude`, `timezone` | Sun position, day length, seasons | From the centre point. Far north or south gives polar day and night for free |
| `osm` | Which OpenStreetMap features to pull | Choose by theme (table below) |
| `attribution` | Credits shown in game and README | Copy each source's required wording |

With a projected grid, game coordinates are an offset from the centre. Levi uses `x = E − 409000` and `z = 7521000 − N` (east is +x, north is −z, as three.js expects). Write the formula into your agent rules; agents get axes wrong otherwise.

### Where the data comes from

| Need | Works anywhere | Better where available |
| --- | --- | --- |
| Elevation | Copernicus DEM GLO-30 (30 m) | National lidar elevation models at 1 to 2 m (Levi used Finland's 2 m model) |
| Ground photos | Sentinel-2 imagery (10 m) | National orthophotos at 0.5 to 2 m |
| Roads, buildings, paths, lifts, water | OpenStreetMap via the Overpass API | Local open data for building heights |

Check each source's licence before you start and plan the credit line. Some national services are rate-limited or need an API key: fetch once and keep the files.

### Pick features by theme

| Theme | OpenStreetMap tags worth pulling | Gameplay they enable |
| --- | --- | --- |
| Ski resort | `piste:type`, `aerialway`, `building`, `highway` | Skiing runs, lifts, apres-ski venues |
| Town or city | `highway`, `building`, `amenity`, `shop`, `railway`, `public_transport` | Driving, walking, shops, transit |
| Coast or island | `natural=coastline`, `natural=beach`, `harbour`, `man_made=pier` | Boats, swimming, fishing |
| Hiking or national park | `highway=path`, `tourism=viewpoint`, `natural=peak`, `waterway` | Trails, viewpoints, camping |

The rest of the guide is the same for any place: only the theme's features and the gameplay built on them change.

## Tech stack and architecture

Use plain web tech that an agent can install, build and test in a fresh container in minutes: three.js, TypeScript and Vite on the client, a Cloudflare Worker on the server, Python for the map pipeline.

| Layer | Choice | Why |
| --- | --- | --- |
| Rendering | three.js (WebGL 2) | Small download (about 150 kB gzipped), works on iPhone Safari, everything is code that reviews well in a PR |
| Language and build | TypeScript strict, Vite, Biome for format and lint | One `npm ci` and the agent can type-check, build and test |
| Game logic | Plain serialisable state on a fixed tick | Runs in Node for unit tests; no three.js or DOM inside |
| Server | Cloudflare Worker + Durable Objects | One room object per multiplayer room, free plan, serves the static game too |
| Audio | Procedural Web Audio | No audio files to license |
| World data | Python pipeline, committed output | The game never needs the raw downloads |

### Why not a game engine

The project investigated porting to Unity and stayed on three.js. A Unity web build owns the canvas and frame loop, so a switch means rewriting the client in C#. It adds a large WebAssembly heap on top of the phone memory problem, and its scene files merge badly. The deciding reason: cloud agents could not install or license the editor, while `npm` works everywhere. Pick an engine your agents can actually run headless.

### Rules that keep the code base agent-friendly

- **Simulation and rendering are separate.** `sim/` holds plain data advanced by a command queue on a fixed tick. Rendering reads it and never writes it. This makes logic unit-testable and keeps multiplayer state simple.
- **Features register themselves.** Each feature is a `*.feature.ts` file in its own folder, found automatically by a glob import. It gets shared services through a context object, declares what it must come after, and hooks into the frame loop. Nobody adds lines to `main.ts`, so parallel agents rarely conflict. The game has about 37 such features.
- **Shared files stay small.** A handful of files (`main.ts`, the network index, the protocol, the shared types, the screen manager) are touched by most work. Edits there are small and additive, never reformatting or reordering.
- **Feature flags.** Unfinished work sits behind an `…_ENABLED` constant in one `flags.ts`, off by default. Literal constants let the bundler drop the code completely, so players never download it. A build-time override (`VITE_FLAGS=name`) or `?flags=name` on the dev server turns one on for testing without editing the file. A commit that only flips its own flag turns it on once tests pass with it on; the merge gate keeps an earlier review across that commit.
- **Stable ids.** Venues, lifts, pistes, roads and spawn points have ids that saves and other players refer to. Append, never renumber.
- **Debug handles.** Dev builds and `?debug` expose `window.__levi` (state, commands, world, systems). Every E2E test drives the game through these, not by clicking pixels.
- **One place for controls.** Key bindings live in one registry with simple rules (E acts on the world, Q uses what is in your hand). Every key action also needs a touch route.
- **Coding conventions written down.** No allocation in per-frame code, comments say why, `strict` stays on, no `any`, validate at the boundary. Agents follow written rules well and guess unwritten ones badly.

## Real map and elevation data

Fetch the open data once, keep it out of git, and commit only the small game-ready files a pipeline makes from it. Contributors and agents then never need the raw data or the data provider's API.

1. **Fetch once.** Small scripts download the elevation model, ground photos and OpenStreetMap features for the config's area into an ignored `data/raw/` folder. Agents are then forbidden from calling rate-limited or keyed services again; rebuilding from `data/raw/` is fine.
2. **Build game data.** One script (Python with numpy, Pillow and pyproj) reads the config and writes: the height grid as 16-bit integers (1025 × 1025 is 2 MB), a ground texture painted from the photos and map features, a forest or land-cover mask, and a `features.json` of roads, paths, buildings and theme features with stable ids. A `meta.json` records the size, height range and attribution, and the game reads it at start-up.
3. **Commit the output, never edit it by hand.** To change the world, change the config or the script and rebuild.
4. **Ground height includes the roads.** One `heightAt(x, z)` function returns the drawn surface, including flattened road beds. Everything stands on it, with no extra offsets.
5. **Ids are stable.** Saves and other players refer to venues, routes and spawn points by id. Append new ones; never renumber.
6. **Credit the data in the game and README,** using the config's attribution lines.

Tips:

- Real places make a game feel alive, but keep businesses, brands and people fictional parodies. Street names, route numbers and place names are geography and fine.
- A reference photo is for shapes and colours only.
- OpenStreetMap coverage varies: check the area on the map first, and fill gaps with hand-placed data in a separate file the pipeline merges, never by editing the output.
- Generated world data is a big shared input. Any change to it should trigger broader tests (see Testing).

## Multiplayer on Cloudflare Workers

One Worker serves the static game and the API; Durable Objects hold state. It runs on the free plan.

- **One Durable Object per room.** Each player opens one WebSocket to `/api/ws?room=…`. The room keeps the roster, a shared world clock, chat history and events. A full room answers with the next room's name.
- **Global objects** for a photo feed, high scores and anonymous stats.
- **Hibernation API.** The room uses `acceptWebSocket` and an auto-response for `ping`, so idle rooms sleep and cost nothing.
- **Compact JSON messages.** Each message is an array whose first element is a one-letter tag, for example `["s", ...state]` for position at up to 15 per second, passed on at once in a small room, and batched at about 10 Hz with only changed players in a larger one (a pending timer keeps the server awake, which the free plan limits).
- **The server trusts nobody.** Every field of every message is validated and rate-limited in the room, and the server never relays a value it did not check. Rules both sides enforce live in a shared module that imports no DOM or three.js, with a unit test.
- **Voice** is relayed only, never recorded, and the microphone opens only when the player acts.

### Deploys must not break players

Old clients stay connected for minutes after a deploy, and a new client can meet the old server. So the protocol only grows:

- add a new optional trailing field, a new message type old peers ignore, or a capability bit announced in the hello;
- never renumber, reuse or reinterpret a field;
- every protocol change gets a unit test for old client with new server, and the reverse.

### Local development

`npm run dev` (Vite) gives hot reload for single-player. For multiplayer, build and run `wrangler dev`, which runs the Worker and Durable Objects locally. E2E tests run against that.

### Deploy a place as its own Worker

Each place is its own Worker with its own origin and Durable Objects, so rooms, the feed, scores, cloud saves and localStorage are separate per place with nothing to partition. The Worker name is `workerName` in `places/<id>/place.json` (Levi: `levi-simulator`).

1. Set `workerName` in the place's `place.json` (lower-case letters, digits, dashes).
2. Build the client: `PLACE=<id> npm run build` from `game/`.
3. Deploy: `PLACE=<id> npm run wrangler:place -- deploy`. It adds `--name` and the place data to the Worker; Cloudflare creates the Worker and its Durable Objects on the first deploy.

A new Worker starts with none of the production secrets (`STATS_KEY`, `MODERATION_KEY`, `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN`): set them per Worker with `npm run wrangler:place -- secret put <NAME>`, or `/stats`, its lists of photos and results to hide, and voice stay off. Make `MODERATION_KEY` long and random (`openssl rand -base64 24`) and different from `STATS_KEY`: it can change what players see.

Only a person deploys. Levi's release workflow runs plain `wrangler deploy` and is unchanged; `wrangler preview` has no place option and always holds Levi.

## Phones, memory and graphics tiers

On phones the limit is memory, not frame rate. iPhone Safari kills a page that uses too much and shows "A problem repeatedly occurred", which looks like a crash in whatever you touched last. Measure memory from day one.

### How to measure

Run Chromium with Playwright's iPhone device profile and `--enable-precise-memory-info --js-flags=--expose-gc`. Call `gc()`, then read `performance.memory.usedJSHeapSize` on the title screen. The DevTools protocol's `HeapProfiler.startSampling` shows which code allocated it.

### What worked

- **Free CPU-side geometry arrays once a mesh is built.** The mesh builder kept its number arrays after making the three.js geometry. Freeing them cut the title-screen heap from 1,417 MB to 783 MB.
- **Pack vertex attributes.** Normals as 8-bit and colours as 16-bit integers instead of 32-bit floats took it to 661 MB.
- **Build far-away detail later.** Props, yards, lamps and roadside detail are built when first needed, not at load. That saved about 90 MB at the title screen and two seconds of start time.
- **Merge and instance.** Draw many similar things as one merged mesh or instances, never one mesh each.

### What did not

- Dropping arrays after GPU upload saved only about 20 MB, because most chunks are never drawn on the title screen.
- Typed-array mesh builders and hand-inlined maths were slower than plain arrays and three.js's own methods. Profile before you optimise.
- A WebGPU renderer trial gave about the same frame time as WebGL on a laptop, took over twice as long to start, and needed every custom shader ported. WebGL 2 stays.

### Graphics tiers

Offer Low, Medium, High and Auto, saved per device. Treat Low as a real tier: every visual change states its cost there in triangles, draw calls and texture memory. Tests run on Low by default (`&lowgfx=1`) unless they judge looks.

### Frame-time rules

- No allocation in code that runs every frame: no object literals, closures, `new Vector3()`, `map` or string building. Reuse module-level scratch objects.
- Run expensive checks a few times a second on a timer, with a cap on how much they examine.
- Dispose of geometries, materials, textures and listeners you create.
- Characters only appear and disappear out of the camera's sight.

## Testing

Agents need fast, trustworthy checks they can run themselves in a cloud container with no GPU. Prove logic with unit tests; use browser tests for what only a real page shows; and run each tier once per stage.

| Tier | What | When |
| --- | --- | --- |
| T0 | Format, lint, both type-checks (client and Worker), build, unit tests | Every code change |
| T1 | Affected end-to-end tests plus a smoke set | Once per pull request, after review is clean |
| T2 | Affected tests since the last release, smoke set, then a live sanity check | Each release |
| T3 | The full end-to-end suite | Only when the owner asks |

### Unit tests

Plain Node scripts (`*-unit.mjs`) that import the simulation and pure functions. Put decisions (who can see whom, which key a slot gets) in side-effect-free functions so they are unit-testable. Run them in parallel, slowest first; the whole set takes about 30 seconds on 4 cores.

### End-to-end tests

- Playwright scripts start a frozen production build against `wrangler dev`, one browser per script, two or three game clients in one browser for multiplayer tests, WebKit with an iPhone profile for an iOS smoke test.
- They drive the game through the `window.__levi` debug handles: teleport, push commands, read state. They do not click pixels.
- **Pick tests by changed files.** Each test script lists the files it covers in a `// covers:` header line (and `covers.json` holds the shared rules). `npm run test:affected` prints the tests to run. Shared files get the smoke set plus a few fixed tests; harness or world-data changes answer FULL. A unit test fails when a mapped path is gone, so the map cannot rot.
- **Software WebGL is slow; draw less.** Cloud containers have no GPU, so Chromium renders on the CPU. Logic tests draw only the frames they screenshot. This cut the smoke set in a 4-core container from 44 minutes to about 6, and a whole pull request check to about 10 minutes.
- **One heavy browser run per machine.** Two suites at once ran a container out of memory. A machine-wide lock makes a second run wait.

### Known failures and flaky tests

- A `known-failures.txt` lists checks that fail on `main`, each with an open issue and a pattern over the failure text, optionally marked software-rendering only. The runner reports them as `known:` and does not fail the run. Without it, every agent re-runs `main` to prove a failure isn't theirs, which wastes 6 to 10 minutes each time.
- A test that fails in the pool is re-run once alone. Failed then passed means flaky: report it with the first run's log and file an issue. Never re-run a test to show it is stable, and never delete or weaken one to get green (a flaky test is the exception: it is deleted).
- Reviewers do not re-run tests; they read the recorded results in the pull request.

## Building it with AI agents

The owner talks to one coordinator agent in a project chat. The coordinator files issues and starts a separate cloud agent thread for each piece of work. Threads code, test, get an independent review and merge themselves. The owner decides direction, judges look and feel, and answers decision cards.

### The life of one change

1. **Issue first.** Every piece of work has a GitHub issue before it starts, even a chat request or a plan. A script (`create_issue.sh`) refuses to file one without a type (Bug, Feature, Task) and a priority, which it sets in the issue's Priority field. Assigning the issue moves it to In Progress on the project board through a workflow.
2. **One thread, one branch.** The thread branches from the latest `main`, in its own container or git worktree.
3. **Build behind a flag** if the feature is unfinished. Commits are atomic, `type: summary`, and type-check at every commit.
4. **T0, then a draft pull request** opened by a helper script that links the issue with `Closes #N` and fills the template: what changed in player words, what was run, screenshots, what was not verified, and release-note lines.
5. **Independent review, then T1.** A separate review agent, which did not write the code, reviews the exact head commit and posts findings on the lines plus a verdict. A blocking finding starts a short fix loop that re-runs only the affected tests, the reviewer checks only the delta, and the full T1 run happens once the review is clean.
6. **Merge by label.** The thread marks the PR ready and adds a `ready to merge` label. A GitHub workflow checks for a review on that head with "no blocking findings", a test-run record for the same patch (posted by the local test command) and a closing issue reference, then squash-merges it into `main` and deletes the branch. A rebase onto a newer `main` that replays cleanly keeps the review. Changes to workflows themselves are merged by the owner.
7. **Release by itself.** After a merge a workflow runs the checks on `main`; when they pass, it publishes that commit as a GitHub Release tagged `vX.Y.Z` with its notes and deploys it. A failure files an urgent issue, a deploy that fails twice also pauses releases, and one button goes back a version. Agents never deploy by hand on their own initiative. (Until 22 December 2026 the owner pressed publish.)
8. **Workflow notes.** Each thread ends its report with the friction it hit, and files an issue for each concrete improvement, so the process improves itself.

### The rules file (CLAUDE.md)

A root `CLAUDE.md` (also linked as `AGENTS.md` for other tools) is the agents' contract. Keep it short and concrete; put long procedures into skills that load only when needed (e2e, review, release, integrate, switch-on, look). Ours covers:

- the project map and the architecture rules that agents get wrong (coordinates, ground height, controls, protocol compatibility, stable ids, feature registration);
- a **Never do** list: no deploys by hand without an explicit go-ahead, no secrets read or printed, no calls to the paid or rate-limited data API, no real names for made-up things, only CC0 or own assets, no new costs, no voice recording, no history rewrites, no broad process kills;
- the workflow above, the test tiers, and what a pull request must say;
- house rules for the game: minimal HUD, realistic effects, touch as a first-class input, Low graphics as a real tier.

Back every important rule with a script or a check that enforces it. Agents follow scripts more reliably than prose, and a human contributor can run the same scripts.

### Talking to the owner

- **Decision cards, not questions in text.** When a choice is the owner's, the agent posts one card with two to four options, a recommended pick, and an "Other" option. It keeps working on the recommended option while waiting, unless the step can't be undone.
- **Concise replies that lead with the result**, with a link to every pull request opened.
- **Project memory.** Lasting facts (how to measure memory, test quirks in the cloud, commit identity) go into shared memory notes, so the next thread does not ask again.

### Models and cost

Use the strongest model for design, hard debugging and code review, and smaller, faster models for searches, lookups and mechanical edits. Hosting stays on free plans; Claude usage is the real budget, so cap retries and review rounds and ask the owner when they run out.

## Lessons learned and pitfalls

Once agents code fast, the bottleneck moves to noise in the pipeline: flaky tests, refused merges and memory crashes. Fix those first.

| Pitfall | What happened | What to do |
| --- | --- | --- |
| Failures on `main` | About 20 checks failed on `main` in the cloud; every thread re-ran `main` to prove it wasn't theirs | Keep a known-failures list with an issue each, and a failure budget to fix them within days |
| Parallel threads in the same files | Rebase conflicts and invalidated test runs | Self-registering features, small additive edits to shared files, rebase onto the latest `main` before testing |
| Two test runs on one machine | Browsers crashed out of memory | One machine-wide lock for heavy browser runs |
| Merge gate too strict | A clean rebase changed the patch context and the gate demanded a new review | Compare patches by content; keep the review when the patch replays cleanly |
| PRs without issues | Issues stayed open and the board drifted | The merge gate refuses a PR with no closing or related issue |
| AI attribution in commits | Default agent identity and trailers crept into history | A start-up hook sets the person's git identity; rules say strip AI trailers |
| Slow E2E on CPU rendering | 44 minutes for the smoke set | Draw only the frames you screenshot; run on Low graphics |
| Mystery phone crashes | iPhone reloads looked like UI bugs | They were memory. Measure the heap on a phone profile from the start |
| Optimising by guess | Typed-array builders were slower | Profile first; record what failed so nobody retries it |
| Agents can't reach some hosts | Live checks of the production site and engine downloads were blocked in the cloud | Choose tools agents can install, and say in the rules which checks need a person's machine |
| Real names | Real business names slipped into world data | A never-use-real-names rule and a review check; geography is fine, businesses are not |
| Board status from the cloud | The project-board CLI didn't work in cloud containers | Drive board status only by workflows (assign, PR linked, merged) |

More lessons:

- **Write the why into the rules.** An agent that knows why a rule exists applies it to cases the rule did not name.
- **Every reply ends with workflow notes.** Friction found once is cheap to fix; friction found by every thread is expensive.
- **A pull request is never a stopping point.** An open PR always has checks running, a review in progress, a fix underway, or a named blocker in its description.
- **Keep one person in the loop for taste.** Agents are good at the pipeline; how the game feels stays a human call. Start with releases a person publishes, and automate them once the checks on `main` have earned it.

## Starter checklist for your own game

- [ ] Pick a place and a theme; check OpenStreetMap coverage and the elevation source's licence; write the place config (projection, centre, sizes, latitude, features to pull, attribution).
- [ ] Fetch the raw data once into an ignored folder; write a pipeline that reads the config and commits small game-ready files.
- [ ] Set up three.js + TypeScript (strict) + Vite + a formatter and linter; one `npm ci` must be enough to build and test.
- [ ] Split simulation (plain data, fixed tick, commands) from rendering from day one.
- [ ] Add a self-registering feature system and a single `flags.ts` with build-time overrides.
- [ ] Expose debug handles on `window` in dev builds for tests.
- [ ] Put the server on a Cloudflare Worker with one Durable Object per room; validate every message; grow the protocol only by adding.
- [ ] Add graphics tiers including a real Low tier, and measure phone memory on the title screen.
- [ ] Write unit tests for logic and a small Playwright smoke set; add a test-to-file map and an affected-tests command.
- [ ] Add a known-failures list and a lock so only one heavy browser run uses a machine at a time.
- [ ] Write `CLAUDE.md`: project map, architecture rules, a Never-do list, the workflow, test tiers, PR contents. Move long procedures into skills.
- [ ] Add scripts for issue creation (type and priority required), opening PRs, posting reviews and merging, plus a label-driven merge workflow that checks for an independent review on the head commit.
- [ ] Require an issue for every piece of work and a closing reference on every PR.
- [ ] Start with deploys behind a human-published release; automate it later with checks on `main`, a pause and a way back. Never let an agent deploy on its own.
- [ ] End every agent task with workflow notes and file issues for the fixes.
