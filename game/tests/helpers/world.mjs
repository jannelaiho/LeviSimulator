// Builds the real world from public/world in the game's order. Install the browser stubs (helpers/browser.mjs) first.
// It has no forest: the game plants from a mask drawn on a browser canvas, and one pixel drawn differently can plant
// other trees. Ground that is clear here can still be full of trees, so look at a picture of it too (the `look` skill).
import { build } from "./build.mjs";
import { readFileSync } from "node:fs";
import { noop } from "./browser.mjs";

export const ROOT = new URL("../..", import.meta.url).pathname;
export const WORLD_DIR = `${ROOT}public/world/`;

const WORLD_EXPORTS = `
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks, LIFT as XC_LIFT } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { RoadSurface } from "./src/world/roads.ts";
export { SlopeJumps } from "./src/world/slopeJumps.ts";
export { SlopeShapes } from "./src/world/slopeShapes.ts";
export { findMegaJumps } from "./src/world/megaJumps.ts";
export { Vector3 as WorldVector3 } from "three";
export { Props } from "./src/world/props.ts";
export { setSolidSink, collideDyn } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { buildPlaces } from "./src/events/places.ts";
export { placeHuts } from "./src/player/skiHire.ts";
export { seasonSpots } from "./src/season/mount.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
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

/** `forest` is a decoded forest mask for the open-area dressing (M.setOpenYardForest). */
export const buildWorld = (M, { forest = null } = {}) => {
  const meta = JSON.parse(readFileSync(`${WORLD_DIR}meta.json`, "utf8"));
  const f = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
  const hb = readFileSync(WORLD_DIR + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  if (forest) M.setOpenYardForest(forest, meta.size / 2);
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const q = new M.WorldQueries(f, meta.size / 2);
  q.groundAt = (x, z) => hf.heightAt(x, z);
  M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = noop;
  const town = new M.Town(hf, f, q, glow, lights, terrain.uniforms);
  const tuikku = M.TuikkuSite.create(hf, f, q, glow, lights, terrain.uniforms, town.group);
  const xc = new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
  const keepClear = new M.KeepClear();
  keepClear.doors(town.doors, f.venues);
  const doorZones = keepClear.count;
  const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
  if (tuikku) for (let i = 0, c = tuikku.seatsClear; i + 2 < c.length; i += 3) props.occ.add(c[i], c[i + 1], c[i + 2]);
  const yards = new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  for (const d of town.settleDoors()) keepClear.door(d);
  const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
  const megas = M.findMegaJumps(hf, f, (x, z) => !q.obstacleNear(x, z, 1.5) && !q.isOnRoad(x, z) && !q.isOnPath(x, z));
  const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r), megas);
  const shapes = new M.SlopeShapes(hf, f, jumps, (x, z, r) => q.obstacleNear(x, z, r) || q.isOnRoad(x, z) || q.isOnPath(x, z));
  const heightAt = (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + shapes.bump(x, z) + roads.deck.at(x, z);
  const smoothAt = (x, z) => hf.heightAt(x, z) + jumps.bump(x, z, true) + shapes.bump(x, z);
  const normalAt = (x, z, out = new M.WorldVector3()) => {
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
    xc,
    keepClear,
    doorZones,
    props,
    yards,
    roads,
    megas,
    jumps,
    shapes,
    heightAt,
    world,
    places,
    huts,
    season,
  };
};
