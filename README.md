# Levi Simulator

A comedic multiplayer browser game about a ski trip to Levi in Finnish Lapland. You ski by day, go to après-ski in the afternoon dark and party at night. Then you wake up, maybe hungover, and do it again.

The fell, the slopes, the lifts and the village of Sirkka are built from real open map data. Everything else is made up: the bars, the brands, the characters and the trouble you get into.

**Play it:** https://levi-simulator.rotsi.workers.dev

## What's in it

- **Skiing.** Ski the real Levi slopes and lifts: carving, jumps, slalom gates, off-piste and evening skiing under lights. Cross-country trails are in progress.
- **Nightlife.** Bars and nightclubs, each with its own music, crowd and door policy. There are drinking games, shot skis, karaoke, conga lines, live bands, and a coat check.
- **Getting around.** Walk, drive cars, ride snowmobiles or take a taxi. Police, bouncers and bar fights have opinions about how you behave.
- **Lapland.** Polar night with a few hours of blue twilight, aurora, frost-covered trees, reindeer on the road, the odd bear or moose, and sauna and ice-hole swimming.
- **Multiplayer.** Everyone in a room shares one world clock and the same daily events. There's chat, emotes and co-op quests. Frostagram is an in-game photo feed where players post their snaps.
- **Desktop and mobile.** Keyboard and mouse, or touch controls on phones and tablets.

Press **H** in game for the controls.

## Tech

- [three.js](https://threejs.org/) and TypeScript, built with [Vite](https://vite.dev/).
- Audio is procedural Web Audio; there are no music or sound files.
- Back end: a [Cloudflare Worker](https://developers.cloudflare.com/workers/) with [Durable Objects](https://developers.cloudflare.com/durable-objects/).
  - One `Room` object per multiplayer room, over WebSockets.
  - One global `Feed` object for the Frostagram feed.
- A Python pipeline turns open map data into the game's terrain and world files.

## Running locally

You need Node.js 22 or newer.

```sh
cd game
npm install
npm run dev          # single player, hot reload at http://localhost:5173
```

The Vite dev server doesn't run the Worker, so online play won't connect there. To run the game with multiplayer and the feed, build it and serve it with Wrangler:

```sh
cd game
npm run build
npx wrangler dev     # http://localhost:8787
```

Useful scripts:

| Command | What it does |
|---|---|
| `npm run typecheck` | Type-check the game |
| `npx tsc -p worker` | Type-check the Worker |
| `npm run build` | Type-check and build into `dist/` |
| `npm run format` | Format the code with Biome |
| `npm run lint` | Lint the code with Biome |
| `npm run check` | Check formatting and lint without changing files (what CI runs) |

Add `?debug` to the URL to expose the game state on `window.__levi` for poking around in the browser console.

## Project layout

```
game/
  src/
    main.ts        start-up and the main loop
    sim/           game state, commands, items, physics
    world/         terrain, slopes, lifts, buildings, forest
    player/        avatar, actions, carrying, phone, emotes
    npc/           pedestrians, skiers, vehicles, animals, police
    interiors/     bars, clubs, shops and what happens inside them
    drive/         cars and snowmobiles
    events/        daily world events
    quests/        solo and co-op quests
    minigames/     mölkky, ice fishing
    net/           multiplayer client, protocol, shared world clock
    render/ fx/    renderer, quality tiers, effects
    audio/         procedural music and sound
    ui/            HUD, menus, map, help
  worker/          Cloudflare Worker: Room and Feed Durable Objects
  public/world/    generated terrain and map data (built by tools/)
tools/             Python pipeline that builds public/world/ from open data
```

## Map data pipeline

The generated world is committed in `game/public/world/`, so you don't need this pipeline to play or change the game. It's only needed to rebuild the terrain from source data.

```sh
cd tools
python3 -m venv .venv
.venv/bin/pip install numpy pillow pyproj tifffile imagecodecs certifi
.venv/bin/python fetch_nls.py    # elevation + orthophotos from NLS (needs your own API key)
.venv/bin/python fetch_osm.py    # OpenStreetMap extract via Overpass
.venv/bin/python build_world.py  # writes game/public/world/
```

`fetch_nls.py` reads `NLS_API_KEY` from a `.env` file in the repo root. You can get a free key from the [National Land Survey of Finland](https://www.maanmittauslaitos.fi/en/rajapinnat/api-avaimen-ohje). Raw downloads go to `data/raw/`, which is not committed.

## Deploying

The game deploys as a single Cloudflare Worker that also serves the static files. It runs on the Workers Free plan.

Publishing a GitHub Release deploys it automatically ([deploy.yml](.github/workflows/deploy.yml)). You can also start a deploy by hand from the Actions tab. Every pull request that changes more than documents is checked for formatting and lint, type-checked, built and unit-tested by [ci.yml](.github/workflows/ci.yml), which never deploys and does not run again on `main`; Dependabot's patch and minor updates merge once that build passes. The end-to-end suite ([game/tests/e2e](game/tests/e2e/README.md)) runs by hand before a release, not in CI.

To deploy from your own machine:

```sh
cd game
npm run build
npx wrangler deploy
```

## Credits and licences

The code is released under the [MIT License](LICENSE).

The map data keeps its own licence:

- Elevation model and orthophotos: © [National Land Survey of Finland](https://www.maanmittauslaitos.fi/en) (Maanmittauslaitos), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Slopes, lifts, roads, buildings and other map features: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). The OpenStreetMap-derived data in `game/public/world/features.json` is available under the ODbL.
- [three.js](https://github.com/mrdoob/three.js) is © three.js authors, MIT License.
- The bufo card pictures in `game/public/cards/` are community-made bufo emoji from [knobiknows/all-the-bufo](https://github.com/knobiknows/all-the-bufo). They are not covered by the MIT License; see [`game/public/cards/CREDITS.txt`](game/public/cards/CREDITS.txt).

All bars, venues, brands, songs and characters in the game are fictional parodies. Any resemblance to real ones is coincidental. This is a fan project and isn't affiliated with or endorsed by Levi ski resort or any business in it.

The game is about drinking and partying, and it's played for laughs. Please don't treat it as advice.
