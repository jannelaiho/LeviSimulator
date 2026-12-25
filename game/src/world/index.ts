import type { TiledMask } from "./tiledMask";
import { freeAfterUpload } from "../render/freeAfterUpload";
import { configureRenderer } from "../render/configure";
import { loadBody } from "../npc/body/mesh";
import { quality } from "../render/quality";
import { VillageLightMap } from "./villageLight";
import { power } from "./power";
import { CameraGate } from "./cameraGate";
import { SlopeJumps } from "./slopeJumps";
import { SnowHeaps } from "./snowHeaps";
import { SlopeShapes } from "./slopeShapes";
import { findMegaJumps } from "./megaJumps";
import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import type { LiftData, VenueData, World, WorldFeatures, WorldMeta } from "../types";
import { Heightfield, buildTerrain, updateTerrainDetail } from "./terrain";
import { fellY } from "./fell";
import { buildLakeMask, buildSurfaceMask, buildYardMask } from "./surface";
import { RoadSurface } from "./roads";
import { streetUniforms } from "./streets";
import { deferredMeshes } from "./mesh";
import { flushIdle, runIdle } from "../idle";
import { LIFT as XC_LIFT } from "./xcTracks";
import { Nature } from "./nature";
import { Roadside } from "./roadside";
import { WallDrifts } from "./wallDrifts";
import { SnowBankField } from "./snowBanks";
import { Sky } from "./sky";
import { Grid } from "./grid";
import { BRANCH_SHARE, FOREST_OFF_WALL_M, Forest, setForestNight } from "./trees";
import { ForestDressing } from "./forestDressing";
import { applyTimberGlass } from "./timberGlass";
import { applyRoofSnow } from "./roofSnow";
import { Town, type DoorInfo } from "./town";
import { DrawnViews } from "../render/drawnViews";
import { Lifts, nearTower, stationBuildingIds } from "./lifts";
import { slopeUnderCover } from "./stationCover";
import { onRunLine, PisteExtras } from "./pistes";
import { XcTracks } from "./xcTracks";
import { tourSites } from "../../../places/levi/content/tours/sites";
import { tourLights } from "../../../places/levi/content/tours/lights";
import { hutClear } from "../hut/place";
import { sledClear, sledLights, toWorld as sledAt, FIRE as SLED_FIRE } from "../sledhill/site";
import { WorldQueries } from "./queries";
import { KeepClear } from "./keepClear";
import { GlowMap, LightPool, type LightSource } from "./lights";
import { Props, type PropStats, type SnowCannon } from "./props";
import { Yards } from "./yards";
import { setOpenYardForest } from "./openYards/dress";
import { readGrayPng } from "./grayPng";
import { VenueWindows } from "./venueWindows";
import { TuikkuSite } from "./tuikku";
import { place } from "../place";
import { type PlumeLight, Plumes } from "./plumes";
import { Snowfall } from "./snowfall";
import { type Amount, download, Tally } from "./download";
import { fetchHeights } from "./fetchHeights";
import { fetchGround, groundPictures } from "./groundPicture";
import { PACKED_HEIGHTS } from "./packedHeights";
import { imagePixels, loadImage } from "./util";
import { TOUCH } from "../ui/device";
import { BUDGET } from "../render/budget";
import { collideDyn, dynClimbShapes, setSolidSink } from "./thinSolids";
import type { ClimbShape } from "../sim/climbShape";
import type { RoofInfo } from "./roofs";
import type { GableTop } from "../sim/climbShape";
import { shapeDrawnRoof } from "./drawnRoofs";

const EXPOSED_FROM = fellY(445);
const EXPOSED_AT = fellY(505);

const BASE = `/${place.world}/`;
const LOAD_PAINT_TIMEOUT_MS = 50;

export type WorldLoadProgress = (message: string, amount?: string) => void;

export interface ExtraSolids {
  collide(pos: { x: number; z: number }, r: number, feetY: number | undefined, minPost: number, thrown?: boolean): boolean;
  climbShapes(x: number, z: number, r: number, out: ClimbShape[], n: number): number;
  near(x: number, z: number, r: number): boolean;
  clearCamera?(pos: { x: number; y: number; z: number }): void;
}

async function fetchJson<T>(name: string): Promise<T> {
  return (await new Response(await download(BASE + name)).json()) as T;
}

export interface WorldStats {
  trees: number;
  buildings: number;
  lamps: number;
  floodlights: number;
  markers: number;
  loadMs: number;
  treeTypes: { spruce: number; tykky: number; pine: number; birch: number };
  props: PropStats;
  nature: Record<string, number>;
  roads: Record<string, number>;
  obstacles: number;
  square: [number, number];
}

export interface WorldInternals {
  stats: WorldStats;
  root: THREE.Group;
  venueWindows: VenueWindows;
  sky: PlumeLight;
  xcTracks?: XcTracks;
  placement?: {
    occHit(x: number, z: number, r: number): boolean;
    obstacleNear(x: number, z: number, r: number): boolean;
    nearBuilding(x: number, z: number, margin: number): boolean;
    roadEdge(x: number, z: number): number;
    carRoadEdge(x: number, z: number): number;
    pathEdge(x: number, z: number): number;
    addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number, ck?: number): void;
  };
  keepClear: KeepClear;
  fanCannons: readonly SnowCannon[];
  heaps: SnowHeaps;
  roofs: ReadonlyMap<string, RoofInfo>;
  windows: ReadonlyMap<string, readonly number[]>;
  doors: readonly DoorInfo[];
  roofMaterial: THREE.MeshLambertMaterial;
  shapeRoof(building: string, gable: GableTop): void;
  addSolids(solids: ExtraSolids): void;
  clearGround(x: number, z: number, r: number): void;
  buildDeferred(): void;
  ground: {
    hf: Heightfield;
    uniforms: import("./terrain").TerrainUniforms;
    heightTex: THREE.DataTexture;
    detailTex: THREE.DataTexture;
    pistesAndRoads: TiledMask;
  };
}

async function reportLoad(message: string, onProgress?: WorldLoadProgress): Promise<void> {
  if (!onProgress) return;
  onProgress(message);
  await new Promise<void>((resolve) => {
    const frame = requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
    const timer = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve();
    }, LOAD_PAINT_TIMEOUT_MS);
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

async function loadBytesAsImage(bytes: ArrayBuffer, type: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  return loadImage(url).finally(() => URL.revokeObjectURL(url));
}

async function fetchWorldAssets(amount?: Amount) {
  const [meta, asked] = [fetchJson<WorldMeta>("meta.json"), fetchJson<WorldFeatures>("features.json")];
  const { forestMask } = await meta;
  const pictures = groundPictures(await meta, TOUCH, artValue("groundPicture", true));
  const tally = new Tally((PACKED_HEIGHTS ? 1 : 2) + (pictures.length ? 1 : 0), amount);
  const [heightBuf, terrainImg, forestBuf, features] = await Promise.all([
    meta.then((m) => fetchHeights(PACKED_HEIGHTS, BASE + m.heightFile, m.heightGrid, tally)),
    fetchGround(
      pictures.map((name) => BASE + name),
      tally,
    ).then((bytes) => bytes && loadBytesAsImage(bytes, "image/webp")),
    download(BASE + forestMask, tally),
    asked,
  ]);
  return { meta: await meta, features, heightBuf, terrainImg, forestBuf };
}

async function decodeForest(forestBuf: ArrayBuffer) {
  const forestImg = await loadBytesAsImage(forestBuf, "image/png");
  const forestGray = await readGrayPng(new Uint8Array(forestBuf), () => {
    const w = forestImg.width,
      h = forestImg.height;
    const rgba = imagePixels(forestImg, w, h);
    const px = new Uint8Array(w * h);
    for (let i = 0; i < px.length; i++) px[i] = rgba[i * 4];
    return { width: w, height: h, px };
  });
  return { forestImg, forestGray };
}

function addSledLighting(hf: Heightfield, glow: GlowMap, lightSources: LightSource[]): void {
  for (const l of sledLights((x, z) => hf.heightAt(x, z))) {
    glow.add(l.tx, l.tz, 22, 0.55, { ownPower: true });
    lightSources.push({ x: l.x, y: l.y, z: l.z, color: new THREE.Color("#fff1d6"), intensity: 120, distance: 34, ownPower: true });
  }
  const f = sledAt(SLED_FIRE.s, SLED_FIRE.u);
  glow.add(f.x, f.z, 9, 0.6, { ownPower: true });
  lightSources.push({ x: f.x, y: hf.heightAt(f.x, f.z) + 0.9, z: f.z, color: new THREE.Color("#ff9a40"), intensity: 90, distance: 14, flicker: true });
}

function venueNear(features: WorldFeatures, x: number, z: number, maxDist: number): VenueData | null {
  let best: VenueData | null = null,
    bd = maxDist * maxDist;
  for (const v of features.venues) {
    const d = (v.door[0] - x) ** 2 + (v.door[1] - z) ** 2;
    if (d <= bd) {
      bd = d;
      best = v;
    }
  }
  return best;
}

function liftNear(features: WorldFeatures, x: number, z: number, maxDist: number): LiftData | null {
  let best: LiftData | null = null,
    bd = maxDist * maxDist;
  for (const l of features.lifts) {
    const [bx, bz] = l.points[0];
    const d = (bx - x) ** 2 + (bz - z) ** 2;
    if (d <= bd) {
      bd = d;
      best = l;
    }
  }
  return best;
}

function worldNormalAt(
  hf: Heightfield,
  lifts: Lifts,
  jumps: SlopeJumps,
  shapes: SlopeShapes,
  heaps: SnowHeaps,
  x: number,
  z: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  // a station deck is level, so nobody standing on it is pulled down the snow's slope beneath
  const deck = lifts.deckAt(x, z);
  if (deck > -Infinity && deck >= hf.heightAt(x, z)) return out.set(0, 1, 0);
  if (!jumps.near(x, z) && !shapes.near(x, z) && !heaps.near(x, z)) return hf.normalAt(x, z, out);
  const e = 0.35,
    H = (a: number, b: number) => hf.heightAt(a, b) + jumps.bump(a, b, true) + shapes.bump(a, b) + heaps.bump(a, b, true);
  return out.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
}

function worldCollide(
  queries: WorldQueries,
  extras: ExtraSolids[],
  pos: THREE.Vector3,
  radius: number,
  feetY?: number,
  minPost?: number,
  thrown = false,
): boolean {
  let hit = queries.collide(pos, radius, feetY, thrown);
  if (radius <= 3 && collideDyn(pos, radius, feetY, minPost, thrown)) {
    queries.collide(pos, radius, feetY, thrown);
    hit = true;
  }
  for (let i = 0; i < extras.length && radius <= 3; i++)
    if (extras[i].collide(pos, radius, feetY, minPost ?? 0, thrown)) {
      queries.collide(pos, radius, feetY, thrown);
      hit = true;
    }
  return hit;
}

interface StatsParts {
  forest: Forest;
  town: Town;
  pistes: PisteExtras;
  props: Props;
  nature: Nature;
  roadside: Roadside;
  wallDrifts: WallDrifts;
  roads: RoadSurface;
  queries: WorldQueries;
  features: WorldFeatures;
  t0: number;
}

function buildStats(p: StatsParts): WorldStats {
  return {
    trees: p.forest.count,
    buildings: p.features.buildings.length,
    lamps: p.town.lampCount,
    floodlights: p.pistes.floodCount,
    markers: p.pistes.markerCount,
    loadMs: Math.round(performance.now() - p.t0),
    treeTypes: { spruce: p.forest.counts[0], tykky: p.forest.counts[1], pine: p.forest.counts[2], birch: p.forest.counts[3] },
    props: p.props.counts,
    nature: { ...p.nature.counts, ...p.roadside.counts, wallDrifts: p.wallDrifts.count },
    roads: p.roads.counts,
    obstacles: p.queries.obstacleCount,
    square: p.props.square,
  };
}

function buildGround(
  hf: Heightfield,
  features: WorldFeatures,
  renderer: THREE.WebGLRenderer,
  terrainImg: HTMLImageElement | null,
  forestImg: HTMLImageElement,
  half: number,
) {
  const tex = terrainImg
    ? new THREE.Texture(TOUCH ? downscale(terrainImg, 2048) : terrainImg)
    : new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(quality.tier === "high" ? 16 : 8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  freeAfterUpload(tex);
  const terrain = buildTerrain(hf, tex, BUDGET.on ? BUDGET.terrainStep : 2);
  const surface = buildSurfaceMask(features, half);
  terrain.uniforms.uSurf.value = surface.map;
  terrain.uniforms.uLake.value = buildLakeMask(hf);
  terrain.uniforms.uYard.value = buildYardMask(features, half);
  const forestTex = new THREE.Texture(forestImg);
  forestTex.flipY = false;
  forestTex.needsUpdate = true;
  terrain.uniforms.uForest.value = forestTex;
  return { ...terrain, pistesAndRoads: surface.mask };
}

function buildSlopeFeatures(
  root: THREE.Group,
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
  root.add(jumps.group);
  const shapes = new SlopeShapes(hf, features, jumps, (x, z, r) => queries.obstacleNear(x, z, r) || queries.isOnRoad(x, z) || queries.isOnPath(x, z));
  root.add(shapes.group);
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
  return { jumps, shapes, pistes };
}

function addXcSolids(l: ArrayLike<number>, queries: WorldQueries): void {
  for (let i = 0; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? queries.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : queries.addCircle(l[i], l[i + 1], l[i + 2]);
}

interface TimeOfDayParts {
  sky: Sky;
  pistes: PisteExtras;
  terrain: ReturnType<typeof buildGround>;
  town: Town;
  props: Props;
  yards: Yards;
  venueWindows: VenueWindows;
  tuikku: ReturnType<typeof TuikkuSite.create>;
  nature: Nature;
  roadside: Roadside;
  wallDrifts: WallDrifts;
  snowfall: Snowfall;
  plumes: Plumes;
  lifts: Lifts;
  xcTracks: XcTracks;
  forest: Forest;
  pool: LightPool;
  glowMaps: { mains: THREE.Texture; ownPower: THREE.Texture | null };
  villageLight: VillageLightMap | undefined;
}

function makeSetTimeOfDay(p: TimeOfDayParts): (hours: number) => void {
  const byDay = artValue("lampsByDay", { ground: 0.35, near: 0.5 });
  return (hours) => {
    p.sky.setTimeOfDay(hours);
    p.pistes.updateWeather();
    const night = 1 - p.sky.twilight;
    p.terrain.uniforms.uSnowDay.value = p.sky.twilight;
    p.terrain.uniforms.uSunUp.value = p.sky.sunUp;
    // a power cut darkens the buildings, signs and lamp glow only; the sky and the forest keep their light
    const on = 1 - power.cut;
    const lit = night * on;
    p.town.setNight(lit, (1 - THREE.MathUtils.smoothstep(p.sky.sunDeg, 0, 3)) * on, on, night);
    p.props.setNight(lit, on);
    p.yards.setNight(night, on);
    p.venueWindows.setNight(lit, on);
    p.tuikku?.setNight(lit, on);
    p.nature.setNight(night);
    p.roadside.setNight(night);
    p.wallDrifts.setNight(night);
    if (place.snow) p.snowfall.setNight(night);
    p.plumes.setLight(p.sky, night, lit);
    p.lifts.setNight(night);
    p.xcTracks.setNight(night);
    setForestNight(p.forest, night);
    p.terrain.uniforms.uGlowMap.value = on > 0 ? p.glowMaps.mains : p.glowMaps.ownPower;
    p.villageLight?.setPower(p.terrain.uniforms.villageLight, on > 0);
    p.terrain.uniforms.uGlowStrength.value = THREE.MathUtils.lerp(byDay.ground, 1.1, night);
    p.terrain.uniforms.uFloodStrength.value = 0.35 + 0.75 * night;
    p.pool.strength = THREE.MathUtils.lerp(byDay.near, 1, lit);
    p.pool.villageNight = lit;
    p.pool.mains = on;
  };
}

interface UpdateParts extends TimeOfDayParts {
  dressing: ForestDressing;
  roads: RoadSurface;
  hf: Heightfield;
  renderer: THREE.WebGLRenderer;
}

const chunkGate = new CameraGate();
const drawnViews = new DrawnViews();

function updateWorld(p: UpdateParts, dt: number, camera: THREE.Camera, liftClock: number | null): void {
  deferredMeshes.look(camera);
  p.sky.update(dt, camera);
  p.lifts.update(dt, liftClock);
  p.pool.update(dt, camera);
  p.forest.tick();
  p.props.tick(dt);
  p.roads.tick(dt);
  p.xcTracks.update(dt, camera);
  if (chunkGate.open(camera, performance.now())) {
    p.forest.update(camera, p.sky.fog.far + 300);
    p.town.update(camera);
    p.tuikku?.update(camera);
    p.nature.update(camera);
    p.dressing.update(camera);
    p.roadside.update(camera);
    p.wallDrifts.update(camera);
    p.roads.update(camera);
    p.props.update(camera);
    p.yards.update(camera);
  }
  const vh = p.renderer.domElement.height;
  const exposure = THREE.MathUtils.smoothstep(camera.position.y, EXPOSED_FROM, EXPOSED_AT);
  if (place.snow) p.snowfall.update(dt, camera, exposure, vh);
  p.plumes.update(dt, vh);
  deferredMeshes.update(camera.position.x, camera.position.z);
}

const CAR_ROADS: ReadonlySet<string> = new Set(["main", "street", "service", "track"]);
const FOOTPATHS: ReadonlySet<string> = new Set(["path"]);

function makePlacement(props: Props, queries: WorldQueries, extras: ExtraSolids[]): NonNullable<WorldInternals["placement"]> {
  const extrasNear = (x: number, z: number, r: number): boolean => {
    for (let i = 0; i < extras.length; i++) if (extras[i].near(x, z, r)) return true;
    return false;
  };
  return {
    occHit: (x, z, r) => props.occ.hit(x, z, r) || extrasNear(x, z, r),
    obstacleNear: (x, z, r) => queries.obstacleNear(x, z, r) || extrasNear(x, z, r),
    nearBuilding: (x, z, m) => queries.nearBuilding(x, z, m),
    roadEdge: (x, z) => queries.nearestRoad(x, z)?.edge ?? Infinity,
    carRoadEdge: (x, z) => queries.nearestRoad(x, z, -1, CAR_ROADS)?.edge ?? Infinity,
    pathEdge: (x, z) => queries.nearestRoad(x, z, -1, FOOTPATHS)?.edge ?? Infinity,
    addBox: (x, z, hw, hd, yaw, h, ck) => queries.addBox(x, z, hw, hd, yaw, h, ck),
  };
}

function scheduleSnowBanks(hf: Heightfield, groups: THREE.Object3D[]): SnowBankField {
  const bankField = new SnowBankField(hf, groups);
  if (!place.snow) return bankField;
  runIdle(() => {
    if (!bankField.build(performance.now() + 3)) return false;
    console.info("[world] snowbanks", { tiles: bankField.tileCount, tris: bankField.tris, ms: Math.round(bankField.buildMs) });
  });
  return bankField;
}

function addSiteAvoidance(root: THREE.Group, features: WorldFeatures, props: Props, tuikku: ReturnType<typeof TuikkuSite.create>): void {
  props.avoid.push(...tourSites(features).clear);
  if (tuikku) {
    props.avoid.push(...tuikku.clear);
    root.add(tuikku.group);
  }
  props.avoid.push(...sledClear(), ...hutClear());
}

const EAVE_M = 3;
const BANNER_ROOM_M = 2;
const EAVE_OUT_M = 0.85;
const FENCE_CELL_M = 16;
/** More than the widest tree's branches reach. */
const MOST_REACH_M = 9;
/** Whether the branches of a tree would reach through a roof or a yard fence. */
function treeInThings(queries: WorldQueries, fences: readonly number[], half: number): (x: number, z: number, w: number, h: number) => boolean {
  const near = new Grid(half, FENCE_CELL_M);
  for (let i = 0; i < fences.length; i += 2)
    near.insertBox(i, fences[i] - MOST_REACH_M, fences[i + 1] - MOST_REACH_M, fences[i] + MOST_REACH_M, fences[i + 1] + MOST_REACH_M);
  return (x, z, w, h) => {
    const reach = BRANCH_SHARE * w;
    const atEave = reach * Math.max(0, 1 - EAVE_M / h) + EAVE_OUT_M;
    if (atEave > FOREST_OFF_WALL_M && queries.nearBuilding(x, z, atEave)) return true;
    const list = near.at(x, z);
    if (list) for (const i of list) if (Math.hypot(fences[i] - x, fences[i + 1] - z) < reach) return true;
    return false;
  };
}

function buildForestLayer(
  root: THREE.Group,
  hf: Heightfield,
  features: WorldFeatures,
  queries: WorldQueries,
  forestImg: HTMLImageElement,
  town: Town,
  props: Props,
  tuikku: ReturnType<typeof TuikkuSite.create>,
  terrain: ReturnType<typeof buildGround>,
) {
  const forest = new Forest(hf, features, forestImg, props.avoid, treeInThings(queries, props.fences, hf.half));
  props.drawSlopeMap(forest.densityAt);
  tuikku?.setForest(forest.densityAt, hf, features);
  terrain.uniforms.uForestGain.value = forest.maskGain;
  const nature = new Nature(hf, features, queries, forest, terrain.uniforms);
  const dressing = new ForestDressing(hf, queries, forest, features);
  root.add(dressing.group);
  const roadside = new Roadside(hf, features, queries, (x, z, r) => forest.treeBaseNear(x, z, r, true), nature.logNear);
  const wallDrifts = new WallDrifts(hf, features, queries, town.doors, town.snowFeet, (x, z, r) => props.occ.hit(x, z, r), terrain.uniforms, place.snow);
  root.add(wallDrifts.group);
  const bankField = scheduleSnowBanks(hf, [props.group, wallDrifts.group]);
  root.add(roadside.group);
  forest.isBlocked = () => false;
  return { forest, nature, dressing, roadside, wallDrifts, bankField };
}

function buildVillageLayer(
  hf: Heightfield,
  features: WorldFeatures,
  queries: WorldQueries,
  town: Town,
  glow: GlowMap,
  lightSources: LightSource[],
  terrain: ReturnType<typeof buildGround>,
  keepClear: KeepClear,
  tuikku: ReturnType<typeof TuikkuSite.create>,
  xcTracks: XcTracks,
) {
  const props = new Props(hf, features, queries, town, glow, lightSources, terrain.uniforms, keepClear);
  terrain.uniforms.uHiSquare.value.set(props.square[0], props.square[1], 26);
  // the cabin yards are dressed first: without this a prop can land on a terrace chair at the Tuikku site
  if (tuikku) for (let i = 0, c = tuikku.seatsClear; i + 2 < c.length; i += 3) props.occ.add(c[i], c[i + 1], c[i + 2]);
  const yards = new Yards(hf, features, queries, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  for (const d of town.settleDoors()) keepClear.door(d);
  const roads = new RoadSurface(hf, features, queries, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (const t of xcTracks.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, XC_LIFT);
  return { props, yards, roads };
}

export async function loadWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, onProgress?: WorldLoadProgress): Promise<World & WorldInternals> {
  const t0 = performance.now();
  deferredMeshes.drawRange = BUDGET.on ? BUDGET.range : Infinity;
  const downloading = "Downloading the map and terrain…";
  await reportLoad(downloading, onProgress);
  const [{ meta, features, heightBuf, terrainImg, forestBuf }] = await Promise.all([
    fetchWorldAssets((amount) => onProgress?.(downloading, amount)),
    loadBody(),
  ]);
  const stationBuildings = stationBuildingIds(features);
  features.buildings = features.buildings.filter((b) => !stationBuildings.has(b.id));
  await reportLoad("Preparing the forest…", onProgress);
  const { forestImg, forestGray } = await decodeForest(forestBuf);

  configureRenderer(renderer);

  await reportLoad("Building the fell…", onProgress);
  const root = new THREE.Group();
  root.name = "world";
  scene.add(root);

  const hf = new Heightfield(meta, heightBuf);
  const half = meta.size / 2;

  const terrain = buildGround(hf, features, renderer, terrainImg, forestImg, half);
  root.add(terrain.mesh, terrain.detail);

  const queries = new WorldQueries(features, half);
  const bareGround = (x: number, z: number): number => hf.heightAt(x, z);
  queries.groundAt = bareGround;
  setSolidSink((x, z, r) => queries.addCircle(x, z, r));
  const hotel = features.spawns.find((spawn) => spawn.id === "village");
  const slopeBase = features.spawns.find((spawn) => spawn.id === "frontslope");
  const villageLight = !TOUCH && hotel && slopeBase ? new VillageLightMap((hotel.x + slopeBase.x) / 2, (hotel.z + slopeBase.z) / 2) : undefined;
  const glow = new GlowMap(half, undefined, villageLight);
  const lightSources: LightSource[] = [];
  await reportLoad("Building Sirkka…", onProgress);
  const town = new Town(hf, features, queries, glow, lightSources, terrain.uniforms);
  if (place.snow) applyRoofSnow(town.roofMat, terrain.detailTex);
  const tuikku = TuikkuSite.create(hf, features, queries, glow, lightSources, terrain.uniforms, town.group);
  let liftClock: number | null = null;
  const lifts = new Lifts(hf, features, glow, lightSources);
  const xcTracks = new XcTracks(hf, features, glow, lightSources, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  root.add(xcTracks.group);
  addXcSolids(xcTracks.solids, queries);
  setOpenYardForest(forestGray, half);
  const keepClear = new KeepClear();
  keepClear.doors(town.doors, features.venues);
  await reportLoad("Placing village details…", onProgress);
  const { props, yards, roads } = buildVillageLayer(hf, features, queries, town, glow, lightSources, terrain, keepClear, tuikku, xcTracks);
  const venueWindows = new VenueWindows(town, features.venues);
  const { jumps, shapes, pistes } = buildSlopeFeatures(root, hf, features, queries, glow, lightSources, lifts, props.slowBanners);
  root.add(venueWindows.group);
  addSiteAvoidance(root, features, props, tuikku);
  addSledLighting(hf, glow, lightSources);
  await reportLoad("Planting the forest…", onProgress);
  const { forest, nature, dressing, roadside, wallDrifts, bankField } = buildForestLayer(root, hf, features, queries, forestImg, town, props, tuikku, terrain);
  lifts.placeHuts(
    features.lifts,
    bareGround,
    (x, z, r) => {
      let tree = false;
      forest.eachTrunk(x, z, r, () => (tree = true));
      return tree || queries.nearBuilding(x, z, r) || queries.obstacleNear(x, z, r) || nearTower(x, z, r) || (queries.nearestRoad(x, z)?.edge ?? Infinity) < r;
    },
    (x, z, r) => onRunLine(features.pistes, x, z, r),
    (x, z, half, yaw) => queries.addBox(x, z, half, half, yaw),
  );
  nature.addLateSolids();
  const snowfall = new Snowfall();
  const plumes = new Plumes(town.chimneys, props.sprays);
  root.add(town.group, lifts.group, pistes.group, props.group, yards.group, forest.group, nature.group, roads.group, plumes.group);
  if (place.snow) root.add(snowfall.points);
  villageLight?.build(terrain.uniforms.villageLight);
  const glowMaps = { mains: glow.build(), ownPower: glow.ownPower?.build() ?? null };
  streetUniforms.uStreetLamps.value = glowMaps.mains;

  await reportLoad("Finishing the trip…", onProgress);
  const sky = new Sky(scene);
  terrain.uniforms.uIceHorizon.value = sky.fog.color;
  terrain.uniforms.uIceZenith.value = sky.zenithColor;
  applyTimberGlass(town.wallMat, terrain.detailTex, sky.fog.color, false);
  applyTimberGlass(town.logMat, terrain.detailTex, sky.fog.color, true);
  artMaterial("walls", town.wallMat);
  artMaterial("logs", town.logMat);
  artMaterial("roofs", town.roofMat);
  artMaterial("fittings", town.detailMat);
  lightSources.push(...tourLights(features, (x, z) => hf.heightAt(x, z)));
  const pool = new LightPool(scene, lightSources, 8);
  const extras: ExtraSolids[] = [];
  const heaps = new SnowHeaps();

  const parts: UpdateParts = {
    pistes,
    venueWindows,
    sky,
    lifts,
    pool,
    glowMaps,
    villageLight,
    forest,
    town,
    tuikku,
    nature,
    dressing,
    roadside,
    wallDrifts,
    roads,
    xcTracks,
    terrain,
    hf,
    props,
    yards,
    renderer,
    snowfall,
    plumes,
  };
  const setTimeOfDay = makeSetTimeOfDay(parts);
  setTimeOfDay(20);

  const stats = buildStats({ forest, town, pistes, props, nature, roadside, wallDrifts, roads, queries, features, t0 });
  console.info("[world] loaded", stats);

  return {
    meta,
    features,
    stats,
    root,
    venueWindows,
    sky,
    ground: { hf, uniforms: terrain.uniforms, heightTex: terrain.heightTex, detailTex: terrain.detailTex, pistesAndRoads: terrain.pistesAndRoads },
    heightAt: (x, z) => Math.max(hf.heightAt(x, z) + jumps.bump(x, z) + shapes.bump(x, z) + heaps.bump(x, z) + roads.deck.at(x, z), lifts.deckAt(x, z)),
    roadDeckAt: (x, z) => roads.deck.at(x, z),
    liftDeckAt: (x, z) => lifts.deckAt(x, z),
    forestDensityAt: (x, z) => forest.densityAt(x, z),
    normalAt: (x, z, out) => worldNormalAt(hf, lifts, jumps, shapes, heaps, x, z, out),
    pisteAt: (x, z) => queries.pisteAt(x, z),
    isOnRoad: (x, z) => queries.isOnRoad(x, z),
    collideBuildings: (pos, radius, feetY) => queries.collideBuildings(pos, radius, feetY),
    isOnPath: (x, z) => queries.isOnPath(x, z),
    collide: (pos, radius, feetY, minPost, thrown) => worldCollide(queries, extras, pos, radius, feetY, minPost, thrown),
    snowBankAt: (x, z) => {
      const d = bankField.depthAt(x, z);
      return d > 0 ? Math.max(0, d - roads.deck.at(x, z)) : 0;
    },
    climbShapes: (x, z, r, out) => {
      let n = dynClimbShapes(x, z, r, out, queries.climbShapes(x, z, r, out), bareGround);
      for (let i = 0; i < extras.length; i++) n = extras[i].climbShapes(x, z, r, out, n);
      return n;
    },
    keepClear,
    fanCannons: props.fanCannons,
    heaps,
    roofs: town.roofInfo,
    windows: town.windows,
    doors: town.doors,
    roofMaterial: town.roofMat,
    shapeRoof: (building, gable) => {
      queries.shapeRoof(building, gable);
      shapeDrawnRoof(features.buildings.find((b) => b.id === building)?.points[0], gable);
    },
    addSolids: (solids) => void extras.push(solids),
    clearGround: (x, z, r) => dressing.clearGround(x, z, r),
    snowBanks: bankField,
    xcTracks,
    placement: makePlacement(props, queries, extras),
    shotBlocked: (x, z, h) => queries.shotBlocked(x, z, h),
    clearLogEnds: (pos) => queries.clearLogEnds(pos),
    clearEaves: (pos) => {
      queries.clearEaves(pos);
      for (let i = 0; i < extras.length; i++) extras[i].clearCamera?.(pos);
    },
    inEave: (x, y, z) => queries.inEave(x, y, z),
    slopeUnderCover: (x, y, z, ux, uz, reach, slope) => slopeUnderCover(lifts.covers, x, y, z, ux, uz, reach, slope),
    venueNear: (x, z, maxDist) => venueNear(features, x, z, maxDist),
    liftNear: (x, z, maxDist) => liftNear(features, x, z, maxDist),
    liftPath: (lift) => lifts.path(lift),
    setTimeOfDay,
    buildDeferred: () => {
      deferredMeshes.buildAll();
      flushIdle();
    },
    setLiftClock(sec) {
      liftClock = sec;
    },
    stallLift: (id, stopped) => lifts.stall(id, stopped),
    liftStands: (id) => lifts.stands(id),
    hurryLift: (id, sec) => lifts.hurry(id, sec),
    setRiddenChairs(chairs) {
      lifts.riddenChairs = chairs;
    },
    addLight: (light) => pool.add(light),
    pinLight: (light, behind) => pool.pin(light, behind),
    update(dt, camera) {
      updateWorld(parts, dt, camera, liftClock);
    },
    cullTerrain(camera) {
      updateTerrainDetail(parts.terrain.uniforms, parts.terrain.detail, parts.hf, camera);
      parts.terrain.cull.update(camera);
      drawnViews.take(camera, parts.sky.dir);
      parts.forest.pick(drawnViews);
      parts.lifts.pick(drawnViews);
    },
    updateIndoors(dt) {
      parts.lifts.advance(dt, liftClock);
      parts.props.tick(dt);
    },
  };
}

function downscale(img: HTMLImageElement, max: number): HTMLImageElement | HTMLCanvasElement {
  const w = img.width,
    h = img.height;
  if (Math.max(w, h) <= max) return img;
  const k = max / Math.max(w, h);
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const g = c.getContext("2d");
  if (!g) return img;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
