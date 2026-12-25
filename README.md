# Levi Simulator

A comedic multiplayer browser game set in Levi, Finnish Lapland. Ski by day, visit après-ski as the polar
night arrives, and party after dark. Then wake up, maybe hungover, and do it all again.

The fell, slopes, lifts, roads and village of Sirkka are generated from open map data. The venues, brands,
characters, music and trouble are fictional.

**[Play Levi Simulator](https://levi-simulator.rotsi.workers.dev)**

## Highlights

- **Real terrain.** Ski, snowboard, carve, jump and ride the lifts of Levi across polar day, blue twilight and
  aurora-lit polar night. Mega jumps, trick grabs and slope shapes are in.
- **A changing village.** Walk, drive, take a taxi, visit fictional bars and nightclubs, watch the webcams and
  take part in daily events and encounters. A Yeti lurks in the forest.
- **Things to do.** Odd jobs and delivery runs for pay, shops and equipment, minigames, photo goals, the
  founding-tester fire gear gift, and Frostagram for posting photos.
- **A story.** *Local Legend*: quest-giver arcs with in-engine cutscenes, plus an arrival day, a daily Today
  card, a day recap and titles earned from your standing.
- **Your own place.** Rent or buy a cabin, decorate it and use its private rooms. Snowmen you build stay in the
  room after you leave, until they melt.
- **Multiplayer.** Players in one room share a world clock, events, chat, emotes, voice calls that show the other player's character, screen sharing and interactions.
  Race ghost runs, including your friends' ghosts.
- **Your character follows you.** Cloud save backs the character up under a short recovery code, so you can
  continue on another device.
- **Desktop and touch.** Play with a keyboard and mouse, a touchpad, a game controller, or touch controls on phones and tablets
  (reworked controls, wheel menus and a redesigned HUD and menus).

Open the game menu in the game to see the controls (**H** on desktop).

## Run locally

You need Node.js 26 LTS, as declared in [`.nvmrc`](.nvmrc). One script does the rest:

```sh
./start-local-env.sh
```

It checks Node, runs `npm ci` when dependencies are missing or stale, starts the Worker (`wrangler dev`, no
credentials needed) and the hot-reloading Vite client with an `/api` proxy, and prints the URL
(`http://localhost:5173`; multiplayer, rooms, scores and Frostagram work). Ctrl-C stops both.
`./start-local-env.sh --built` serves one frozen production build from the Worker alone on
`http://localhost:8787`; `--client-port`, `--worker-port` and `--no-install` are the other options.

## Development

The normal checks are:

```sh
cd game
npm run format
npm run check
npx tsc --noEmit -p .
npx tsc -p worker --noEmit
npm run build
npm run test:unit
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow and
[CONVENTIONS.md](CONVENTIONS.md) for code and test conventions. The Playwright suite and its local setup are
documented in [game/tests/e2e/README.md](game/tests/e2e/README.md).

Add `?debug` to the URL to expose development handles such as `window.__levi`, `window.__leviNet` and
`window.__leviQuests` in the browser console. Unfinished features sit behind an `…_ENABLED` constant in
`game/src/flags.ts`; try one with `?flags=<name>` on the dev server.

`npm run test:pr` (from `game/`) runs the full pre-pull-request check: format, lint, type-checks, build, unit
tests and the affected end-to-end tests. It takes about 10 minutes.

Agents and AI-assisted contributors: follow the agent section of [CONTRIBUTING.md](CONTRIBUTING.md#using-your-own-claude-code-or-another-agent)
for your role; [CLAUDE.md](CLAUDE.md) (also `AGENTS.md`) holds the repository's agent rules.

## How it is built

- **Client:** [three.js](https://threejs.org/), TypeScript and [Vite](https://vite.dev/). Why not Unity:
  [docs/rendering-engine.md](docs/rendering-engine.md).
- **Simulation:** plain, serialisable state advanced on a fixed tick through a command queue. Rendering reads
  the simulation and does not write it.
- **Server:** a [Cloudflare Worker](https://developers.cloudflare.com/workers/) with
  [Durable Objects](https://developers.cloudflare.com/durable-objects/). Rooms keep multiplayer state, while
  global objects back the feed and scores.
- **Audio:** procedural Web Audio for music and effects; the game does not require separate audio files.
- **World data:** a Python pipeline converts openly licensed source data into the committed terrain and
  feature files.

To build a game like this one in another place, including how AI agents build it, see
[docs/how-to-build.md](docs/how-to-build.md).

## Project layout

| Path | Purpose |
|---|---|
| `game/src/sim/` | Serialisable game state, commands and fixed-step simulation |
| `game/src/player/` | Avatar, controls, carrying, phone and emotes |
| `game/src/world/` | Terrain, slopes, lifts, buildings and forest |
| `game/src/npc/` | Pedestrians, skiers, animals and vehicles |
| `game/src/interiors/` | Bars, clubs, shops and their activities |
| `game/src/events/` | Daily world events |
| `game/src/quests/` | Solo and co-op quests |
| `game/src/minigames/` | Playable activities |
| `game/src/net/` | Multiplayer client, protocol and shared clock |
| `game/src/render/`, `game/src/fx/` | Renderer, quality tiers and effects |
| `game/src/audio/` | Procedural music and sound |
| `game/src/ui/` | HUD, menus, map and help |
| `game/src/features/` | Self-registering features and their services |
| `game/src/legend/`, `game/src/cutscene/` | Local Legend story arcs and the cutscene player |
| `game/src/cabins/`, `game/src/jobs/` | Player cabins, odd jobs and deliveries |
| `game/src/ghost/`, `game/src/photogoals/`, `game/src/yeti/` | Ghost races, photo goals, the Yeti |
| `places/` | Place packs: the data that describes a place (`places/levi`) |
| `docs/` | Rendering notes, agent code notes, testing and pull request rules, the build guide |
| `game/worker/` | Cloudflare Worker, Durable Objects and server routes |
| `game/public/world/` | Generated terrain and map data |
| `tools/` | Python world-data pipeline and repository tooling |
| `game/tests/` | Unit and end-to-end tests |

The entry point is `game/src/main.ts`. Client features register themselves through
`game/src/features/README.md` rather than adding construction and per-frame calls to the entry point.

## World data

The generated files in `game/public/world/` are committed. You do not need the Python pipeline or source
downloads to run the game or make gameplay changes.

Map maintainers can rebuild the committed output from the local `data/raw/` inputs:

```sh
cd tools
python3 -m venv .venv
.venv/bin/pip install numpy pillow pyproj tifffile imagecodecs certifi
.venv/bin/python build_world.py
```

`build_world.py` only reads the local source cache. It does not call an elevation or orthophoto API.
`data/raw/` is intentionally not committed; see [the tools directory](tools/) and the relevant fetch scripts
when authorized source data must be refreshed.

## Deployment

Production is a single Cloudflare Worker that also serves the static game on the Workers Free plan. Room, feed,
score and stats state live in Durable Objects (`game/worker/`).
Every commit on `main` that passes the checks and changes the game is published as a GitHub Release (`vMAJOR.MINOR.PATCH`) by
[.github/workflows/auto-release.yml](.github/workflows/auto-release.yml) and deployed by
[.github/workflows/deploy.yml](.github/workflows/deploy.yml);
[.github/workflows/rollback.yml](.github/workflows/rollback.yml) goes back a version. Pull requests run formatting, lint, type-checks,
build, unit tests and affected end-to-end tests locally before they are merged. Every commit on `main` is also
deployed to a preview at <https://main-levi-simulator.rotsi.workers.dev> by
[.github/workflows/preview.yml](.github/workflows/preview.yml); the preview has its own Durable Object data, separate
from production. Production deployment is owner-managed and
is not part of a normal contribution. The repository is public; contributions go through issues and pull
requests as described in [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and licences

The code is released under the [MIT License](LICENSE).

The map data keeps its own licence:

- Elevation model and orthophotos, modified for the game: ©
  [National Land Survey of Finland](https://www.maanmittauslaitos.fi/en) (Maanmittauslaitos),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Slopes, lifts, roads, buildings and other map features: ©
  [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). The OpenStreetMap-derived data in
  `game/public/world/features.json` is available under the ODbL.
- Fells on the horizon (`places/levi/skyline.json`): made from GMTED2010 elevation data courtesy of the U.S. Geological
  Survey, public domain.
- Live weather: [Weather data by Open-Meteo.com](https://open-meteo.com/),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted for the game.
- [three.js](https://github.com/mrdoob/three.js) is © three.js authors, MIT License.

The built game carries these notices in [`licences.txt`](game/public/licences.txt).

All bars, venues, brands, songs and characters in the game are fictional parodies. This is a fan project and
is not affiliated with or endorsed by Levi ski resort or any business in it.

The game portrays drinking and partying for laughs. Please do not treat it as advice.
