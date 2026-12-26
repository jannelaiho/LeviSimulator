// Lists things that stand inside each other, reach through a wall or roof, or flicker because they share a plane.
// Things thinner than 10 cm are only looked for in walls and roofs.
// Snow and ice may hold anything, and are known by their colours (SNOW in helpers/placedOverlaps.mjs): give a fault planted
// to try the scan another colour. White things that are not snow are looked at like any other.
//   node tests/placed-overlaps.mjs [--style painted|kunta] [--all]
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";
import { GPU_ARGS } from "./e2e/lib.mjs";
import { checkStyle } from "./e2e/look-styles.mjs";
import { flickering, insideEachOther, piecesPlaced, rowsInsideThemselves, throughHouses } from "./helpers/placedOverlaps.mjs";
import { startedOrCrashed } from "./helpers/startedOrCrashed.mjs";
import { WORLD_DIR } from "./helpers/world.mjs";

const args = process.argv.slice(2);
const style = args.includes("--style") ? args[args.indexOf("--style") + 1] : "painted";
checkStyle(style);
const all = args.includes("--all");

/** Contacts that are meant, or too small to see. `--all` lists them too. */
const MEANT = [
  ["roof: town.addRoofDecor", "chimneys"],
  ["roof: view.ladder", "a ladder leans on the snow at the eave"],
  ["roof: view.post", "the landing's rail stands in the roof snow"],
  ["roof: view.railing", "the stair rail beside a roof that Comic strip bends"],
  ["roof: view.stairs", "a stair post beside the eave"],
  ["wall: view.stairs", "the top landing reaches in over the eave"],
  ["wall: town.Town", "sign holders in the wall"],
  ["roof: town.Town", "sign holders in the eave"],
  ["roof: looks.oldPals", "the sign pole through the bar's roof"],
  ["roof: looks.myllyn", "the mill on the hotel's roof"],
  ["nature.placeForestFloor  ><  nature.placeForestFloor", "fallen logs across each other"],
  ["nature.placeTreeline  ><  nature.placeTreeline", "scrub"],
  ["nature.placeFellRocks  ><  nature.placeTreeline", "scrub against a rock"],
  ['"ground-plants"  ><  yards.dressEdge', "grass beside a bush or a rock"],
  ["under a roof: yards.dressEdge", "lights under the eave"],
  ["row of nature.placeFellRocks", "boulders against each other"],
  ["row of nature.placeCairn", "the stones of a cairn"],
  ["row of dress.sledgePile", "toboggans stacked in each other"],
  ["row of yards.dressEdge", "bushes"],
];

async function readVillage() {
  const server = await createServer({ server: { port: 0, hmr: false, ws: false, watch: null }, logLevel: "error" });
  await server.listen();
  const root = server.resolvedUrls.local[0];
  const three = /from "([^"]*three[^"]*)"/.exec(await (await fetch(`${root}src/world/mesh.ts`)).text())[1];
  const recorder = readFileSync(new URL("./helpers/placedInPage.mjs", import.meta.url), "utf8").replace("export function", "function");
  const entry = '<script type="module" src="/src/start.ts"></script>';
  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 200 } });
    await page.route(
      (url) => url.pathname === "/",
      async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        if (!html.includes(entry)) throw new Error("index.html no longer starts the game with /src/start.ts");
        const first = `import { MeshBuilder } from "/src/world/mesh.ts"; import { Object3D } from "${three}"; recordPlacements({ MeshBuilder, Object3D }); import("/src/start.ts");`;
        await route.fulfill({ response, body: html.replace(entry, () => `<script type="module">${recorder}\n${first}</script>`) });
      },
    );
    const started = startedOrCrashed(page, ".title.show", 300_000);
    started.catch(() => {});
    await page.goto(`${root}?debug&noairport&style=${style}&wx=clear`);
    await started;
    const counts = await page.evaluate(() => {
      const world = window.__levi.world;
      world.buildDeferred();
      window.__levi.streetlife?.buildAll();
      let scene = world.root;
      while (scene.parent) scene = scene.parent;
      const { placed, models, ownMeshes } = window.placements;
      const village = { placed, own: ownMeshes(scene), models };
      window.village = Object.fromEntries(Object.entries(village).map(([k, l]) => [k, l.map((r) => JSON.stringify(r))]));
      return Object.entries(village).map(([k, l]) => [k, l.length]);
    });
    const village = {};
    const batch = 20_000;
    for (const [k, n] of counts) {
      village[k] = [];
      for (let i = 0; i < n; i += batch)
        village[k].push(...JSON.parse(await page.evaluate(([k, i, n]) => `[${window.village[k].slice(i, i + n)}]`, [k, i, batch])));
    }
    return village;
  } finally {
    await browser.close();
    await server.close();
  }
}

function print(title, found, unit) {
  const kinds = Map.groupBy(found, (f) => f.kind);
  const meant = (kind) => MEANT.find(([k]) => kind.includes(k));
  const rows = [...kinds].filter(([kind]) => all || !meant(kind)).sort((a, b) => b[1].length - a[1].length);
  console.log(`\n${title}: ${rows.reduce((n, [, l]) => n + l.length, 0)} in ${rows.length} kinds`);
  for (const [kind, l] of rows) {
    l.sort((a, b) => b.depth - a.depth);
    console.log(`  ${l.length} x ${kind}${meant(kind) ? ` (meant: ${meant(kind)[1]})` : ""}`);
    for (const f of l.slice(0, 4)) console.log(`      ${f.depth.toFixed(2)} ${unit} at ${f.at.map((v) => v.toFixed(1)).join(", ")}`);
  }
}

const village = await readVillage();
const { buildings } = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
const pieces = piecesPlaced(village);
console.log(`${style}: ${village.placed.length + village.own.length} things, ${pieces.length} pieces`);
print("Inside each other", insideEachOther(pieces), "m");
print("Equal things in a row, inside each other", rowsInsideThemselves(pieces), "m");
print("Through a wall or roof", throughHouses(pieces, village, buildings), "m");
print("Flickering", flickering(village), "square m");
