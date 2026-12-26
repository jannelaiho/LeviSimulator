import type { WorldFeatures } from "../types";
import type { GrayImage } from "./grayPng";
import { KeepClear } from "./keepClear";
import { Lifts, stationBuildingIds } from "./lifts";
import type { GlowMap, LightSource } from "./lights";
import { findMegaJumps } from "./megaJumps";
import { setOpenYardForest } from "./openYards/dress";
import { pavingDeck } from "./paving";
import { PisteExtras } from "./pistes";
import { Props } from "./props";
import { WorldQueries } from "./queries";
import { RoadSurface } from "./roads";
import { SlopeJumps } from "./slopeJumps";
import { SlopeShapes } from "./slopeShapes";
import type { buildTerrain, Heightfield } from "./terrain";
import { setSolidSink } from "./thinSolids";
import { Town } from "./town";
import { TuikkuSite } from "./tuikku";
import { LIFT as XC_LIFT, XcTracks } from "./xcTracks";
import { Yards } from "./yards";

// Village things are dealt from shared random rows, so one step left out or in another order moves thousands of them.
// The unit tests build their village with these same functions (tests/helpers/world.mjs).

type Ground = Pick<ReturnType<typeof buildTerrain>, "uniforms" | "heightTex" | "detailTex">;

const BANNER_ROOM_M = 2;

/** The lifts draw their own stations, where the map data has houses. */
export function dropStationBuildings(features: WorldFeatures): void {
  const stations = stationBuildingIds(features);
  features.buildings = features.buildings.filter((b) => !stations.has(b.id));
}

export function groundQueries(hf: Heightfield, features: WorldFeatures): WorldQueries {
  const queries = new WorldQueries(features, hf.half);
  queries.groundAt = (x, z) => hf.heightAt(x, z);
  setSolidSink((x, z, r) => queries.addCircle(x, z, r));
  return queries;
}

function addXcSolids(l: ArrayLike<number>, queries: WorldQueries): void {
  for (let i = 0; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? queries.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : queries.addCircle(l[i], l[i + 1], l[i + 2]);
}

export function buildHouses(
  hf: Heightfield,
  features: WorldFeatures,
  queries: WorldQueries,
  glow: GlowMap,
  lightSources: LightSource[],
  terrain: Ground,
  forest: GrayImage,
) {
  const town = new Town(hf, features, queries, glow, lightSources, terrain.uniforms);
  const tuikku = TuikkuSite.create(hf, features, queries, glow, lightSources, terrain.uniforms, town.group);
  const lifts = new Lifts(hf, features, glow, lightSources);
  const xcTracks = new XcTracks(hf, features, glow, lightSources, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  addXcSolids(xcTracks.solids, queries);
  setOpenYardForest(forest, hf.half);
  const keepClear = new KeepClear();
  keepClear.doors(town.doors, features.venues);
  return { town, tuikku, lifts, xcTracks, keepClear };
}

export function buildDetails(
  hf: Heightfield,
  features: WorldFeatures,
  queries: WorldQueries,
  glow: GlowMap,
  lightSources: LightSource[],
  terrain: Ground,
  { town, tuikku, xcTracks, keepClear }: ReturnType<typeof buildHouses>,
) {
  const props = new Props(hf, features, queries, town, glow, lightSources, terrain.uniforms, keepClear);
  // the cabin yards are dressed first: without this a prop can land on a terrace chair at the Tuikku site
  if (tuikku) for (let i = 0, c = tuikku.seatsClear; i + 2 < c.length; i += 3) props.occ.add(c[i], c[i + 1], c[i + 2]);
  const yards = new Yards(hf, features, queries, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  for (const d of town.settleDoors()) keepClear.door(d);
  const roads = new RoadSurface(hf, features, queries, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (const t of xcTracks.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, XC_LIFT);
  pavingDeck(roads.deck, features.roads);
  return { props, yards, roads };
}

export function buildSlopes(
  hf: Heightfield,
  features: WorldFeatures,
  queries: WorldQueries,
  glow: GlowMap,
  lightSources: LightSource[],
  lifts: Lifts,
  slowBanners: readonly number[],
) {
  const nearBanner = (x: number, z: number) => {
    for (let i = 0; i < slowBanners.length; i += 2) if (Math.hypot(slowBanners[i] - x, slowBanners[i + 1] - z) < BANNER_ROOM_M) return true;
    return false;
  };
  const megas = findMegaJumps(hf, features, (x, z) => !queries.obstacleNear(x, z, 1.5) && !queries.isOnRoad(x, z) && !queries.isOnPath(x, z));
  const jumps = new SlopeJumps(hf, features, (x, z, r) => queries.obstacleNear(x, z, r), megas);
  const shapes = new SlopeShapes(hf, features, jumps, (x, z, r) => queries.obstacleNear(x, z, r) || queries.isOnRoad(x, z) || queries.isOnPath(x, z));
  // after the shapes: a pole on a banked turn stands on the bank, not buried in it
  const pistes = new PisteExtras(
    (x, z) => hf.heightAt(x, z) + shapes.bump(x, z),
    features,
    glow,
    lightSources,
    (x, z, r) => lifts.nearDeck(x, z, r),
    (x, z, r) => queries.nearBuilding(x, z, r) || nearBanner(x, z),
    (x, z) => queries.isOnRoad(x, z) || queries.isOnPath(x, z),
  );
  return { megas, jumps, shapes, pistes };
}
