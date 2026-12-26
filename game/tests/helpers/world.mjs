// Builds the game's own village from public/world, with the functions the game builds it with (src/world/village.ts):
// every house, car, sign and pole stands where players see it. Install the browser stubs (helpers/browser.mjs) first.
// What the game adds afterwards is missing: the trees and what is laid between them, the lift attendants' huts and
// the snowbanks. Ground that is clear here can still be full of trees, so look at a picture of it too (the `look` skill).
import { build } from "./build.mjs";
import { readFileSync } from "node:fs";
import { noop } from "./browser.mjs";

export const ROOT = new URL("../..", import.meta.url).pathname;
export const WORLD_DIR = `${ROOT}public/world/`;

const FOREST_FILE = WORLD_DIR + JSON.parse(readFileSync(`${WORLD_DIR}meta.json`, "utf8")).forestMask;

const WORLD_EXPORTS = `
import { readFileSync } from "node:fs";
import { decodeGrayPng as decodeForest } from "./src/world/grayPng.ts";
export const forestMask = await decodeForest(new Uint8Array(readFileSync(${JSON.stringify(FOREST_FILE)})));
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { GlowMap } from "./src/world/lights.ts";
export { buildDetails, buildHouses, buildSlopes, dropStationBuildings, groundQueries } from "./src/world/village.ts";
export { slopeUnderCover } from "./src/world/stationCover.ts";
export { Vector3 as WorldVector3 } from "three";
export { collideDyn, setSolidSink } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { buildPlaces } from "./src/events/places.ts";
export { placeHuts } from "./src/player/skiHire.ts";
export { seasonSpots } from "./src/season/mount.ts";
`;

/** `style` is a file that puts an art style in place, which has to happen before the game's modules load. */
export const bundleWorld = async (extraExports = "", style = "") => {
  const out = await build({
    stdin: { contents: (style && `import "${style}";`) + WORLD_EXPORTS + extraExports, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    define: { "import.meta.env": '{"DEV":false}' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};

export const buildWorld = (M) => {
  const meta = JSON.parse(readFileSync(`${WORLD_DIR}meta.json`, "utf8"));
  const f = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
  M.dropStationBuildings(f);
  const hb = readFileSync(WORLD_DIR + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const q = M.groundQueries(hf, f);
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = noop;
  const houses = M.buildHouses(hf, f, q, glow, lights, terrain, M.forestMask);
  const { town, tuikku, lifts, xcTracks: xc, keepClear } = houses;
  const doorZones = keepClear.count;
  const { props, yards, roads } = M.buildDetails(hf, f, q, glow, lights, terrain, houses);
  const { megas, jumps, shapes, pistes } = M.buildSlopes(hf, f, q, glow, lights, lifts, props.slowBanners);
  const heightAt = (x, z) => Math.max(hf.heightAt(x, z) + jumps.bump(x, z) + shapes.bump(x, z) + roads.deck.at(x, z), lifts.deckAt(x, z));
  const smoothAt = (x, z) => hf.heightAt(x, z) + jumps.bump(x, z, true) + shapes.bump(x, z);
  const normalAt = (x, z, out = new M.WorldVector3()) => {
    const deck = lifts.deckAt(x, z);
    if (deck > -Infinity && deck >= hf.heightAt(x, z)) return out.set(0, 1, 0);
    if (!jumps.near(x, z) && !shapes.near(x, z)) return hf.normalAt(x, z, out);
    const e = 0.35;
    return out.set(smoothAt(x - e, z) - smoothAt(x + e, z), 2 * e, smoothAt(x, z - e) - smoothAt(x, z + e)).normalize();
  };
  const world = {
    meta,
    features: f,
    doors: town.doors,
    stats: { square: props.square },
    heightAt,
    normalAt,
    pisteAt: (x, z) => q.pisteAt(x, z),
    isOnRoad: (x, z) => q.isOnRoad(x, z),
    isOnPath: (x, z) => q.isOnPath(x, z),
    roadDeckAt: (x, z) => roads.deck.at(x, z),
    liftDeckAt: (x, z) => lifts.deckAt(x, z),
    liftPath: (lift) => lifts.path(lift),
    stallLift: (id, stopped) => lifts.stall(id, stopped),
    liftStands: (id) => lifts.stands(id),
    hurryLift: (id, sec) => lifts.hurry(id, sec),
    roomBesideLift: (x, z) => lifts.roomBeside(x, z),
    clearOfCarriers: (x, y, z, fx, fz) => lifts.clearOfCarriers(x, y, z, fx, fz),
    setRiddenChairs: (chairs) => {
      lifts.riddenChairs = chairs;
    },
    slopeUnderCover: (x, y, z, ux, uz, reach, slope) => M.slopeUnderCover(lifts.covers, x, y, z, ux, uz, reach, slope),
    collideBuildings: (p, r, y) => q.collideBuildings(p, r, y),
    climbShapes: (x, z, r, out) => q.climbShapes(x, z, r, out),
    shotBlocked: (x, z, h) => q.shotBlocked(x, z, h),
    clearLogEnds: (pos) => q.clearLogEnds(pos),
    clearEaves: (pos) => q.clearEaves(pos),
    inEave: (x, y, z) => q.inEave(x, y, z),
    collide: (p, r, fy, minPost, thrown) => {
      let hit = q.collide(p, r, fy, thrown);
      if (r <= 3 && M.collideDyn(p, r, fy, minPost, thrown)) {
        q.collide(p, r, fy, thrown);
        hit = true;
      }
      return hit;
    },
    placement: {
      occHit: (x, z, r) => props.occ.hit(x, z, r),
      obstacleNear: (x, z, r) => q.obstacleNear(x, z, r),
      nearBuilding: (x, z, m) => q.nearBuilding(x, z, m),
      roadEdge: (x, z) => q.nearestRoad(x, z)?.edge ?? Number.POSITIVE_INFINITY,
      addBox: (x, z, hw, hd, yaw, h, ck) => q.addBox(x, z, hw, hd, yaw, h, ck),
    },
    keepClear,
  };
  const places = M.buildPlaces(world);
  const huts = M.placeHuts(world);
  const season = M.seasonSpots(world, places);
  console.info = info;
  return {
    meta,
    f,
    hf,
    terrain,
    q,
    glow,
    lights,
    town,
    tuikku,
    lifts,
    xc,
    keepClear,
    doorZones,
    props,
    yards,
    roads,
    megas,
    jumps,
    shapes,
    pistes,
    heightAt,
    world,
    places,
    huts,
    season,
  };
};
